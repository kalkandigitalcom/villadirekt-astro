import { randomBytes } from "node:crypto";
import {
  WhatsappApplyAllSchema,
  WhatsappApplySchema,
  WhatsappDeviceSchema,
  WhatsappGroupSchema,
  WhatsappListQuerySchema,
  WhatsappPasteSchema,
  WhatsappSyncSchema,
  type WhatsappList,
  type WhatsappRequestRow,
  type WhatsappSetup,
} from "@villa/contracts";
import {
  BUSINESS_TIME_ZONE,
  compareDates,
  nightCount,
  parseCalendarDate,
  readWhatsappMessage,
  splitPastedMessages,
  todayIn,
  type DateRange,
} from "@villa/domain";
import {
  users,
  villaBlocks,
  villas,
  whatsappDevices,
  whatsappGroups,
  whatsappRequests,
} from "@villa/db/schema";
import {
  and,
  asc,
  between,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  sql,
} from "drizzle-orm";
import type { Context } from "hono";
import { audit } from "../http/audit.ts";
import { bumpCache } from "../http/cache.ts";
import type { AppEnv } from "../http/context.ts";
import { single, withActor, type Tx } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { parseBody, parseQuery, uuidParam } from "../http/validate.ts";
import { lockCalendars, pgRange } from "../reservations/service.ts";
import { sha256Hex } from "../security/crypto.ts";
import { assertPaidFeature } from "./paid-features.ts";
import { access, AdminRouter } from "./router.ts";
import { parseRange, villaOr404 } from "./villas-routes.ts";

/**
 * WHATSAPP GRUPLARINDAN TAKVİM KAPATMA (ücretli özellik).
 *
 * Acentadaki cihaz villa gruplarının mesajlarını `/device/sync` ile gönderir; domain `readWhatsappMessage` okur.
 * Mesaj takvimi HİÇBİR ZAMAN kendiliğinden değiştirmez: her öneri panelde onay bekler. Eşleştirilmemiş grubun
 * mesajı saklanmaz; soru ve sohbet mesajları 14 gün sonra silinir.
 */
type Db = AppEnv["Variables"]["services"]["db"];
type Request = typeof whatsappRequests.$inferSelect;

/** Bu süre ses gelmezse cihaz "bağlı değil" görünür. Telefon uykudayken seyrek haber verir. */
const ONLINE_MS: Record<string, number> = { mac: 3 * 60_000, phone: 60 * 60_000 };
/** Mac ve telefon birlikte bağlıysa aynı mesaj iki ayrı kimlikle gelir; bu aralıkta aynı metin tek sayılır. */
const TWIN_MS = 5_000;
/** Elle yapıştırılan mesajın kimlik öneki. */
const PASTE = "paste:";
const IGNORED_DAYS = 14;
/** Cihaz uzun süre kapalı kalsa da en çok bu kadar geriye gidilir. */
const MAX_LOOKBACK_MS = 14 * 86_400_000;
/** Bilgisayarın saati sunucudan biraz geri olabilir; eşleştirmeden hemen sonraki mesaj kaçmasın. */
const CLOCK_SLACK_MS = 2 * 60_000;

const villaTitle = sql<
  string | null
>`(SELECT coalesce(v.real_title, (SELECT t.title FROM villa_translations t WHERE t.villa_id = v.id ORDER BY (t.locale = 'tr') DESC, t.locale LIMIT 1)) FROM villas v WHERE v.id = ${sql.raw(`"whatsapp_requests"."villa_id"`)})`;

const plain = (t: string) =>
  t
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

async function guard(c: Context<AppEnv>) {
  await assertPaidFeature(c.get("services").db, c.get("auth").authz, "whatsappCalendar");
}

interface Incoming {
  externalId: string;
  groupId: string | null;
  villaId: string;
  sender: string | null;
  text: string;
  sentAt: Date;
}
/** Mesajı okuyup saklar; aynı mesaj ikinci kez gelirse yok sayılır. */
async function store(db: Db, m: Incoming): Promise<number> {
  const body = m.text.trim();
  if (!body) return 0;
  const read = readWhatsappMessage(body, todayIn(BUSINESS_TIME_ZONE, m.sentAt));
  if (m.groupId) {
    const near = (ms: number) => new Date(m.sentAt.getTime() + ms);
    const [twin] = await db
      .select({ id: whatsappRequests.id })
      .from(whatsappRequests)
      .where(
        and(
          eq(whatsappRequests.groupId, m.groupId),
          eq(whatsappRequests.body, body),
          between(whatsappRequests.sentAt, near(-TWIN_MS), near(TWIN_MS)),
        ),
      )
      .limit(1);
    if (twin) return 0;
  }
  const base = {
    externalId: m.externalId,
    groupId: m.groupId,
    villaId: m.villaId,
    sender: m.sender?.replace(/[\u200e\u200f]/g, "").trim() || null,
    body,
    sentAt: m.sentAt,
    kind: read.kind,
    status: read.kind === "ignore" ? "ignored" : "pending",
  };
  const rows = read.ranges.length
    ? read.ranges.map((r, part) => ({ ...base, part, period: pgRange(r), sure: r.sure }))
    : [{ ...base, part: 0, period: null, sure: false }];
  const saved = await db
    .insert(whatsappRequests)
    .values(rows)
    .onConflictDoNothing()
    .returning({ id: whatsappRequests.id });
  return saved.length;
}

async function blocksIn(db: Db | Tx, villaId: string, period: DateRange) {
  const rows = await db
    .select({
      id: villaBlocks.id,
      kind: villaBlocks.kind,
      period: villaBlocks.period,
      note: villaBlocks.note,
    })
    .from(villaBlocks)
    .where(
      and(
        eq(villaBlocks.villaId, villaId),
        sql`${villaBlocks.period} && ${pgRange(period)}::daterange`,
      ),
    )
    .orderBy(asc(villaBlocks.period));
  return rows.map((r) => ({ ...r, ...parseRange(r.period) }));
}

/** Aralığın hiçbir bloğa girmeyen parçaları. */
function gaps(period: DateRange, blocks: DateRange[]): DateRange[] {
  const out: DateRange[] = [];
  let at = period.start;
  for (const b of [...blocks].sort((x, y) => compareDates(x.start, y.start))) {
    if (compareDates(b.start, at) > 0) out.push({ start: at, end: b.start });
    if (compareDates(b.end, at) > 0) at = b.end;
  }
  if (compareDates(at, period.end) < 0) out.push({ start: at, end: period.end });
  return out;
}

async function requestOr404(db: Db | Tx, id: string) {
  const [row] = await db.select().from(whatsappRequests).where(eq(whatsappRequests.id, id));
  if (!row) throw new AppError("NOT_FOUND", "Mesaj bulunamadı.");
  return row;
}

const noteOf = (r: Request) => `WhatsApp${r.sender ? `, ${r.sender}` : ""}`.slice(0, 200);

/** Öneriyi takvime işler. Kendi rezervasyonunuzun üstüne yazmaz; zaten kapalı günlere dokunmaz. */
async function apply(
  c: Context<AppEnv>,
  id: string,
  input: { action: "close" | "open"; period: DateRange } | null,
) {
  const { db, redis } = c.get("services");
  const auth = c.get("auth");
  const first = await requestOr404(db, id);
  await villaOr404(db, first.villaId);
  await withActor(db, auth.userId, async (tx) => {
    await lockCalendars(tx, first.villaId);
    const [row] = await tx
      .select()
      .from(whatsappRequests)
      .where(eq(whatsappRequests.id, id))
      .for("update");
    if (!row || (row.status !== "pending" && row.status !== "ignored"))
      throw new AppError("CONFLICT", "Bu mesaj zaten işlenmiş.");
    const action = input?.action ?? (row.kind === "close" ? "close" : null);
    const period = input?.period ?? (row.period ? parseRange(row.period) : null);
    if (!action || !period) throw new AppError("CONFLICT", "Bu mesajın tarihi belli değil.");
    const blocks = await blocksIn(tx, row.villaId, period);
    if (blocks.some((b) => b.kind === "reservation"))
      throw new AppError(
        "CONFLICT",
        action === "close"
          ? "Bu tarihlerde sizin rezervasyonunuz var, önce ona bakın."
          : "Bu tarihlerde sizin rezervasyonunuz var. Açmak için rezervasyonu iptal edin.",
      );
    const made: string[] = [];
    const insert = async (range: DateRange, note: string | null) =>
      single(
        await tx
          .insert(villaBlocks)
          .values({
            villaId: row.villaId,
            period: pgRange(range),
            kind: "owner",
            note,
            source: "whatsapp",
            createdByUserId: auth.userId,
          })
          .returning({ id: villaBlocks.id }),
      ).id;
    if (action === "close") {
      for (const g of gaps(period, blocks)) made.push(await insert(g, noteOf(row)));
    } else {
      const channel = blocks.find((b) => b.kind === "external");
      if (channel)
        throw new AppError(
          "CONFLICT",
          "Bu tarihler Airbnb ya da Booking takviminden kapalı. iCal kayıtları sayfasından açın.",
        );
      for (const b of blocks) {
        await tx.delete(villaBlocks).where(eq(villaBlocks.id, b.id));
        // Kapalı dönemin yalnız istenen günleri açılır; iki yanı kapalı kalır.
        if (compareDates(b.start, period.start) < 0)
          await insert({ start: b.start, end: period.start }, b.note);
        if (compareDates(b.end, period.end) > 0)
          await insert({ start: period.end, end: b.end }, b.note);
      }
    }
    await tx
      .update(whatsappRequests)
      .set({
        status: "applied",
        kind: action,
        period: pgRange(period),
        blockIds: made,
        decidedByUserId: auth.userId,
        decidedAt: c.get("services").now(),
      })
      .where(eq(whatsappRequests.id, id));
    await audit(tx, c, {
      action: action === "close" ? "calendar.block.create" : "calendar.block.delete",
      actorId: auth.userId,
      entityType: "villas",
      entityId: row.villaId,
      after: {
        source: "whatsapp",
        firstNight: period.start,
        checkOut: period.end,
        note: noteOf(row),
      },
    });
  });
  await bumpCache(redis, `villa:${first.villaId}`);
}

export function whatsappRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/whatsapp");

  r.on("GET", "/requests", access.permission("availability.view"), async (c) => {
    await guard(c);
    const { db } = c.get("services");
    const q = parseQuery(c, WhatsappListQuerySchema);
    const inTab = {
      pending: eq(whatsappRequests.status, "pending"),
      done: inArray(whatsappRequests.status, ["applied", "dismissed", "undone"]),
      ignored: eq(whatsappRequests.status, "ignored"),
    };
    const rows = await db
      .select({
        r: whatsappRequests,
        villaTitle,
        groupName: whatsappGroups.name,
        decidedBy: users.fullName,
      })
      .from(whatsappRequests)
      .leftJoin(whatsappGroups, eq(whatsappGroups.id, whatsappRequests.groupId))
      .leftJoin(users, eq(users.id, whatsappRequests.decidedByUserId))
      .where(inTab[q.status])
      .orderBy(
        q.status === "done"
          ? desc(whatsappRequests.decidedAt)
          : q.status === "ignored"
            ? desc(whatsappRequests.sentAt)
            : asc(whatsappRequests.sentAt),
        asc(whatsappRequests.createdAt),
        asc(whatsappRequests.part),
      )
      .limit(q.limit)
      .offset(q.offset);
    const items: WhatsappRequestRow[] = [];
    for (const { r: x, ...rest } of rows) {
      const period = x.period ? parseRange(x.period) : null;
      let calendar: WhatsappRequestRow["calendar"] = null;
      if (period && x.status === "pending") {
        const blocks = await blocksIn(db, x.villaId, period);
        calendar = blocks.some((b) => b.kind === "reservation")
          ? "reservation"
          : !blocks.length
            ? "free"
            : gaps(period, blocks).length
              ? "partly"
              : "closed";
      }
      items.push({
        id: x.id,
        villaId: x.villaId,
        villaTitle: rest.villaTitle,
        groupName: rest.groupName,
        sender: x.sender,
        body: x.body,
        sentAt: x.sentAt.toISOString(),
        kind: x.kind as WhatsappRequestRow["kind"],
        status: x.status as WhatsappRequestRow["status"],
        firstNight: period?.start ?? null,
        checkOut: period?.end ?? null,
        nights: period ? nightCount(period) : null,
        sure: x.sure,
        calendar,
        canUndo:
          (x.status === "applied" && x.blockIds.length > 0) ||
          x.status === "dismissed" ||
          x.status === "undone",
        pasted: x.externalId.startsWith(PASTE),
        decidedAt: x.decidedAt?.toISOString() ?? null,
        decidedBy: rest.decidedBy,
      });
    }
    const totals = await db
      .select({ status: whatsappRequests.status, n: count() })
      .from(whatsappRequests)
      .groupBy(whatsappRequests.status);
    const n = (...s: string[]) =>
      totals.filter((t) => s.includes(t.status)).reduce((sum, t) => sum + t.n, 0);
    const counts = {
      pending: n("pending"),
      done: n("applied", "dismissed", "undone"),
      ignored: n("ignored"),
    };
    const body: WhatsappList = { items, counts, total: counts[q.status] };
    return c.json(body);
  });

  r.on("GET", "/setup", access.permission("availability.view"), async (c) => {
    await guard(c);
    const { db, now } = c.get("services");
    const devices = await db.select().from(whatsappDevices).orderBy(asc(whatsappDevices.createdAt));
    const groups = await db.select().from(whatsappGroups).orderBy(asc(whatsappGroups.name));
    const titles = await db
      .select({
        id: villas.id,
        title: sql<
          string | null
        >`coalesce(${villas.realTitle}, (SELECT t.title FROM villa_translations t WHERE t.villa_id = "villas"."id" ORDER BY (t.locale = 'tr') DESC, t.locale LIMIT 1))`,
      })
      .from(villas)
      .where(isNull(villas.deletedAt));
    const names = titles
      .map((v) => ({ ...v, key: plain(v.title ?? "") }))
      .filter((v) => v.key.replace(/^villa\b/, "").trim().length > 2)
      .sort((a, b) => b.key.length - a.key.length);
    const [stored] = await db.select({ n: count() }).from(whatsappRequests);
    const body: WhatsappSetup = {
      messages: stored?.n ?? 0,
      devices: devices.map((d) => ({
        id: d.id,
        name: d.name,
        kind: d.kind === "phone" ? "phone" : "mac",
        lastSeenAt: d.lastSeenAt?.toISOString() ?? null,
        online: Boolean(
          d.lastSeenAt && now().getTime() - d.lastSeenAt.getTime() < (ONLINE_MS[d.kind] ?? 0),
        ),
      })),
      groups: groups.map((g) => {
        const key = ` ${plain(g.name)} `;
        return {
          id: g.id,
          name: g.name,
          villaId: g.villaId,
          villaTitle: titles.find((v) => v.id === g.villaId)?.title ?? null,
          suggestedVillaId: g.villaId
            ? null
            : (names.find((v) => key.includes(` ${v.key} `))?.id ?? null),
        };
      }),
    };
    return c.json(body);
  });

  /** Yeni cihaz: anahtar YALNIZ bu yanıtta görünür. */
  r.on("POST", "/devices", access.permission("availability.update"), async (c) => {
    await guard(c);
    const { db } = c.get("services");
    const auth = c.get("auth");
    const { name, kind } = await parseBody(c, WhatsappDeviceSchema);
    const token = `vwa_${randomBytes(32).toString("base64url")}`;
    const row = await withActor(db, auth.userId, async (tx) => {
      const d = single(
        await tx
          .insert(whatsappDevices)
          .values({ name, kind, tokenHash: sha256Hex(token), createdByUserId: auth.userId })
          .returning(),
      );
      await audit(tx, c, {
        action: "whatsapp.device.create",
        actorId: auth.userId,
        entityType: "whatsapp_devices",
        entityId: d.id,
        entityTitle: name,
      });
      return d;
    });
    return c.json({ id: row.id, name: row.name, token }, 201);
  });

  r.on("DELETE", "/devices/:id", access.permission("availability.update"), async (c) => {
    await guard(c);
    const { db } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    await withActor(db, auth.userId, async (tx) => {
      const [d] = await tx.delete(whatsappDevices).where(eq(whatsappDevices.id, id)).returning();
      if (!d) throw new AppError("NOT_FOUND", "Cihaz bulunamadı.");
      // Son bilgisayar gidince villayla ilgisi olmayan grupların adı panelde kalmaz.
      const [left] = await tx.select({ n: count() }).from(whatsappDevices);
      if (!left?.n) await tx.delete(whatsappGroups).where(isNull(whatsappGroups.villaId));
      await audit(tx, c, {
        action: "whatsapp.device.delete",
        actorId: auth.userId,
        entityType: "whatsapp_devices",
        entityId: id,
        entityTitle: d.name,
      });
    });
    return c.body(null, 204);
  });

  /** Bağlı bilgisayar yokken grupları ve mesajları siler. Takvimde kapatılmış tarihler değişmez. */
  r.on("DELETE", "/data", access.permission("availability.update"), async (c) => {
    await guard(c);
    const { db } = c.get("services");
    const auth = c.get("auth");
    await withActor(db, auth.userId, async (tx) => {
      const [left] = await tx.select({ n: count() }).from(whatsappDevices);
      if (left?.n) throw new AppError("CONFLICT", "Önce bağlı bilgisayarı kaldırın.");
      await tx.delete(whatsappRequests);
      await tx.delete(whatsappGroups);
      await audit(tx, c, {
        action: "whatsapp.data.delete",
        actorId: auth.userId,
        entityType: "whatsapp_groups",
      });
    });
    return c.body(null, 204);
  });

  /** Grubu villayla eşleştirir; `villaId: null` eşleştirmeyi kaldırır (mesajları artık alınmaz). */
  r.on("PUT", "/groups/:id", access.permission("availability.update"), async (c) => {
    await guard(c);
    const { db, now } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const { villaId } = await parseBody(c, WhatsappGroupSchema);
    if (villaId) await villaOr404(db, villaId);
    await withActor(db, auth.userId, async (tx) => {
      const [g] = await tx
        .select()
        .from(whatsappGroups)
        .where(eq(whatsappGroups.id, id))
        .for("update");
      if (!g) throw new AppError("NOT_FOUND", "Grup bulunamadı.");
      await tx
        .update(whatsappGroups)
        .set({ villaId, pairedAt: villaId ? (g.villaId ? g.pairedAt : now()) : null })
        .where(eq(whatsappGroups.id, id));
      await audit(tx, c, {
        action: "whatsapp.group.update",
        actorId: auth.userId,
        entityType: "whatsapp_groups",
        entityId: id,
        entityTitle: g.name,
        before: { villaId: g.villaId },
        after: { villaId },
      });
    });
    return c.json({ ok: true });
  });

  /** Elle yapıştırılan mesajlar (cihaz kapalıyken ya da denemek için). */
  r.on("POST", "/paste", access.permission("availability.create"), async (c) => {
    await guard(c);
    const { db, now } = c.get("services");
    const { villaId, text } = await parseBody(c, WhatsappPasteSchema);
    await villaOr404(db, villaId);
    let added = 0;
    for (const m of splitPastedMessages(text).slice(0, 100))
      added += await store(db, {
        externalId: `${PASTE}${randomBytes(12).toString("hex")}`,
        groupId: null,
        villaId,
        sender: m.sender,
        text: m.text.slice(0, 4000),
        sentAt: now(),
      });
    return c.json({ added }, 201);
  });

  r.on("POST", "/requests/apply-all", access.permission("availability.create"), async (c) => {
    await guard(c);
    const { ids } = await parseBody(c, WhatsappApplyAllSchema);
    const { db } = c.get("services");
    // Yalnız tarihi açık kapatmalar toplu onaylanır; açma, opsiyon ve belirsizler tek tek.
    const rows = await db
      .select({ id: whatsappRequests.id })
      .from(whatsappRequests)
      .where(
        and(
          inArray(whatsappRequests.id, ids),
          eq(whatsappRequests.status, "pending"),
          eq(whatsappRequests.kind, "close"),
          eq(whatsappRequests.sure, true),
          isNotNull(whatsappRequests.period),
        ),
      )
      .orderBy(asc(whatsappRequests.sentAt));
    let applied = 0;
    for (const { id } of rows)
      try {
        await apply(c, id, null);
        applied += 1;
      } catch (err) {
        // Çakışan mesaj listede kalır, diğerleri etkilenmez.
        if (!(err instanceof AppError)) throw err;
      }
    return c.json({ applied, left: ids.length - applied });
  });

  r.on("POST", "/requests/:id/apply", access.permission("availability.create"), async (c) => {
    await guard(c);
    const input = await parseBody(c, WhatsappApplySchema);
    if (
      input.action === "open" &&
      !c.get("auth").authz.isSuperAdmin &&
      !c.get("auth").authz.permissions.has("availability.delete")
    )
      throw new AppError("FORBIDDEN", "Kapalı tarihleri açma yetkiniz yok.");
    const start = parseCalendarDate(input.firstNight);
    const end = parseCalendarDate(input.checkOut);
    if (!start || !end || compareDates(start, end) >= 0 || nightCount({ start, end }) > 400)
      throw new AppError("VALIDATION_FAILED", "Çıkış günü ilk geceden sonra olmalı.", [
        { path: "checkOut", message: "Çıkış günü ilk geceden sonra olmalı" },
      ]);
    await apply(c, uuidParam(c, "id"), { action: input.action, period: { start, end } });
    return c.json({ ok: true });
  });

  r.on("POST", "/requests/:id/dismiss", access.permission("availability.create"), async (c) => {
    await guard(c);
    const { db, now } = c.get("services");
    const id = uuidParam(c, "id");
    const done = await db
      .update(whatsappRequests)
      .set({ status: "dismissed", decidedByUserId: c.get("auth").userId, decidedAt: now() })
      .where(and(eq(whatsappRequests.id, id), eq(whatsappRequests.status, "pending")))
      .returning({ id: whatsappRequests.id });
    if (!done.length) {
      await requestOr404(db, id);
      throw new AppError("CONFLICT", "Bu mesaj zaten işlenmiş.");
    }
    return c.json({ ok: true });
  });

  /** Elle yapıştırılan kaydı siler; takvime dokunmaz. */
  r.on("DELETE", "/requests/:id", access.permission("availability.create"), async (c) => {
    await guard(c);
    const { db } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    await withActor(db, auth.userId, async (tx) => {
      const row = await requestOr404(tx, id);
      if (!row.externalId.startsWith(PASTE))
        throw new AppError("CONFLICT", "Gruptan gelen mesaj silinemez, Geç diyebilirsiniz.");
      await tx.delete(whatsappRequests).where(eq(whatsappRequests.id, id));
      await audit(tx, c, {
        action: "whatsapp.request.delete",
        actorId: auth.userId,
        entityType: "villas",
        entityId: row.villaId,
        before: { period: row.period, status: row.status },
      });
    });
    return c.body(null, 204);
  });

  /** Kapatmayı geri alır (açılan blokları kaldırır) ya da geçilmiş mesajı alır; mesaj yeniden onay bekler. */
  r.on("POST", "/requests/:id/undo", access.permission("availability.create"), async (c) => {
    await guard(c);
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const first = await requestOr404(db, id);
    await withActor(db, auth.userId, async (tx) => {
      await lockCalendars(tx, first.villaId);
      const [row] = await tx
        .select()
        .from(whatsappRequests)
        .where(eq(whatsappRequests.id, id))
        .for("update");
      if (row?.status === "dismissed" || row?.status === "undone") {
        await tx
          .update(whatsappRequests)
          .set({ status: "pending", decidedAt: null, decidedByUserId: null })
          .where(eq(whatsappRequests.id, id));
        return;
      }
      if (row?.status !== "applied" || !row.blockIds.length)
        throw new AppError("CONFLICT", "Bu işlem geri alınamaz, takvimden düzeltin.");
      await tx
        .delete(villaBlocks)
        .where(and(inArray(villaBlocks.id, row.blockIds), eq(villaBlocks.kind, "owner")));
      await tx
        .update(whatsappRequests)
        .set({
          status: "pending",
          blockIds: [],
          decidedByUserId: null,
          decidedAt: null,
        })
        .where(eq(whatsappRequests.id, id));
      await audit(tx, c, {
        action: "calendar.block.delete",
        actorId: auth.userId,
        entityType: "villas",
        entityId: row.villaId,
        before: { source: "whatsapp", period: row.period, note: noteOf(row) },
      });
    });
    await bumpCache(redis, `villa:${first.villaId}`);
    return c.json({ ok: true });
  });

  /**
   * CİHAZ UCU — oturum yok, cihazın kendi anahtarı (`Authorization: Bearer vwa_…`). Grup adlarını ve eşleştirilmiş
   * grupların mesajlarını alır; hangi grupların izleneceğini döner. Cihaz takvimi değiştiremez, panelden veri okuyamaz.
   */
  r.on("POST", "/device/sync", access.public, async (c) => {
    const { db, now } = c.get("services");
    const token = /^Bearer (vwa_[\w-]{43})$/.exec(c.req.header("authorization") ?? "")?.[1];
    const [device] = token
      ? await db
          .update(whatsappDevices)
          .set({ lastSeenAt: now() })
          .where(eq(whatsappDevices.tokenHash, sha256Hex(token)))
          .returning({ id: whatsappDevices.id })
      : [];
    if (!device) throw new AppError("UNAUTHENTICATED", "Cihaz anahtarı geçersiz.");
    const input = await parseBody(c, WhatsappSyncSchema);
    if (input.groups?.length)
      await db
        .insert(whatsappGroups)
        .values(
          [...new Map(input.groups.map((g) => [g.id, g])).values()].map((g) => ({
            externalId: g.id,
            name: g.name.replace(/[\u200e\u200f]/g, "").trim() || "Adsız grup",
          })),
        )
        .onConflictDoUpdate({
          target: whatsappGroups.externalId,
          set: { name: sql`excluded.name` },
          setWhere: sql`${whatsappGroups.name} <> excluded.name`,
        });
    const paired = await db
      .select()
      .from(whatsappGroups)
      .where(and(isNotNull(whatsappGroups.villaId), isNotNull(whatsappGroups.pairedAt)));
    const floor = now().getTime() - MAX_LOOKBACK_MS;
    const since = (g: (typeof paired)[number]) =>
      new Date(Math.max((g.pairedAt?.getTime() ?? 0) - CLOCK_SLACK_MS, floor));
    let added = 0;
    for (const m of input.messages ?? []) {
      const g = paired.find((x) => x.externalId === m.groupId);
      const sentAt = new Date(m.sentAt);
      if (!g?.villaId || sentAt < since(g)) continue;
      added += await store(db, {
        externalId: m.id,
        groupId: g.id,
        villaId: g.villaId,
        sender: m.sender ?? null,
        text: m.text,
        sentAt,
      });
    }
    await db
      .delete(whatsappRequests)
      .where(
        and(
          eq(whatsappRequests.status, "ignored"),
          lt(whatsappRequests.createdAt, new Date(now().getTime() - IGNORED_DAYS * 86_400_000)),
        ),
      );
    return c.json({
      added,
      watch: paired.map((g) => ({ id: g.externalId, since: since(g).toISOString() })),
    });
  });

  return r;
}
