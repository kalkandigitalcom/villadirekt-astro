import {
  CalendarQuerySchema,
  CalendarSourceCreateSchema,
  CalendarSourceUpdateSchema,
  ExchangeRateSchema,
  OwnerBlockSchema,
} from "@villa/contracts";
import {
  addDays,
  compareDates,
  exchangeRates as buildRates,
  lastDayOf,
  maskName,
  nightCount,
  overlaps,
  parseCalendarDate,
  type DateRange,
} from "@villa/domain";
import {
  exchangeRateHistory,
  exchangeRates,
  externalCalendarEvents,
  externalCalendarSources,
  reservations,
  villaBlocks,
} from "@villa/db/schema";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { Context } from "hono";
import { audit } from "../http/audit.ts";
import { bumpCache } from "../http/cache.ts";
import type { AppEnv } from "../http/context.ts";
import { single, withActor, type Tx } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { parseBody, parseQuery, uuidParam } from "../http/validate.ts";
import { assertAvailable, lockCalendars, pgRange, today } from "../reservations/service.ts";
import { access, AdminRouter } from "./router.ts";
import { parseRange, villaOr404 } from "./villas-routes.ts";

/**
 * DOLULUK TAKVİMİ, SAHİP BLOKLARI, HARİCİ TAKVİMLER, DÖVİZ KURLARI.
 *
 * Takvim tek kaynaktan (`villa_blocks`) okunur: rezervasyon (bekleyen/onaylı), sahip bloğu, aktif harici olay.
 * Sahip bloğu rezervasyon/sahip bloğu veya aktif harici olayla çakışamaz (domain ön kontrolü + veritabanı).
 * Harici olaylar birbirleriyle ve sonradan eklendiklerinde mevcut rezervasyonla çakışabilir (kanal gecikmesi);
 * bu durum takvim yanıtında `conflicts` olarak raporlanır, sessizce yok sayılmaz.
 */
type Db = AppEnv["Variables"]["services"]["db"];
const MAX_WINDOW_NIGHTS = 731;

function blockRange(input: { firstNight: string; lastNight: string }): DateRange {
  const first = parseCalendarDate(input.firstNight);
  const last = parseCalendarDate(input.lastNight);
  if (!first || !last || compareDates(last, first) < 0)
    throw new AppError("VALIDATION_FAILED", "Tarih aralığı geçersiz.", [
      { path: "lastNight", message: "Son gece ilk geceden önce olamaz" },
    ]);
  const range = { start: first, end: addDays(last, 1) };
  if (nightCount(range) > MAX_WINDOW_NIGHTS)
    throw new AppError("VALIDATION_FAILED", "Blok en fazla 2 yıl olabilir.", [
      { path: "lastNight", message: "Aralık çok uzun" },
    ]);
  return range;
}

const display = (r: DateRange) => ({
  checkIn: r.start,
  checkOut: r.end,
  firstNight: r.start,
  lastNight: lastDayOf(r),
  nights: nightCount(r),
});

async function calendarView(c: Context<AppEnv>, villaId: string, window: DateRange) {
  const { db } = c.get("services");
  const pii = c.get("auth").authz.permissions.has("guests.view_pii");
  const rows = await db
    .select({
      id: villaBlocks.id,
      kind: villaBlocks.kind,
      period: villaBlocks.period,
      note: villaBlocks.note,
      source: villaBlocks.source,
      reservationId: villaBlocks.reservationId,
      externalEventId: villaBlocks.externalEventId,
      code: reservations.code,
      status: reservations.status,
      guestName: reservations.guestName,
      summary: externalCalendarEvents.summary,
      sourceName: externalCalendarSources.name,
    })
    .from(villaBlocks)
    .leftJoin(reservations, eq(reservations.id, villaBlocks.reservationId))
    .leftJoin(externalCalendarEvents, eq(externalCalendarEvents.id, villaBlocks.externalEventId))
    .leftJoin(
      externalCalendarSources,
      eq(externalCalendarSources.id, externalCalendarEvents.sourceId),
    )
    .where(
      and(
        eq(villaBlocks.villaId, villaId),
        sql`${villaBlocks.period} && daterange(${window.start}::date, ${window.end}::date)`,
      ),
    )
    .orderBy(asc(villaBlocks.period));
  const blocks = rows.map((b) => {
    const period = parseRange(b.period);
    return {
      id: b.id,
      kind: b.kind,
      ...display(period),
      period,
      ...(b.kind === "reservation"
        ? {
            reservationId: b.reservationId,
            code: b.code,
            status: b.status,
            guestName: pii ? b.guestName : maskName(b.guestName),
          }
        : {}),
      ...(b.kind === "owner" ? { note: b.note, source: b.source } : {}),
      ...(b.kind === "external"
        ? { externalEventId: b.externalEventId, sourceName: b.sourceName, summary: b.summary }
        : {}),
    };
  });
  const internal = blocks.filter((b) => b.kind !== "external");
  const conflicts = blocks
    .filter((b) => b.kind === "external")
    .flatMap((ext) =>
      internal
        .filter((b) => overlaps(b.period, ext.period))
        .map((b) => ({ externalBlockId: ext.id, blockId: b.id, kind: b.kind })),
    );
  return {
    villaId,
    from: window.start,
    to: window.end,
    blocks: blocks.map(({ period: _p, ...rest }) => rest),
    conflicts,
  };
}

async function ownerBlockOr404(db: Db | Tx, id: string) {
  const [row] = await db.select().from(villaBlocks).where(eq(villaBlocks.id, id));
  if (!row) throw new AppError("NOT_FOUND", "Takvim bloğu bulunamadı.");
  if (row.kind !== "owner")
    throw new AppError(
      "CONFLICT",
      row.kind === "reservation"
        ? "Rezervasyon bloğu rezervasyon üzerinden değiştirilir."
        : "Harici takvim bloğu olay üzerinden (aktif/pasif) yönetilir.",
    );
  return row;
}

async function sourceOr404(db: Db | Tx, id: string, options: { forWrite?: boolean } = {}) {
  const [row] = await db
    .select()
    .from(externalCalendarSources)
    .where(eq(externalCalendarSources.id, id));
  if (!row) throw new AppError("NOT_FOUND", "Harici takvim bulunamadı.");
  // Kiraligim kayıtları yalnız entegrasyon üzerinden değişir (elle değişiklik senkronla çelişir).
  if (options.forWrite && row.kind !== "ical")
    throw new AppError("CONFLICT", "Kiraligim takvimi entegrasyon ekranından yönetilir.");
  return row;
}

async function eventOr404(db: Db | Tx, id: string) {
  const [row] = await db
    .select()
    .from(externalCalendarEvents)
    .where(eq(externalCalendarEvents.id, id));
  if (!row) throw new AppError("NOT_FOUND", "Harici takvim olayı bulunamadı.");
  return row;
}

const presentSource = (s: typeof externalCalendarSources.$inferSelect) => ({
  id: s.id,
  villaId: s.villaId,
  name: s.name,
  kind: s.kind,
  icalUrl: s.icalUrl,
  isActive: s.isActive,
  lastSyncedAt: s.lastSyncedAt,
  lastSuccessAt: s.lastSuccessAt,
  lastError: s.lastError,
  lastEventCount: s.lastEventCount,
});

const presentEvent = (e: typeof externalCalendarEvents.$inferSelect) => ({
  id: e.id,
  sourceId: e.sourceId,
  externalUid: e.externalUid,
  ...display(parseRange(e.period)),
  summary: e.summary,
  isActive: e.isActive,
  manuallyDeactivated: e.manuallyDeactivated,
  lastSeenAt: e.lastSeenAt,
});

/* ─── /admin/v1/villas/:id/… ─── */

export function villaCalendarRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/villas");

  r.on("GET", "/:id/calendar", access.permission("availability.view"), async (c) => {
    const villaId = uuidParam(c, "id");
    await villaOr404(c.get("services").db, villaId, { allowDeleted: true });
    const q = parseQuery(c, CalendarQuerySchema);
    const start = q.from
      ? (parseCalendarDate(q.from) ?? today(c.get("services").now()))
      : today(c.get("services").now());
    let end = q.to ? parseCalendarDate(q.to) : null;
    if (!end || compareDates(end, start) <= 0) end = addDays(start, 365);
    if (nightCount({ start, end }) > MAX_WINDOW_NIGHTS)
      throw new AppError("VALIDATION_FAILED", "Takvim aralığı en fazla 2 yıl olabilir.");
    return c.json(await calendarView(c, villaId, { start, end }));
  });

  r.on("POST", "/:id/blocks", access.permission("availability.create"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const villaId = uuidParam(c, "id");
    const input = await parseBody(c, OwnerBlockSchema);
    const period = blockRange(input);
    await villaOr404(db, villaId);
    const block = await withActor(db, auth.userId, async (tx) => {
      await lockCalendars(tx, villaId);
      await assertAvailable(tx, villaId, period);
      const row = single(
        await tx
          .insert(villaBlocks)
          .values({
            villaId,
            period: pgRange(period),
            kind: "owner",
            note: input.note,
            source: input.source,
            createdByUserId: auth.userId,
          })
          .returning(),
      );
      await audit(tx, c, {
        action: "calendar.block.create",
        actorId: auth.userId,
        entityType: "villas",
        entityId: villaId,
        after: { blockId: row.id, ...display(period), note: input.note, source: input.source },
      });
      return row;
    });
    await bumpCache(redis, `villa:${villaId}`);
    return c.json(
      { id: block.id, kind: "owner", ...display(period), note: block.note, source: block.source },
      201,
    );
  });

  r.on("GET", "/:id/calendar-sources", access.permission("availability.view"), async (c) => {
    const { db } = c.get("services");
    const villaId = uuidParam(c, "id");
    await villaOr404(db, villaId, { allowDeleted: true });
    const rows = await db
      .select()
      .from(externalCalendarSources)
      .where(eq(externalCalendarSources.villaId, villaId))
      .orderBy(asc(externalCalendarSources.createdAt));
    return c.json({ items: rows.map(presentSource) });
  });

  r.on("POST", "/:id/calendar-sources", access.permission("availability.create"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const villaId = uuidParam(c, "id");
    const input = await parseBody(c, CalendarSourceCreateSchema);
    await villaOr404(db, villaId);
    const row = await withActor(db, auth.userId, async (tx) => {
      const created = single(
        await tx
          .insert(externalCalendarSources)
          .values({ villaId, name: input.name, kind: "ical", icalUrl: input.icalUrl })
          .returning(),
      );
      await audit(tx, c, {
        action: "calendar.source.create",
        actorId: auth.userId,
        entityType: "villas",
        entityId: villaId,
        after: { sourceId: created.id, name: created.name, icalUrl: created.icalUrl },
      });
      return created;
    });
    return c.json(presentSource(row), 201);
  });

  return r;
}

/* ─── /admin/v1/calendar/… ─── */

export function calendarRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/calendar");

  r.on("PUT", "/blocks/:blockId", access.permission("availability.update"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const blockId = uuidParam(c, "blockId");
    const input = await parseBody(c, OwnerBlockSchema);
    const period = blockRange(input);
    const { villaId } = await ownerBlockOr404(db, blockId);
    await withActor(db, auth.userId, async (tx) => {
      await lockCalendars(tx, villaId);
      const before = await ownerBlockOr404(tx, blockId);
      await assertAvailable(tx, villaId, period, blockId);
      await tx
        .update(villaBlocks)
        .set({ period: pgRange(period), note: input.note, source: input.source })
        .where(eq(villaBlocks.id, blockId));
      await audit(tx, c, {
        action: "calendar.block.update",
        actorId: auth.userId,
        entityType: "villas",
        entityId: villaId,
        before: { blockId, ...display(parseRange(before.period)), note: before.note },
        after: { blockId, ...display(period), note: input.note },
      });
    });
    await bumpCache(redis, `villa:${villaId}`);
    return c.json({
      id: blockId,
      kind: "owner",
      ...display(period),
      note: input.note,
      source: input.source,
    });
  });

  r.on("DELETE", "/blocks/:blockId", access.permission("availability.delete"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const blockId = uuidParam(c, "blockId");
    const { villaId } = await ownerBlockOr404(db, blockId);
    await withActor(db, auth.userId, async (tx) => {
      await lockCalendars(tx, villaId);
      const before = await ownerBlockOr404(tx, blockId);
      await tx.delete(villaBlocks).where(eq(villaBlocks.id, blockId));
      await audit(tx, c, {
        action: "calendar.block.delete",
        actorId: auth.userId,
        entityType: "villas",
        entityId: villaId,
        before: { blockId, ...display(parseRange(before.period)), note: before.note },
      });
    });
    await bumpCache(redis, `villa:${villaId}`);
    return c.body(null, 204);
  });

  r.on("PUT", "/sources/:sourceId", access.permission("availability.update"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const sourceId = uuidParam(c, "sourceId");
    const input = await parseBody(c, CalendarSourceUpdateSchema);
    const before = await sourceOr404(db, sourceId, { forWrite: true });
    const after = await withActor(db, auth.userId, async (tx) => {
      await lockCalendars(tx, before.villaId);
      const row = single(
        await tx
          .update(externalCalendarSources)
          .set({
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          })
          .where(eq(externalCalendarSources.id, sourceId))
          .returning(),
      );
      // Kaynak kapatılınca olayları takvimi açar; açılınca elle kapatılmamış olaylar geri gelir.
      if (input.isActive !== undefined && input.isActive !== before.isActive)
        await tx
          .update(externalCalendarEvents)
          .set({ isActive: input.isActive })
          .where(
            and(
              eq(externalCalendarEvents.sourceId, sourceId),
              eq(externalCalendarEvents.manuallyDeactivated, false),
            ),
          );
      await audit(tx, c, {
        action: "calendar.source.update",
        actorId: auth.userId,
        entityType: "villas",
        entityId: before.villaId,
        before: { sourceId, name: before.name, isActive: before.isActive },
        after: { sourceId, name: row.name, isActive: row.isActive },
      });
      return row;
    });
    await bumpCache(redis, `villa:${before.villaId}`);
    return c.json(presentSource(after));
  });

  r.on("DELETE", "/sources/:sourceId", access.permission("availability.delete"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const sourceId = uuidParam(c, "sourceId");
    const before = await sourceOr404(db, sourceId, { forWrite: true });
    await withActor(db, auth.userId, async (tx) => {
      await lockCalendars(tx, before.villaId);
      await tx.delete(externalCalendarSources).where(eq(externalCalendarSources.id, sourceId));
      await audit(tx, c, {
        action: "calendar.source.delete",
        actorId: auth.userId,
        entityType: "villas",
        entityId: before.villaId,
        before: { sourceId, name: before.name, icalUrl: before.icalUrl },
      });
    });
    await bumpCache(redis, `villa:${before.villaId}`);
    return c.body(null, 204);
  });

  r.on("GET", "/sources/:sourceId/events", access.permission("availability.view"), async (c) => {
    const { db } = c.get("services");
    const sourceId = uuidParam(c, "sourceId");
    await sourceOr404(db, sourceId);
    const rows = await db
      .select()
      .from(externalCalendarEvents)
      .where(eq(externalCalendarEvents.sourceId, sourceId))
      .orderBy(asc(externalCalendarEvents.period));
    return c.json({ items: rows.map(presentEvent) });
  });

  /** Harici olayı elle kapat/aç (ör. kanal iptali henüz yansımadı). Senkron bu kararı ezmez. */
  for (const action of ["deactivate", "activate"] as const)
    r.on(
      "POST",
      `/events/:eventId/${action}`,
      access.permission("availability.update"),
      async (c) => {
        const { db, redis } = c.get("services");
        const auth = c.get("auth");
        const eventId = uuidParam(c, "eventId");
        const before = await eventOr404(db, eventId);
        const after = await withActor(db, auth.userId, async (tx) => {
          await lockCalendars(tx, before.villaId);
          const source = await sourceOr404(tx, before.sourceId, { forWrite: true });
          const row = single(
            await tx
              .update(externalCalendarEvents)
              .set(
                action === "deactivate"
                  ? { isActive: false, manuallyDeactivated: true }
                  : { isActive: source.isActive, manuallyDeactivated: false },
              )
              .where(eq(externalCalendarEvents.id, eventId))
              .returning(),
          );
          await audit(tx, c, {
            action: `calendar.event.${action}`,
            actorId: auth.userId,
            entityType: "villas",
            entityId: before.villaId,
            before: {
              eventId,
              isActive: before.isActive,
              manuallyDeactivated: before.manuallyDeactivated,
            },
            after: {
              eventId,
              isActive: row.isActive,
              manuallyDeactivated: row.manuallyDeactivated,
            },
          });
          return row;
        });
        await bumpCache(redis, `villa:${before.villaId}`);
        return c.json(presentEvent(after));
      },
    );

  return r;
}

/* ─── /admin/v1/exchange-rates ─── */

const CURRENCIES = ["EUR", "USD", "GBP"] as const;

function currencyParam(raw: string | undefined) {
  const currency = (raw ?? "").toUpperCase();
  if (!(CURRENCIES as readonly string[]).includes(currency))
    throw new AppError("VALIDATION_FAILED", "Para birimi geçersiz.", [
      { path: "currency", message: "EUR, USD veya GBP" },
    ]);
  return currency as (typeof CURRENCIES)[number];
}

const rateView = (r: typeof exchangeRates.$inferSelect) => ({
  currency: r.currency,
  rate: r.rate,
  source: r.source,
  fetchedAt: r.fetchedAt,
  tcmbRate: r.tcmbRate,
  tcmbFetchedAt: r.tcmbFetchedAt,
  manual: r.source === "manual",
});

/**
 * KUR YÖNETİMİ. Etkin kur = manuel kur (aktifse) ya da son TCMB kuru.
 * - PUT: manuel kur girer (kaynak "manual"); TCMB işi bu kaydın etkin kurunu artık değiştirmez.
 * - DELETE …/manual: manuel kuru kaldırır, etkin kur son TCMB kuruna döner (TCMB kuru yoksa 409).
 * Her iki işlem denetlenir ve geçmişe yazılır. Rezervasyonlar kayıt anındaki kuru sakladığından etkilenmez.
 */
export function exchangeRateRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/exchange-rates");

  r.on("GET", "/", access.anyOf("settings.view", "reservations.view"), async (c) => {
    const { db } = c.get("services");
    const current = await db.select().from(exchangeRates).orderBy(asc(exchangeRates.currency));
    const history = await db
      .select()
      .from(exchangeRateHistory)
      .orderBy(desc(exchangeRateHistory.fetchedAt))
      .limit(60);
    return c.json({ current: current.map(rateView), history });
  });

  r.on("PUT", "/:currency", access.permission("settings.update"), async (c) => {
    const { db, redis, now } = c.get("services");
    const auth = c.get("auth");
    const cur = currencyParam(c.req.param("currency"));
    const input = await parseBody(c, ExchangeRateSchema);
    try {
      buildRates({ [cur]: input.rate });
    } catch {
      throw new AppError("VALIDATION_FAILED", "Kur geçersiz.", [
        { path: "rate", message: "Sıfırdan büyük, en fazla 8 ondalık" },
      ]);
    }
    const fetchedAt = now();
    await withActor(db, auth.userId, async (tx) => {
      const [before] = await tx
        .select()
        .from(exchangeRates)
        .where(eq(exchangeRates.currency, cur))
        .for("update");
      await tx
        .insert(exchangeRates)
        .values({
          currency: cur,
          rate: input.rate,
          source: "manual",
          fetchedAt,
          manualSetByUserId: auth.userId,
        })
        .onConflictDoUpdate({
          target: exchangeRates.currency,
          set: { rate: input.rate, source: "manual", fetchedAt, manualSetByUserId: auth.userId },
        });
      await tx
        .insert(exchangeRateHistory)
        .values({ currency: cur, rate: input.rate, source: "manual", fetchedAt });
      await audit(tx, c, {
        action: "exchange_rate.manual_set",
        actorId: auth.userId,
        entityType: "exchange_rates",
        entityId: cur,
        before: before ? { rate: before.rate, source: before.source } : undefined,
        after: { rate: input.rate, source: "manual", note: input.note },
      });
    });
    await bumpCache(redis, "villas");
    return c.json(
      rateView(
        single(await db.select().from(exchangeRates).where(eq(exchangeRates.currency, cur))),
      ),
    );
  });

  r.on("DELETE", "/:currency/manual", access.permission("settings.update"), async (c) => {
    const { db, redis, now } = c.get("services");
    const auth = c.get("auth");
    const cur = currencyParam(c.req.param("currency"));
    await withActor(db, auth.userId, async (tx) => {
      const [before] = await tx
        .select()
        .from(exchangeRates)
        .where(eq(exchangeRates.currency, cur))
        .for("update");
      if (!before || before.source !== "manual")
        throw new AppError("CONFLICT", "Bu para biriminde aktif manuel kur yok.");
      if (!before.tcmbRate)
        throw new AppError(
          "CONFLICT",
          "Henüz TCMB kuru alınmadı; manuel kur kaldırılırsa fiyat hesaplanamaz. Önce TCMB görevini çalıştırın.",
        );
      await tx
        .update(exchangeRates)
        .set({
          rate: before.tcmbRate,
          source: "tcmb",
          fetchedAt: before.tcmbFetchedAt ?? now(),
          manualSetByUserId: null,
        })
        .where(eq(exchangeRates.currency, cur));
      await audit(tx, c, {
        action: "exchange_rate.manual_removed",
        actorId: auth.userId,
        entityType: "exchange_rates",
        entityId: cur,
        before: { rate: before.rate, source: "manual" },
        after: { rate: before.tcmbRate, source: "tcmb" },
      });
    });
    await bumpCache(redis, "villas");
    return c.json(
      rateView(
        single(await db.select().from(exchangeRates).where(eq(exchangeRates.currency, cur))),
      ),
    );
  });

  return r;
}
