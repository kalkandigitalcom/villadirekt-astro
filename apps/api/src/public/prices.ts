import {
  addDays,
  compareDates,
  convert,
  money,
  evaluateSearchCandidate,
  eachNight,
  containsNight,
  nightlyPriceRanges,
  type Block,
  type NightlyPriceRange,
  type SearchContext,
} from "@villa/domain";
import { exchangeRates, villaBlocks, villaDiscounts, villas } from "@villa/db/schema";
import { and, eq, inArray, sql } from "drizzle-orm";
import { parseRange } from "../admin/villas-routes.ts";
import type { AdminServices } from "../http/context.ts";
import { loadRates, siteTerms, today, villaPricingBatch } from "../reservations/service.ts";

/** Fiyat motoruna giren villa sütunları (liste ve aramada aynı seçim). */
export const pricingColumns = {
  id: villas.id,
  cleaningFeeMinor: villas.cleaningFeeMinor,
  cleaningCurrency: villas.cleaningCurrency,
  cleaningWaivedFromNights: villas.cleaningWaivedFromNights,
  poolHeatingFeeMinor: villas.poolHeatingFeeMinor,
  poolHeatingCurrency: villas.poolHeatingCurrency,
  poolHeatingMonths: villas.poolHeatingMonths,
};

export async function searchContext(
  services: AdminServices,
): Promise<SearchContext & { maxStayNights: number }> {
  const [rates, terms] = await Promise.all([loadRates(services.db), siteTerms(services.db)]);
  return {
    today: today(services.now()),
    rates,
    orphanRuleEnabled: terms.orphanGapRuleEnabled,
    maxStayNights: terms.maxStayNights,
  };
}

/**
 * Liste kartları için "…'den başlayan" gecelik fiyat (TRY kuruş). Arama ile aynı domain kuralı:
 * bugünden sonra geçerli en düşük fiyat; kuru tanımsız para birimi tahmin edilmez (null).
 */
export async function fromNightlyPrices(
  services: AdminServices,
  ids: readonly string[],
): Promise<Map<string, number | null>> {
  const out = new Map<string, number | null>();
  if (ids.length === 0) return out;
  const rows = await services.db
    .select(pricingColumns)
    .from(villas)
    .where(inArray(villas.id, [...ids]));
  const [pricing, ctx] = await Promise.all([
    villaPricingBatch(services.db, rows),
    searchContext(services),
  ]);
  const none = { stay: null, guests: null, bedrooms: null, priceMin: null, priceMax: null };
  for (const r of rows) {
    const villaPricing = pricing.get(r.id);
    if (!villaPricing) continue;
    const e = evaluateSearchCandidate(
      {
        id: r.id,
        sortOrder: 0,
        maxGuests: null,
        bedrooms: null,
        minimumStayNights: null,
        pricing: villaPricing,
        blocks: [],
      },
      none,
      ctx,
    );
    out.set(r.id, e.match ? (e.fromNightly?.amount ?? null) : null);
  }
  return out;
}

/**
 * Villa sayfasındaki fiyat tablosu: bugünden itibaren dönem dönem gecelik fiyat (TRY kuruş, indirim dahil; takvimdeki
 * fiyatlarla aynı kaynak). Aynı fiyatlı ardışık geceler tek satır; en fazla 2 yıl. Bilgi amaçlı: kesin tutar teklifte.
 */
export async function villaPricePeriods(
  services: AdminServices,
  villaId: string,
): Promise<
  {
    firstNight: string;
    lastNight: string;
    nightlyMinor: number;
    /** İndirimsiz gecelik; yalnız indirimli dönemde. */
    baseNightlyMinor?: number;
  }[]
> {
  const [row] = await services.db.select(pricingColumns).from(villas).where(eq(villas.id, villaId));
  if (!row) return [];
  const [pricing, rates] = await Promise.all([
    villaPricingBatch(services.db, [row]),
    loadRates(services.db),
  ]);
  const villaPricing = pricing.get(villaId);
  if (!villaPricing || villaPricing.prices.length === 0) return [];
  const start = today(services.now());
  const cap = addDays(start, 730);
  const lastEnd = villaPricing.prices
    .map((p) => p.period.end)
    .reduce((a, b) => (compareDates(a, b) >= 0 ? a : b));
  const end = compareDates(lastEnd, cap) < 0 ? lastEnd : cap;
  if (compareDates(end, start) <= 0) return [];
  return nightlyPriceRanges({ start, end }, villaPricing, "TRY", rates).map((r) => ({
    firstNight: r.start,
    lastNight: addDays(r.end, -1),
    nightlyMinor: r.nightly,
    ...(r.base === undefined ? {} : { baseNightlyMinor: r.base }),
  }));
}

export interface UpcomingDiscount {
  firstNight: string;
  lastNight: string;
  /** Yüzde (tam sayı). Özel fiyat gecelere göre farklı oranlara denk geliyorsa null ("Özel fiyat"). */
  percent: number | null;
  /** Dönemin en düşük indirimli geceliği ve o gecenin indirimsiz fiyatı (TRY kuruş). */
  nightlyMinor: number;
  baseNightlyMinor: number;
}

/**
 * Kartta gösterilen EN YAKIN indirim (villa → indirim): bugün veya sonrasında, fiyatı gerçekten düşüren ve en az bir
 * gecesi hâlâ boş olan ilk dönem. Bitmiş, fiyatı girilmemiş, kuru tanımsız ya da tamamen dolu dönem gösterilmez.
 */
export async function upcomingDiscounts(
  services: AdminServices,
  ids?: readonly string[],
): Promise<Map<string, UpcomingDiscount>> {
  const out = new Map<string, UpcomingDiscount>();
  if (ids?.length === 0) return out;
  const start = today(services.now());
  const cap = addDays(start, 730);
  const withDiscount = await services.db
    .selectDistinct({ id: villaDiscounts.villaId })
    .from(villaDiscounts)
    .where(
      and(
        ids ? inArray(villaDiscounts.villaId, [...ids]) : undefined,
        sql`upper(${villaDiscounts.period}) > ${start}::date`,
      ),
    );
  const villaIds = withDiscount.map((r) => r.id);
  if (villaIds.length === 0) return out;
  const [rows, rates, blockRows] = await Promise.all([
    services.db.select(pricingColumns).from(villas).where(inArray(villas.id, villaIds)),
    loadRates(services.db),
    services.db
      .select({
        id: villaBlocks.id,
        villaId: villaBlocks.villaId,
        kind: villaBlocks.kind,
        period: villaBlocks.period,
      })
      .from(villaBlocks)
      .where(
        and(
          inArray(villaBlocks.villaId, villaIds),
          sql`upper(${villaBlocks.period}) > ${start}::date`,
        ),
      ),
  ]);
  const blocks = new Map<string, Block[]>();
  for (const b of blockRows) {
    const list = blocks.get(b.villaId) ?? [];
    list.push({ id: b.id, kind: b.kind, period: parseRange(b.period) });
    blocks.set(b.villaId, list);
  }
  const pricing = await villaPricingBatch(services.db, rows);
  for (const id of villaIds) {
    const p = pricing.get(id);
    if (!p) continue;
    const taken = blocks.get(id) ?? [];
    const rules = [...p.discounts].sort((a, b) => compareDates(a.period.start, b.period.start));
    for (const rule of rules) {
      const from = compareDates(rule.period.start, start) > 0 ? rule.period.start : start;
      const to = compareDates(rule.period.end, cap) < 0 ? rule.period.end : cap;
      if (compareDates(to, from) <= 0) continue;
      const ranges = nightlyPriceRanges({ start: from, end: to }, p, "TRY", rates).filter(
        (r) => r.base !== undefined,
      );
      const first = ranges[0];
      const last = ranges.at(-1);
      if (!first || !last) continue;
      if (
        !ranges.some((r) =>
          [...eachNight(r)].some((n) => !taken.some((b) => containsNight(b.period, n))),
        )
      )
        continue;
      const percents = new Set(ranges.map(percentOff));
      const [percent] = percents;
      const cheapest = ranges.reduce((a, b) => (b.nightly < a.nightly ? b : a));
      out.set(id, {
        firstNight: first.start,
        lastNight: addDays(last.end, -1),
        percent: percents.size === 1 && percent ? percent : null,
        nightlyMinor: cheapest.nightly,
        baseNightlyMinor: cheapest.base ?? cheapest.nightly,
      });
      break;
    }
  }
  return out;
}

const percentOff = (r: NightlyPriceRange) =>
  r.base ? Math.round(((r.base - r.nightly) / r.base) * 100) : 0;

/**
 * Fiyat tablosundaki para birimi seçimi için güncel kurlar (1 birim = kaç TL; fiyatlamada kullanılan etkin kur).
 * Yalnız tanımlı kurlar döner; tanımsız para birimi gösterilmez (tahmini kur kullanılmaz).
 */
export async function publicRates(
  services: AdminServices,
): Promise<Partial<Record<"GBP" | "EUR" | "USD", number>>> {
  const rows = await services.db
    .select({ currency: exchangeRates.currency, rate: exchangeRates.rate })
    .from(exchangeRates);
  const out: Partial<Record<"GBP" | "EUR" | "USD", number>> = {};
  for (const r of rows) {
    const rate = Number(r.rate);
    if (r.currency !== "TRY" && Number.isFinite(rate) && rate > 0) out[r.currency] = rate;
  }
  return out;
}

/**
 * Villa sayfasındaki ek ücretler (TL'ye çevrilmiş, kuruş): temizlik (ve kaç geceden itibaren alınmadığı),
 * hasar depozitosu (iade edilir) ve havuz ısıtma (gecelik, sunulduğu aylar). Kuru tanımsız ücret gösterilmez.
 */
export async function villaFees(services: AdminServices, villaId: string) {
  const [row] = await services.db
    .select({
      cleaningFeeMinor: villas.cleaningFeeMinor,
      cleaningCurrency: villas.cleaningCurrency,
      cleaningWaivedFromNights: villas.cleaningWaivedFromNights,
      depositMinor: villas.depositMinor,
      depositCurrency: villas.depositCurrency,
      poolHeatingFeeMinor: villas.poolHeatingFeeMinor,
      poolHeatingCurrency: villas.poolHeatingCurrency,
      poolHeatingMonths: villas.poolHeatingMonths,
    })
    .from(villas)
    .where(eq(villas.id, villaId));
  if (!row) return null;
  const rates = await loadRates(services.db);
  const tl = (minor: number | null, currency: Parameters<typeof money>[1]) => {
    if (!minor) return null;
    try {
      return convert(money(minor, currency), "TRY", rates).amount;
    } catch {
      return null;
    }
  };
  const cleaningMinor = tl(row.cleaningFeeMinor, row.cleaningCurrency);
  const poolHeatingNightlyMinor = tl(row.poolHeatingFeeMinor, row.poolHeatingCurrency);
  return {
    cleaningMinor,
    cleaningFreeFromNights: cleaningMinor ? row.cleaningWaivedFromNights || null : null,
    depositMinor: tl(row.depositMinor, row.depositCurrency),
    poolHeatingNightlyMinor,
    // Ücret yoksa aylar anlamsız; null = 12 ay.
    poolHeatingMonths:
      poolHeatingNightlyMinor && row.poolHeatingMonths?.length ? row.poolHeatingMonths : null,
  };
}
