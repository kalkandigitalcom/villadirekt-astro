import { DomainError } from "../errors.ts";
import { addDays, compareDates, daysBetween, type CalendarDate } from "./calendar-date.ts";

/**
 * Yarı açık tarih aralığı: [start, end).
 *
 * Sistemdeki TÜM aralıklar bu biçimdedir: konaklama, doluluk, fiyat ve
 * indirim dönemleri. Konaklamada `end` çıkış günüdür ve gece sayılmaz;
 * aynı gün yeni bir giriş yapılabilir (1–5 ve 5–10 çakışmaz).
 *
 * Eski sistemde fiyat/indirim aralıkları kapalı [başlangıç, bitiş] idi.
 * Kullanıcı arayüzü "son gün dahil" göstermeye devam eder; dönüşüm
 * `fromInclusive` / `toInclusive` ile tek noktada yapılır.
 */
export interface DateRange {
  readonly start: CalendarDate;
  readonly end: CalendarDate;
}

/** Boş olmayan bir aralık kurar (en az bir gece). */
export function dateRange(start: CalendarDate, end: CalendarDate): DateRange {
  if (compareDates(start, end) >= 0) {
    throw new DomainError("INVALID_RANGE", `Aralık en az bir gün olmalı: ${start} → ${end}`);
  }
  return { start, end };
}

/** Kapalı [ilk, son] gösterimden yarı açık aralığa (son gün dahil girişler için). */
export function fromInclusive(first: CalendarDate, last: CalendarDate): DateRange {
  return dateRange(first, addDays(last, 1));
}

/** Yarı açık aralığın arayüzde gösterilecek son günü. */
export function lastDayOf(range: DateRange): CalendarDate {
  return addDays(range.end, -1);
}

export function nightCount(range: DateRange): number {
  return daysBetween(range.start, range.end);
}

/** Aralıktaki her gece (giriş dahil, çıkış hariç). */
export function* eachNight(range: DateRange): Generator<CalendarDate> {
  for (let d = range.start; d < range.end; d = addDays(d, 1)) yield d;
}

/** Gece aralığın içinde mi? */
export function containsNight(range: DateRange, night: CalendarDate): boolean {
  return range.start <= night && night < range.end;
}

/** Yarı açık çakışma: a.start < b.end && a.end > b.start. Uç uca aralıklar çakışmaz. */
export function overlaps(a: DateRange, b: DateRange): boolean {
  return a.start < b.end && a.end > b.start;
}

/** Aralıklar listesinde birbiriyle çakışan ilk çifti döndürür; yoksa null. */
export function findOverlap<T extends { readonly period: DateRange }>(
  items: readonly T[],
): [T, T] | null {
  const sorted = [...items].sort((x, y) => compareDates(x.period.start, y.period.start));
  let widest: T | undefined;
  for (const item of sorted) {
    if (widest && item.period.start < widest.period.end) return [widest, item];
    if (!widest || item.period.end > widest.period.end) widest = item;
  }
  return null;
}
