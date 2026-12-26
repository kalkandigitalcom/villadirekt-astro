import type { CalendarDate } from "../calendar/calendar-date.ts";
import { addDays, monthOf } from "../calendar/calendar-date.ts";
import { eachNight, nightCount, type DateRange } from "../calendar/date-range.ts";
import { convert, convertAndSum, type ExchangeRates } from "../money/exchange.ts";
import { multiply, subtract, zero, add, type Currency, type Money } from "../money/money.ts";
import {
  applyDiscount,
  discountRuleFor,
  priceRuleFor,
  unpricedNights,
  type DiscountRule,
  type PriceRule,
} from "./rules.ts";

export interface CleaningFee {
  readonly fee: Money;
  /**
   * Bu gece sayısına ULAŞAN konaklamada temizlik alınmaz (gece < limit → alınır).
   * null veya 0 → her konaklamada alınır.
   */
  readonly waivedFromNights: number | null;
}

export interface PoolHeating {
  readonly nightly: Money;
  /** Isıtmanın sunulduğu aylar (1–12). null = 12 ay; [] = hiçbir ay. */
  readonly activeMonths: readonly number[] | null;
}

export interface VillaPricing {
  readonly prices: readonly PriceRule[];
  readonly discounts: readonly DiscountRule[];
  readonly cleaning: CleaningFee | null;
  readonly poolHeating: PoolHeating | null;
}

export interface QuoteInput {
  readonly stay: DateRange;
  readonly pricing: VillaPricing;
  /** Sonucun ifade edileceği para birimi (gösterim veya rezervasyon snapshot'ı için TRY). */
  readonly currency: Currency;
  readonly rates: ExchangeRates;
  readonly poolHeatingRequested: boolean;
}

export interface NightlyPrice {
  readonly night: CalendarDate;
  /** İndirim öncesi, fiyatın kendi para biriminde. */
  readonly base: Money;
  /** İndirim sonrası, fiyatın kendi para biriminde. */
  readonly final: Money;
  readonly discount: DiscountRule | null;
}

export interface AppliedDiscount {
  /** Konaklamadaki İLK indirimli gecenin kuralı (rezervasyon snapshot'ı için). */
  readonly rule: DiscountRule;
  /** İndirimsiz − indirimli konaklama (hedef para biriminde). Özel fiyat yüksekse negatif olabilir. */
  readonly amount: Money;
}

export interface PoolHeatingQuote {
  readonly requested: boolean;
  /** Villa bu konaklama için ısıtma sunabiliyor mu (ücret tanımlı + tüm geceler aktif ayda). */
  readonly offered: boolean;
  readonly total: Money;
  /** Villanın kendi para biriminde tutar (yalnız uygulandıysa). */
  readonly original: Money | null;
}

export interface QuoteAvailable {
  readonly available: true;
  readonly nights: number;
  readonly currency: Currency;
  readonly nightly: readonly NightlyPrice[];
  /** İndirim sonrası konaklama bedeli, kendi para birimlerinde (genelde tek eleman). */
  readonly accommodationOriginal: readonly Money[];
  readonly accommodationBeforeDiscount: Money;
  readonly accommodation: Money;
  readonly cleaning: Money;
  readonly cleaningOriginal: Money | null;
  readonly poolHeating: PoolHeatingQuote;
  readonly discount: AppliedDiscount | null;
  /** konaklama + temizlik + havuz ısıtma */
  readonly total: Money;
}

export interface QuoteUnavailable {
  readonly available: false;
  readonly reason: "UNPRICED_NIGHTS";
  readonly nights: number;
  readonly unpricedNights: readonly CalendarDate[];
}

export type StayQuote = QuoteAvailable | QuoteUnavailable;

/**
 * Konaklama fiyat teklifi — tek fiyat motoru.
 *
 * FAIL-CLOSED: fiyatı olmayan tek bir gece bile varsa teklif "yok" döner ve
 * HİÇBİR tutar üretilmez (eski sistem bu geceleri 0 sayıp düşük toplam üretiyordu).
 *
 * Sıra: gecelik fiyat → indirim (yalnız konaklamaya) → para birimi grubu
 * başına tek dönüşüm → temizlik ve havuz ısıtma ayrı hesaplanır (indirimden etkilenmez).
 */
export function quoteStay(input: QuoteInput): StayQuote {
  const { stay, pricing, currency, rates } = input;
  const nights = nightCount(stay);

  const missing = unpricedNights(stay, pricing.prices);
  if (missing.length > 0) {
    return { available: false, reason: "UNPRICED_NIGHTS", nights, unpricedNights: missing };
  }

  const nightly: NightlyPrice[] = [];
  for (const night of eachNight(stay)) {
    const rule = priceRuleFor(night, pricing.prices);
    // unpricedNights boş olduğu için her gecenin pozitif fiyatlı kuralı vardır.
    if (!rule) throw new Error("unreachable: fiyat kuralı bulunamadı");
    const discount = discountRuleFor(night, pricing.discounts);
    nightly.push({
      night,
      base: rule.nightly,
      final: applyDiscount(rule.nightly, discount, rates),
      discount,
    });
  }

  const accommodationOriginal = groupByCurrency(nightly.map((n) => n.final));
  const accommodation = convertAndSum(accommodationOriginal, currency, rates);
  const accommodationBeforeDiscount = convertAndSum(
    nightly.map((n) => n.base),
    currency,
    rates,
  );

  const firstDiscounted = nightly.find((n) => n.discount !== null)?.discount ?? null;
  const discount: AppliedDiscount | null = firstDiscounted
    ? { rule: firstDiscounted, amount: subtract(accommodationBeforeDiscount, accommodation) }
    : null;

  const cleaningOriginal = cleaningFeeFor(nights, pricing.cleaning);
  const cleaning = cleaningOriginal ? convert(cleaningOriginal, currency, rates) : zero(currency);

  const poolHeating = poolHeatingFor(
    stay,
    nights,
    pricing.poolHeating,
    input.poolHeatingRequested,
    currency,
    rates,
  );

  return {
    available: true,
    nights,
    currency,
    nightly,
    accommodationOriginal,
    accommodationBeforeDiscount,
    accommodation,
    cleaning,
    cleaningOriginal,
    poolHeating,
    discount,
    total: add(add(accommodation, cleaning), poolHeating.total),
  };
}

/** Temizlik ücreti, villanın kendi para biriminde; alınmıyorsa null. */
export function cleaningFeeFor(nights: number, cleaning: CleaningFee | null): Money | null {
  if (!cleaning || cleaning.fee.amount <= 0 || nights <= 0) return null;
  const limit = cleaning.waivedFromNights;
  if (limit && limit > 0 && nights >= limit) return null;
  return cleaning.fee;
}

/**
 * Havuz ısıtma bu konaklamada sunulabilir mi? Konaklamanın TÜM geceleri aktif
 * aylarda olmalı; tek gece dışarıdaysa ısıtma hiç sunulmaz (kısmi hesap yok).
 */
export function isPoolHeatingOffered(stay: DateRange, heating: PoolHeating | null): boolean {
  if (!heating || heating.nightly.amount <= 0) return false;
  if (heating.activeMonths === null) return true;
  const active = new Set(heating.activeMonths);
  for (const night of eachNight(stay)) {
    if (!active.has(monthOf(night))) return false;
  }
  return true;
}

function poolHeatingFor(
  stay: DateRange,
  nights: number,
  heating: PoolHeating | null,
  requested: boolean,
  currency: Currency,
  rates: ExchangeRates,
): PoolHeatingQuote {
  const offered = isPoolHeatingOffered(stay, heating);
  if (!requested || !offered || !heating) {
    return { requested, offered, total: zero(currency), original: null };
  }
  const original = multiply(heating.nightly, nights);
  return { requested, offered, total: convert(original, currency, rates), original };
}

function groupByCurrency(items: readonly Money[]): Money[] {
  const groups = new Map<Currency, Money>();
  for (const item of items) {
    const prev = groups.get(item.currency);
    groups.set(item.currency, prev ? add(prev, item) : item);
  }
  return [...groups.values()];
}

export interface NightlyPriceRange {
  start: CalendarDate;
  end: CalendarDate;
  nightly: number;
  base?: number;
}

/**
 * Takvim gösterimi için gecelik fiyatlar (indirim uygulanmış, hedef para biriminde), aynı fiyatlı ardışık
 * geceler tek aralıkta. Fiyatı olmayan ya da kuru tanımsız para birimindeki geceler atlanır (takvimde fiyatsız
 * görünür). Bilgi amaçlıdır: kesin tutar her zaman teklif ucunda hesaplanır.
 * `base`: indirimsiz gecelik; yalnız indirim fiyatı DÜŞÜRÜYORSA bulunur (daha yüksek özel fiyat indirim değildir).
 */
export function nightlyPriceRanges(
  window: DateRange,
  pricing: Pick<VillaPricing, "prices" | "discounts">,
  currency: Currency,
  rates: ExchangeRates,
): NightlyPriceRange[] {
  const out: NightlyPriceRange[] = [];
  for (const night of eachNight(window)) {
    const rule = priceRuleFor(night, pricing.prices);
    if (!rule || rule.nightly.amount <= 0) continue;
    let amount: number;
    let base: number | undefined;
    try {
      const final = applyDiscount(rule.nightly, discountRuleFor(night, pricing.discounts), rates);
      amount = convert(final, currency, rates).amount;
      const before = convert(rule.nightly, currency, rates).amount;
      if (before > amount) base = before;
    } catch {
      continue;
    }
    const last = out.at(-1);
    if (last && last.end === night && last.nightly === amount && last.base === base)
      last.end = addDays(night, 1);
    else
      out.push({
        start: night,
        end: addDays(night, 1),
        nightly: amount,
        ...(base === undefined ? {} : { base }),
      });
  }
  return out;
}
