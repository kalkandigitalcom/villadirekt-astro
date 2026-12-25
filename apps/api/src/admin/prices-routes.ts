import {
  DiscountInputSchema,
  PriceBulkSchema,
  PriceInputSchema,
  PricePhotoSchema,
  PriceQuerySchema,
  PriceUpdateSchema,
  RangeSchema,
} from "@villa/contracts";
import {
  addDays,
  BUSINESS_TIME_ZONE,
  compareDates,
  findOverlap,
  fromDecimal,
  lastDayOf,
  nightCount,
  overlaps,
  overwritePeriod,
  parseCalendarDate,
  percentToBasisPoints,
  todayIn,
  unpricedRanges,
  type CalendarDate,
  type Currency,
  type DateRange,
  type PeriodPlan,
} from "@villa/domain";
import { villaDiscounts, villaPrices } from "@villa/db/schema";
import { and, asc, eq, sql } from "drizzle-orm";
import type { Context } from "hono";
import { audit } from "../http/audit.ts";
import { bumpCache } from "../http/cache.ts";
import type { AppEnv } from "../http/context.ts";
import { withActor, type Tx } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { consume, LIMITS } from "../auth/rate-limit.ts";
import { readPhotoText } from "../integrations/photo-text.ts";
import { parseBody, parseQuery, uuidParam } from "../http/validate.ts";
import { assertPaidFeature } from "./paid-features.ts";
import { access, AdminRouter } from "./router.ts";
import { parseRange, toPriceRule, villaOr404 } from "./villas-routes.ts";

/**
 * FİYAT VE İNDİRİM DÖNEMLERİ.
 * - Arayüz "ilk gece – son gece" (son gece dahil) girer; saklama yarı açık `[giriş, çıkış)`.
 * - Aynı villada dönemler çakışamaz: `strict` modda çakışan dönem 409 ile bildirilir;
 *   `overwrite` modda aralıktaki mevcut dönemler kırpılır/bölünür (aralık dışı geceler değişmez).
 *   Veritabanının EXCLUDE kısıtı her durumda son güvencedir; villa bazlı işlem kilidi eşzamanlı
 *   yazmaları sıraya sokar.
 * - Eksik gece kontrolü: liste yanıtı, istenen aralıktaki fiyatsız geceleri aralıklar halinde döner.
 * - Tutar 0 girilemez (fiyatsız gece = dönem yok); temizlemek için `clear` kullanılır.
 */
const MAX_PERIOD_NIGHTS = 730;
const MAX_MINOR = 1_000_000_000_000;

type Db = AppEnv["Variables"]["services"]["db"];

function range(input: { firstNight: string; lastNight: string }): DateRange {
  const first = parseCalendarDate(input.firstNight);
  const last = parseCalendarDate(input.lastNight);
  const issues: { path: string; message: string }[] = [];
  if (!first) issues.push({ path: "firstNight", message: "Geçersiz tarih" });
  if (!last) issues.push({ path: "lastNight", message: "Geçersiz tarih" });
  if (first && last && compareDates(last, first) < 0)
    issues.push({ path: "lastNight", message: "Son gece ilk geceden önce olamaz" });
  if (!first || !last || issues.length > 0)
    throw new AppError("VALIDATION_FAILED", "Tarih aralığı geçersiz.", issues);
  const result = { start: first, end: addDays(last, 1) };
  if (nightCount(result) > MAX_PERIOD_NIGHTS)
    throw new AppError("VALIDATION_FAILED", "Dönem en fazla 2 yıl olabilir.", [
      { path: "lastNight", message: `En fazla ${MAX_PERIOD_NIGHTS} gece` },
    ]);
  return result;
}

function amount(value: string, currency: Currency, path: string): number {
  const minor = fromDecimal(value, currency).amount;
  if (minor <= 0 || minor > MAX_MINOR)
    throw new AppError("VALIDATION_FAILED", "Tutar geçersiz.", [
      { path, message: "Tutar sıfırdan büyük olmalı (fiyatı kaldırmak için temizleyin)" },
    ]);
  return minor;
}

const pg = (r: DateRange) => `[${r.start},${r.end})`;
const display = (r: DateRange) => ({
  firstNight: r.start,
  lastNight: lastDayOf(r),
  checkOut: r.end,
  nights: nightCount(r),
});

async function lockVilla(tx: Tx, villaId: string) {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`villa_prices:${villaId}`}, 0))`,
  );
}

async function loadPrices(db: Db | Tx, villaId: string) {
  return (
    await db
      .select()
      .from(villaPrices)
      .where(eq(villaPrices.villaId, villaId))
      .orderBy(asc(villaPrices.period))
  ).map((row) => ({
    id: row.id,
    period: parseRange(row.period),
    nightlyMinor: row.nightlyMinor,
    currency: row.currency,
  }));
}

async function loadDiscounts(db: Db | Tx, villaId: string) {
  return (
    await db
      .select()
      .from(villaDiscounts)
      .where(eq(villaDiscounts.villaId, villaId))
      .orderBy(asc(villaDiscounts.period))
  ).map((row) => ({
    id: row.id,
    period: parseRange(row.period),
    kind: row.kind,
    percentBp: row.percentBp,
    fixedMinor: row.fixedMinor,
    fixedCurrency: row.fixedCurrency,
  }));
}

function conflict(kind: "fiyat" | "indirim", other: { period: DateRange }) {
  const d = display(other.period);
  return new AppError(
    "CONFLICT",
    `Bu aralık mevcut bir ${kind} dönemiyle çakışıyor (${d.firstNight} – ${d.lastNight}).`,
    [{ path: "firstNight", message: `Çakışan dönem: ${d.firstNight} – ${d.lastNight}` }],
  );
}

/** Planı (sil / kırp / ekle) aynı transaction'da uygular. */
async function applyPlan<T>(
  tx: Tx,
  plan: PeriodPlan<T>,
  table: typeof villaPrices | typeof villaDiscounts,
  villaId: string,
  values: (value: T) => Record<string, unknown>,
) {
  for (const id of plan.remove) await tx.delete(table).where(eq(table.id, id));
  for (const u of plan.update)
    await tx
      .update(table)
      .set({ period: pg(u.period) })
      .where(eq(table.id, u.id));
  for (const i of plan.insert)
    await tx.insert(table).values({ villaId, period: pg(i.period), ...values(i.value) } as never);
}

function presentPrice(p: Awaited<ReturnType<typeof loadPrices>>[number]) {
  return { id: p.id, ...display(p.period), nightlyMinor: p.nightlyMinor, currency: p.currency };
}

function presentDiscount(d: Awaited<ReturnType<typeof loadDiscounts>>[number]) {
  return {
    id: d.id,
    ...display(d.period),
    kind: d.kind,
    percentBp: d.percentBp,
    fixedMinor: d.fixedMinor,
    fixedCurrency: d.fixedCurrency,
  };
}

async function overview(
  c: Context<AppEnv>,
  villaId: string,
  from?: CalendarDate,
  to?: CalendarDate,
) {
  const { db, now } = c.get("services");
  const start = from ?? todayIn(BUSINESS_TIME_ZONE, now());
  const end = to && compareDates(to, start) > 0 ? to : addDays(start, 365);
  const prices = await loadPrices(db, villaId);
  const discounts = await loadDiscounts(db, villaId);
  return {
    prices: prices.map(presentPrice),
    discounts: discounts.map(presentDiscount),
    coverage: {
      from: start,
      to: end,
      unpriced: unpricedRanges(
        { start, end },
        prices.map((p) =>
          toPriceRule({ period: pg(p.period), nightlyMinor: p.nightlyMinor, currency: p.currency }),
        ),
      ).map(display),
    },
  };
}

/**
 * Özel gecelik fiyatın para birimi = o tarihlerdeki GERÇEK fiyat döneminin para birimi (kullanıcı kararı,
 * 22.11.2026). Elle seçilmez; böylece GBP dönemine yazılan "8.500" yanlışlıkla 8.500 TL olarak kaydedilemez.
 */
function stayPriceCurrency(
  prices: readonly { period: DateRange; currency: Currency }[],
  period: DateRange,
): Currency {
  const found = [
    ...new Set(prices.filter((p) => overlaps(p.period, period)).map((p) => p.currency)),
  ];
  if (found.length === 0)
    throw new AppError("VALIDATION_FAILED", "Bu tarihlerde fiyat dönemi yok.", [
      {
        path: "fixedAmount",
        message:
          "Özel gecelik fiyat için önce bu tarihlere fiyat girin (para birimi fiyattan alınır).",
      },
    ]);
  if (found.length > 1)
    throw new AppError(
      "VALIDATION_FAILED",
      "Seçilen tarihler farklı para birimli fiyat dönemlerine yayılıyor.",
      [
        {
          path: "firstNight",
          message: `Tarihler ${found.join(" ve ")} fiyatlı dönemleri kapsıyor; özel fiyatı her dönem için ayrı girin.`,
        },
      ],
    );
  return found[0] as Currency;
}

/** Fiyat dönemi kaydedilirken: çakışan özel gecelik fiyatlar başka para birimindeyse reddedilir. */
function assertDiscountCurrencies(
  discounts: readonly { period: DateRange; kind: string; fixedCurrency: Currency | null }[],
  period: DateRange,
  currency: Currency,
) {
  const other = discounts.find(
    (d) => d.kind === "fixed" && d.fixedCurrency !== currency && overlaps(d.period, period),
  );
  if (other) {
    const d = display(other.period);
    throw new AppError(
      "CONFLICT",
      `Bu tarihlerde ${other.fixedCurrency} ile girilmiş özel gecelik fiyat var (${d.firstNight} – ${d.lastNight}).`,
      [
        {
          path: "currency",
          message: `Fiyatı ${currency} yapmadan önce o özel fiyatı silin; özel fiyat, fiyatın para birimiyle girilir.`,
        },
      ],
    );
  }
}

function discountValues(
  input: {
    kind: "percent" | "fixed";
    percent?: number | undefined;
    fixedAmount?: string | undefined;
  },
  fixedCurrency: () => Currency,
) {
  if (input.kind === "percent") {
    if (input.percent === undefined || input.fixedAmount !== undefined)
      throw new AppError("VALIDATION_FAILED", "Yüzde indirimde yalnız yüzde girilir.", [
        { path: "percent", message: "Yüzde girin (0,01–100)" },
      ]);
    return {
      kind: "percent" as const,
      percentBp: percentToBasisPoints(input.percent),
      fixedMinor: null,
      fixedCurrency: null,
    };
  }
  if (!input.fixedAmount || input.percent !== undefined)
    throw new AppError("VALIDATION_FAILED", "Özel fiyatta gecelik tutar girilir.", [
      { path: "fixedAmount", message: "Gecelik tutarı girin" },
    ]);
  const currency = fixedCurrency();
  return {
    kind: "fixed" as const,
    percentBp: null,
    fixedMinor: amount(input.fixedAmount, currency, "fixedAmount"),
    fixedCurrency: currency,
  };
}

export function pricesRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/villas");

  r.on("GET", "/:id/prices", access.permission("prices.view"), async (c) => {
    const villaId = uuidParam(c, "id");
    await villaOr404(c.get("services").db, villaId, { allowDeleted: true });
    const q = parseQuery(c, PriceQuerySchema);
    return c.json(
      await overview(
        c,
        villaId,
        q.from ? (parseCalendarDate(q.from) ?? undefined) : undefined,
        q.to ? (parseCalendarDate(q.to) ?? undefined) : undefined,
      ),
    );
  });

  r.on("POST", "/:id/prices", access.permission("prices.create"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const villaId = uuidParam(c, "id");
    const input = await parseBody(c, PriceInputSchema);
    const period = range(input);
    const nightlyMinor = amount(input.nightlyAmount, input.currency, "nightlyAmount");
    await villaOr404(db, villaId);
    if (input.mode === "overwrite" && !c.get("auth").authz.permissions.has("prices.update"))
      throw new AppError(
        "FORBIDDEN",
        "Mevcut fiyatların üzerine yazmak için fiyat düzenleme yetkisi gerekir.",
      );
    await withActor(db, auth.userId, async (tx) => {
      await lockVilla(tx, villaId);
      const existing = await loadPrices(tx, villaId);
      const records = existing.map((p) => ({
        id: p.id,
        period: p.period,
        value: { nightlyMinor: p.nightlyMinor, currency: p.currency },
      }));
      if (input.mode === "strict") {
        const clash = findOverlap([...records, { id: "new", period, value: null }]);
        if (clash) throw conflict("fiyat", clash[0].id === "new" ? clash[1] : clash[0]);
      }
      assertDiscountCurrencies(await loadDiscounts(tx, villaId), period, input.currency);
      const plan = overwritePeriod(records, period, { nightlyMinor, currency: input.currency });
      await applyPlan(tx, plan, villaPrices, villaId, (v) => v);
      await audit(tx, c, {
        action: input.mode === "overwrite" ? "price.overwrite" : "price.create",
        actorId: auth.userId,
        entityType: "villas",
        entityId: villaId,
        before:
          plan.remove.length + plan.update.length > 0
            ? existing
                .filter((p) => plan.remove.includes(p.id) || plan.update.some((u) => u.id === p.id))
                .map(presentPrice)
            : undefined,
        after: { ...display(period), nightlyMinor, currency: input.currency },
      });
    });
    await bumpCache(redis, `villa:${villaId}`, "villas");
    return c.json(await overview(c, villaId), 201);
  });

  /** Fiyat listesi fotoğrafındaki yazıyı metne döker; hiçbir şey kaydetmez. */
  r.on("POST", "/:id/prices/read-photo", access.permission("prices.create"), async (c) => {
    const { db, redis, http, integrations } = c.get("services");
    const villaId = uuidParam(c, "id");
    await assertPaidFeature(db, c.get("auth").authz, "priceImport");
    const { data } = await parseBody(c, PricePhotoSchema);
    await villaOr404(db, villaId);
    if (!integrations.geminiKey) throw new AppError("CONFLICT", "Fotoğraf okuma açık değil.");
    await consume(redis, LIMITS.photoRead(c.get("auth").userId));
    const text = await readPhotoText(http, integrations.geminiKey, { mime: "image/jpeg", data });
    return c.json({ text });
  });

  /** Birden çok dönem tek işlemde: çakışma veya hata olursa hiçbiri yazılmaz. */
  r.on("POST", "/:id/prices/bulk", access.permission("prices.create"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const villaId = uuidParam(c, "id");
    await assertPaidFeature(db, auth.authz, "priceImport");
    const input = await parseBody(c, PriceBulkSchema);
    const items = input.periods.map((p, i) => ({
      id: `new-${i}`,
      period: range(p),
      value: {
        nightlyMinor: amount(p.nightlyAmount, p.currency, `periods.${i}.nightlyAmount`),
        currency: p.currency,
      },
    }));
    const inside = findOverlap(items);
    if (inside) throw conflict("fiyat", inside[0]);
    await villaOr404(db, villaId);
    if (input.mode === "overwrite" && !auth.authz.permissions.has("prices.update"))
      throw new AppError(
        "FORBIDDEN",
        "Mevcut fiyatların üzerine yazmak için fiyat düzenleme yetkisi gerekir.",
      );
    await withActor(db, auth.userId, async (tx) => {
      await lockVilla(tx, villaId);
      const before = await loadPrices(tx, villaId);
      const discounts = await loadDiscounts(tx, villaId);
      if (input.mode === "strict")
        for (const item of items) {
          const clash = before.find((p) => overlaps(p.period, item.period));
          if (clash) throw conflict("fiyat", clash);
        }
      for (const item of items) {
        assertDiscountCurrencies(discounts, item.period, item.value.currency);
        const records = (await loadPrices(tx, villaId)).map((p) => ({
          id: p.id,
          period: p.period,
          value: { nightlyMinor: p.nightlyMinor, currency: p.currency },
        }));
        const plan = overwritePeriod(records, item.period, item.value);
        await applyPlan(tx, plan, villaPrices, villaId, (v) => v);
      }
      const replaced = before.filter((p) => items.some((i) => overlaps(p.period, i.period)));
      await audit(tx, c, {
        action: "price.bulk",
        actorId: auth.userId,
        entityType: "villas",
        entityId: villaId,
        before: replaced.length ? replaced.map(presentPrice) : undefined,
        after: items.map((i) => ({ ...display(i.period), ...i.value })),
      });
    });
    await bumpCache(redis, `villa:${villaId}`, "villas");
    return c.json(await overview(c, villaId), 201);
  });

  r.on("PUT", "/:id/prices/:priceId", access.permission("prices.update"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const villaId = uuidParam(c, "id");
    const priceId = uuidParam(c, "priceId");
    const input = await parseBody(c, PriceUpdateSchema);
    const period = range(input);
    const nightlyMinor = amount(input.nightlyAmount, input.currency, "nightlyAmount");
    await villaOr404(db, villaId);
    await withActor(db, auth.userId, async (tx) => {
      await lockVilla(tx, villaId);
      const existing = await loadPrices(tx, villaId);
      const target = existing.find((p) => p.id === priceId);
      if (!target) throw new AppError("NOT_FOUND", "Fiyat dönemi bulunamadı.");
      const clash = findOverlap([
        ...existing.filter((p) => p.id !== priceId),
        { id: priceId, period, nightlyMinor, currency: input.currency },
      ]);
      if (clash) throw conflict("fiyat", clash[0].id === priceId ? clash[1] : clash[0]);
      assertDiscountCurrencies(await loadDiscounts(tx, villaId), period, input.currency);
      await tx
        .update(villaPrices)
        .set({ period: pg(period), nightlyMinor, currency: input.currency })
        .where(eq(villaPrices.id, priceId));
      await audit(tx, c, {
        action: "price.update",
        actorId: auth.userId,
        entityType: "villas",
        entityId: villaId,
        before: presentPrice(target),
        after: { ...display(period), nightlyMinor, currency: input.currency },
      });
    });
    await bumpCache(redis, `villa:${villaId}`, "villas");
    return c.json(await overview(c, villaId));
  });

  r.on("DELETE", "/:id/prices/:priceId", access.permission("prices.delete"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const villaId = uuidParam(c, "id");
    const priceId = uuidParam(c, "priceId");
    await villaOr404(db, villaId);
    await withActor(db, auth.userId, async (tx) => {
      await lockVilla(tx, villaId);
      const target = (await loadPrices(tx, villaId)).find((p) => p.id === priceId);
      if (!target) throw new AppError("NOT_FOUND", "Fiyat dönemi bulunamadı.");
      await tx.delete(villaPrices).where(eq(villaPrices.id, priceId));
      await audit(tx, c, {
        action: "price.delete",
        actorId: auth.userId,
        entityType: "villas",
        entityId: villaId,
        before: presentPrice(target),
      });
    });
    await bumpCache(redis, `villa:${villaId}`, "villas");
    return c.json(await overview(c, villaId));
  });

  /** Aralıktaki fiyatları kaldırır (kısmen kapsanan dönemler kırpılır). */
  r.on("POST", "/:id/prices/clear", access.permission("prices.delete"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const villaId = uuidParam(c, "id");
    const period = range(await parseBody(c, RangeSchema));
    await villaOr404(db, villaId);
    await withActor(db, auth.userId, async (tx) => {
      await lockVilla(tx, villaId);
      const existing = await loadPrices(tx, villaId);
      const plan = overwritePeriod(
        existing.map((p) => ({
          id: p.id,
          period: p.period,
          value: { nightlyMinor: p.nightlyMinor, currency: p.currency },
        })),
        period,
        null,
      );
      await applyPlan(tx, plan, villaPrices, villaId, (v) => v);
      await audit(tx, c, {
        action: "price.clear",
        actorId: auth.userId,
        entityType: "villas",
        entityId: villaId,
        // Silinen fiyatlar kayıtta kalır (toplu silme geri alınamaz).
        before: existing.filter((p) => overlaps(p.period, period)).map(presentPrice),
        after: display(period),
      });
    });
    await bumpCache(redis, `villa:${villaId}`, "villas");
    return c.json(await overview(c, villaId));
  });

  /* ─── İndirimler / özel fiyatlar ─── */

  r.on("POST", "/:id/discounts", access.permission("prices.create"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const villaId = uuidParam(c, "id");
    const input = await parseBody(c, DiscountInputSchema);
    const period = range(input);
    if (input.kind === "percent") discountValues(input, () => "TRY"); // biçim denetimi erken
    await villaOr404(db, villaId);
    if (input.mode === "overwrite" && !auth.authz.permissions.has("prices.update"))
      throw new AppError(
        "FORBIDDEN",
        "Mevcut indirimlerin üzerine yazmak için fiyat düzenleme yetkisi gerekir.",
      );
    await withActor(db, auth.userId, async (tx) => {
      await lockVilla(tx, villaId);
      const prices = await loadPrices(tx, villaId);
      const values = discountValues(input, () => stayPriceCurrency(prices, period));
      const existing = await loadDiscounts(tx, villaId);
      const records = existing.map(({ id, period: p, ...v }) => ({ id, period: p, value: v }));
      if (input.mode === "strict") {
        const clash = findOverlap([...records, { id: "new", period, value: null }]);
        if (clash) throw conflict("indirim", clash[0].id === "new" ? clash[1] : clash[0]);
      }
      await applyPlan(
        tx,
        overwritePeriod(records, period, values),
        villaDiscounts,
        villaId,
        (v) => v,
      );
      await audit(tx, c, {
        action: input.mode === "overwrite" ? "discount.overwrite" : "discount.create",
        actorId: auth.userId,
        entityType: "villas",
        entityId: villaId,
        after: { ...display(period), ...values },
      });
    });
    await bumpCache(redis, `villa:${villaId}`, "villas");
    return c.json(await overview(c, villaId), 201);
  });

  r.on("DELETE", "/:id/discounts/:discountId", access.permission("prices.delete"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const villaId = uuidParam(c, "id");
    const discountId = uuidParam(c, "discountId");
    await villaOr404(db, villaId);
    await withActor(db, auth.userId, async (tx) => {
      await lockVilla(tx, villaId);
      const target = (await loadDiscounts(tx, villaId)).find((d) => d.id === discountId);
      if (!target) throw new AppError("NOT_FOUND", "İndirim bulunamadı.");
      await tx
        .delete(villaDiscounts)
        .where(and(eq(villaDiscounts.id, discountId), eq(villaDiscounts.villaId, villaId)));
      await audit(tx, c, {
        action: "discount.delete",
        actorId: auth.userId,
        entityType: "villas",
        entityId: villaId,
        before: presentDiscount(target),
      });
    });
    await bumpCache(redis, `villa:${villaId}`, "villas");
    return c.json(await overview(c, villaId));
  });

  r.on("POST", "/:id/discounts/clear", access.permission("prices.delete"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const villaId = uuidParam(c, "id");
    const period = range(await parseBody(c, RangeSchema));
    await villaOr404(db, villaId);
    await withActor(db, auth.userId, async (tx) => {
      await lockVilla(tx, villaId);
      const existing = await loadDiscounts(tx, villaId);
      const plan = overwritePeriod(
        existing.map(({ id, period: p, ...v }) => ({ id, period: p, value: v })),
        period,
        null,
      );
      await applyPlan(tx, plan, villaDiscounts, villaId, (v) => v);
      await audit(tx, c, {
        action: "discount.clear",
        actorId: auth.userId,
        entityType: "villas",
        entityId: villaId,
        after: display(period),
      });
    });
    await bumpCache(redis, `villa:${villaId}`, "villas");
    return c.json(await overview(c, villaId));
  });

  return r;
}
