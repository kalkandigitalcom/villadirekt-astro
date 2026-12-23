import { isAvailable, type Block } from "../availability/index.ts";
import type { CalendarDate } from "../calendar/index.ts";
import { nightCount, type DateRange } from "../calendar/index.ts";
import { DomainError } from "../errors.ts";
import { convert, money, type ExchangeRates, type Money } from "../money/index.ts";
import { quoteStay, startingPrice, type VillaPricing } from "../pricing/index.ts";
import { evaluateStayRules } from "../stay-rules/index.ts";

/**
 * PUBLIC VİLLA ARAMASI (Faz 8.2) — bir villanın arama ölçütlerine uyup uymadığı ve listede gösterilecek fiyatı.
 *
 * Konum/tip/özellik/havuz gibi yapısal filtreler veritabanında uygulanır; burası tarihe ve fiyata bağlı,
 * rezervasyon kurallarıyla AYNI olması gereken kararları verir (arama "müsait" deyip talep reddedilmesin):
 * - Tarih verilmişse: takvim boş olmalı, minimum konaklama ve boş gün (orphan-gap) kuralı sağlanmalı ve
 *   tüm geceler fiyatlı olmalı (fiyat motoru fail-closed). Gösterilen tutar talep formundakiyle aynı motordan gelir.
 * - Tarih yoksa: "…'den başlayan" gecelik fiyat (bugünden sonra geçerli en düşük fiyat).
 * - Fiyat filtresi gecelik TRY tutarı üzerinden: tarih varsa konaklama bedelinin gece ortalaması
 *   (indirim dahil, temizlik hariç), yoksa başlangıç fiyatı. Fiyatı bilinmeyen villa fiyat filtresine uymaz.
 * - Kur tanımsızsa tahmini kur kullanılmaz: o villa fiyatsız sayılır.
 */
/**
 * Sıralama: "recommended" = yönetici sırası (akıllı sıralama). Fiyat: tarihli aramada kartta gösterilen
 * konaklama TOPLAMI (temizlik dahil), tarihsizde başlangıç gecelik fiyatı. Kapasite: kişi sayısı.
 */
export const SEARCH_SORTS = [
  "recommended",
  "price_asc",
  "price_desc",
  "capacity_asc",
  "capacity_desc",
] as const;
export type SearchSort = (typeof SEARCH_SORTS)[number];

export interface SearchCriteria {
  readonly stay: DateRange | null;
  readonly guests: number | null;
  readonly bedrooms: number | null;
  /** Gecelik TRY, kuruş. */
  readonly priceMin: number | null;
  readonly priceMax: number | null;
}

export interface SearchCandidate {
  readonly id: string;
  readonly sortOrder: number;
  readonly maxGuests: number | null;
  readonly bedrooms: number | null;
  readonly minimumStayNights: number | null;
  readonly pricing: VillaPricing;
  /** Takvimi kapatan bloklar (yalnız tarih aramasında gerekir). */
  readonly blocks: readonly Block[];
}

export interface SearchContext {
  readonly today: CalendarDate;
  readonly rates: ExchangeRates;
  readonly orphanRuleEnabled: boolean;
}

export type SearchMismatch =
  "GUESTS" | "BEDROOMS" | "UNAVAILABLE" | "STAY_RULES" | "UNPRICED" | "PRICE_RANGE";

export interface StayPrice {
  readonly nights: number;
  /** Konaklama (indirim sonrası, TRY). */
  readonly accommodation: Money;
  /** Temizlik (gece eşiğini geçen konaklamada 0). */
  readonly cleaning: Money;
  /** Konaklama + temizlik (havuz ısıtma isteğe bağlı olduğu için hariç). */
  readonly total: Money;
  /** İndirimsiz konaklama + temizlik (karşılaştırma için; indirim yoksa `total` ile aynı). */
  readonly totalBeforeDiscount: Money;
  readonly nightlyAverage: Money;
}

export type SearchEvaluation =
  | {
      readonly match: true;
      readonly fromNightly: Money | null;
      readonly stayPrice: StayPrice | null;
      /** Sıralama ve fiyat filtresi için gecelik TRY (kuruş); bilinmiyorsa null. */
      readonly nightlyTry: number | null;
    }
  | { readonly match: false; readonly reason: SearchMismatch };

function safeConvert(m: Money, rates: ExchangeRates): Money | null {
  try {
    return convert(m, "TRY", rates);
  } catch (error) {
    if (error instanceof DomainError && error.code === "MISSING_EXCHANGE_RATE") return null;
    throw error;
  }
}

function fromNightlyTry(pricing: VillaPricing, ctx: SearchContext): Money | null {
  // Kuru olmayan para birimindeki kurallar dışarıda kalır (tahmini kur yok).
  const usable = pricing.prices.filter((p) => safeConvert(p.nightly, ctx.rates) !== null);
  const best = startingPrice(usable, ctx.rates, ctx.today);
  return best ? safeConvert(best, ctx.rates) : null;
}

function stayPriceTry(
  candidate: SearchCandidate,
  stay: DateRange,
  ctx: SearchContext,
): StayPrice | null {
  let quote;
  try {
    quote = quoteStay({
      stay,
      pricing: candidate.pricing,
      currency: "TRY",
      rates: ctx.rates,
      poolHeatingRequested: false,
    });
  } catch (error) {
    if (error instanceof DomainError && error.code === "MISSING_EXCHANGE_RATE") return null;
    throw error;
  }
  if (!quote.available) return null;
  const nights = nightCount(stay);
  const total = money(quote.accommodation.amount + quote.cleaning.amount, "TRY");
  return {
    nights,
    accommodation: quote.accommodation,
    cleaning: quote.cleaning,
    total,
    totalBeforeDiscount: money(
      quote.accommodationBeforeDiscount.amount + quote.cleaning.amount,
      "TRY",
    ),
    nightlyAverage: money(Math.round(quote.accommodation.amount / nights), "TRY"),
  };
}

export function evaluateSearchCandidate(
  candidate: SearchCandidate,
  criteria: SearchCriteria,
  ctx: SearchContext,
): SearchEvaluation {
  if (criteria.guests !== null && (candidate.maxGuests ?? 0) < criteria.guests)
    return { match: false, reason: "GUESTS" };
  if (criteria.bedrooms !== null && (candidate.bedrooms ?? 0) < criteria.bedrooms)
    return { match: false, reason: "BEDROOMS" };

  const fromNightly = fromNightlyTry(candidate.pricing, ctx);
  let stayPrice: StayPrice | null = null;
  if (criteria.stay) {
    if (!isAvailable(criteria.stay, candidate.blocks))
      return { match: false, reason: "UNAVAILABLE" };
    const rules = evaluateStayRules({
      stay: criteria.stay,
      blocks: candidate.blocks,
      minNights: candidate.minimumStayNights,
      today: ctx.today,
      orphanRuleEnabled: ctx.orphanRuleEnabled,
    });
    if (!rules.ok) return { match: false, reason: "STAY_RULES" };
    stayPrice = stayPriceTry(candidate, criteria.stay, ctx);
    // Fiyatı olmayan tarih satılamaz: talep formu da reddeder; aramada gösterilmez.
    if (!stayPrice) return { match: false, reason: "UNPRICED" };
  }

  const nightlyTry = stayPrice ? stayPrice.nightlyAverage.amount : (fromNightly?.amount ?? null);
  if (criteria.priceMin !== null || criteria.priceMax !== null) {
    if (nightlyTry === null) return { match: false, reason: "PRICE_RANGE" };
    if (criteria.priceMin !== null && nightlyTry < criteria.priceMin)
      return { match: false, reason: "PRICE_RANGE" };
    if (criteria.priceMax !== null && nightlyTry > criteria.priceMax)
      return { match: false, reason: "PRICE_RANGE" };
  }
  return { match: true, fromNightly, stayPrice, nightlyTry };
}

/**
 * Sıralama: fiyatı/kapasitesi bilinmeyenler sona; eşitlikte yönetici sırası, sonra kimlik (kararlı).
 * Fiyat anahtarı: `stayTotalTry` (tarihli aramada kartta gösterilen toplam) varsa o, yoksa `nightlyTry`.
 */
export function compareSearchResults(sort: SearchSort, a: SortRow, b: SortRow): number {
  const tie = a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const byKey = (ka: number | null, kb: number | null, asc: boolean) => {
    if (ka === null && kb === null) return tie;
    if (ka === null) return 1;
    if (kb === null) return -1;
    return (asc ? ka - kb : kb - ka) || tie;
  };
  if (sort === "price_asc" || sort === "price_desc") {
    const key = (r: SortRow) => r.stayTotalTry ?? r.nightlyTry;
    return byKey(key(a), key(b), sort === "price_asc");
  }
  if (sort === "capacity_asc") return byKey(a.maxGuests, b.maxGuests, true);
  if (sort === "capacity_desc") return byKey(a.maxGuests, b.maxGuests, false);
  return tie;
}

interface SortRow {
  readonly sortOrder: number;
  readonly id: string;
  readonly maxGuests: number | null;
  readonly nightlyTry: number | null;
  readonly stayTotalTry?: number | null;
}
