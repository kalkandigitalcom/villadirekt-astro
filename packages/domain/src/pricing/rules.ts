import { addDays, type CalendarDate } from "../calendar/calendar-date.ts";
import { containsNight, eachNight, findOverlap, type DateRange } from "../calendar/date-range.ts";
import { convert, type ExchangeRates } from "../money/exchange.ts";
import { clampToZero, percentOf, type BasisPoints, type Money } from "../money/money.ts";

/**
 * Fiyat kuralı: dönemdeki HER GECENİN fiyatı. Tutar 0 ise o geceler fiyatsızdır
 * (eski sistemle aynı: 0 / boş = "fiyat sorunuz").
 */
export interface PriceRule {
  readonly period: DateRange;
  readonly nightly: Money;
}

/**
 * İndirim kuralı, fiyatın ÜZERİNE ayrı bir katman olarak uygulanır.
 * - percent: o gecenin fiyatından yüzde indirim
 * - fixed:   o gecenin NİHAİ ÖZEL FİYATI (normal fiyattan düşülmez; normalden yüksek de olabilir)
 */
export type DiscountRule =
  | { readonly period: DateRange; readonly kind: "percent"; readonly basisPoints: BasisPoints }
  | { readonly period: DateRange; readonly kind: "fixed"; readonly nightly: Money };

/** Geceyi kapsayan fiyat kuralı. Aynı villada kurallar çakışamaz (bkz. validatePeriods). */
export function priceRuleFor(night: CalendarDate, prices: readonly PriceRule[]): PriceRule | null {
  return prices.find((p) => containsNight(p.period, night)) ?? null;
}

export function discountRuleFor(
  night: CalendarDate,
  discounts: readonly DiscountRule[],
): DiscountRule | null {
  return discounts.find((x) => containsNight(x.period, night)) ?? null;
}

/** Gecenin fiyatı var mı? (İndirim ÖNCESİ fiyata bakılır; %100 indirimli gece fiyatlıdır.) */
export function isNightPriced(night: CalendarDate, prices: readonly PriceRule[]): boolean {
  const rule = priceRuleFor(night, prices);
  return rule !== null && rule.nightly.amount > 0;
}

export interface CoverageOptions {
  /** Kontrol dışı tutulacak geceler (ör. admin kendi rezervasyonunu düzenlerken). */
  readonly isExempt?: (night: CalendarDate) => boolean;
}

/** Konaklama gecelerinden fiyatı olmayanlar ([giriş, çıkış)). */
export function unpricedNights(
  stay: DateRange,
  prices: readonly PriceRule[],
  options: CoverageOptions = {},
): CalendarDate[] {
  const result: CalendarDate[] = [];
  for (const night of eachNight(stay)) {
    if (options.isExempt?.(night)) continue;
    if (!isNightPriced(night, prices)) result.push(night);
  }
  return result;
}

/**
 * Rezervasyon UYGUNLUĞU kuralı (takvim seçimi ve sunucu doğrulaması ortak):
 * konaklamanın tüm geceleri VE çıkış gününün kendi gecesi fiyatlı olmalıdır.
 * Fiyatsız bir güne giriş de çıkış da yapılamaz. (Fiyat HESABI çıkış gününü
 * ücretlendirmez; bu yalnız seçilebilirlik kuralıdır.)
 */
export function isStayPriceSelectable(
  stay: DateRange,
  prices: readonly PriceRule[],
  options: CoverageOptions = {},
): boolean {
  if (unpricedNights(stay, prices, options).length > 0) return false;
  if (options.isExempt?.(stay.end)) return true;
  return isNightPriced(stay.end, prices);
}

/** Takvimde gün fiyat nedeniyle kapalı mı? */
export function isDayClosedForPrice(day: CalendarDate, prices: readonly PriceRule[]): boolean {
  return !isNightPriced(day, prices);
}

/**
 * Gecenin indirim sonrası fiyatı. Sonuç her zaman fiyatın kendi para birimindedir
 * ve asla negatif değildir. `fixed` farklı para birimindeyse gecenin para birimine çevrilir.
 */
export function applyDiscount(
  base: Money,
  discount: DiscountRule | null,
  rates: ExchangeRates,
): Money {
  if (!discount || base.amount <= 0) return base;
  if (discount.kind === "percent") {
    return percentOf(base, 10_000 - discount.basisPoints);
  }
  return clampToZero(convert(discount.nightly, base.currency, rates));
}

/** Çakışan dönem var mı? Admin kaydetmeden önce kontrol eder; veritabanı da EXCLUDE ile zorlar. */
export function validatePeriods<T extends { readonly period: DateRange }>(
  rules: readonly T[],
): { ok: true } | { ok: false; conflict: [T, T] } {
  const conflict = findOverlap(rules);
  return conflict ? { ok: false, conflict } : { ok: true };
}

/**
 * "…'den başlayan" fiyat: pozitif en düşük gecelik fiyat, KENDİ para biriminde.
 * Farklı para birimleri karşılaştırılırken TRY karşılıkları kullanılır.
 * `onOrAfter` verilirse yalnız o günden sonra da geçerli olan kurallar dikkate alınır.
 */
export function startingPrice(
  prices: readonly PriceRule[],
  rates: ExchangeRates,
  onOrAfter?: CalendarDate,
): Money | null {
  let best: { price: Money; inTry: number } | null = null;
  for (const rule of prices) {
    if (rule.nightly.amount <= 0) continue;
    if (onOrAfter && addDays(rule.period.end, -1) < onOrAfter) continue;
    const inTry = convert(rule.nightly, "TRY", rates).amount;
    if (!best || inTry < best.inTry) best = { price: rule.nightly, inTry };
  }
  return best?.price ?? null;
}
