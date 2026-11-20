import { addDays, compareDates, type CalendarDate } from "../calendar/calendar-date.ts";
import { eachNight, overlaps, type DateRange } from "../calendar/date-range.ts";
import { isNightPriced, type PriceRule } from "./rules.ts";

/**
 * DÖNEM ÜZERİNE YAZMA (fiyat ve indirim dönemleri).
 *
 * Admin "1–15 Temmuz gecelik 10.000 TL" dediğinde bu aralıkla çakışan mevcut dönemler
 * kırpılır veya bölünür, sonra yeni dönem eklenir. Sonuç her zaman çakışmasızdır;
 * aralık dışındaki gecelerin değeri DEĞİŞMEZ. Planı veritabanı tek transaction'da uygular
 * (veritabanının EXCLUDE kısıtı ayrıca çakışmayı engeller).
 *
 * `value = null` aralığı temizler (o geceler fiyatsız/indirimsiz kalır).
 */
export interface PeriodRecord<T> {
  readonly id: string;
  readonly period: DateRange;
  readonly value: T;
}

export interface PeriodPlan<T> {
  /** Tamamen kapsanan dönemler. */
  readonly remove: readonly string[];
  /** Kırpılan dönemler (yeni aralıkları). */
  readonly update: readonly { readonly id: string; readonly period: DateRange }[];
  /** Ortadan bölünen dönemin sağ parçası ve yeni dönem. */
  readonly insert: readonly { readonly period: DateRange; readonly value: T }[];
}

export function overwritePeriod<T>(
  existing: readonly PeriodRecord<T>[],
  range: DateRange,
  value: T | null,
): PeriodPlan<T> {
  const remove: string[] = [];
  const update: { id: string; period: DateRange }[] = [];
  const insert: { period: DateRange; value: T }[] = [];

  for (const record of existing) {
    if (!overlaps(record.period, range)) continue;
    const keepLeft = record.period.start < range.start;
    const keepRight = record.period.end > range.end;
    if (!keepLeft && !keepRight) remove.push(record.id);
    else if (keepLeft && keepRight) {
      update.push({ id: record.id, period: { start: record.period.start, end: range.start } });
      insert.push({ period: { start: range.end, end: record.period.end }, value: record.value });
    } else if (keepLeft) {
      update.push({ id: record.id, period: { start: record.period.start, end: range.start } });
    } else {
      update.push({ id: record.id, period: { start: range.end, end: record.period.end } });
    }
  }
  if (value !== null) insert.push({ period: range, value });
  return { remove, update, insert };
}

/**
 * EKSİK GECE KONTROLÜ: aralıktaki fiyatsız geceleri ardışık aralıklar halinde verir
 * (fiyat dönemi olmayan veya 0 tutarlı geceler). Admin takviminde "fiyat girilmemiş"
 * uyarısı ve yayın kontrolü bu sonucu kullanır.
 */
export function unpricedRanges(range: DateRange, prices: readonly PriceRule[]): DateRange[] {
  const result: { start: CalendarDate; end: CalendarDate }[] = [];
  let open: { start: CalendarDate; end: CalendarDate } | null = null;
  for (const night of eachNight(range)) {
    if (isNightPriced(night, prices)) {
      open = null;
      continue;
    }
    const next = addDays(night, 1);
    if (open && compareDates(open.end, night) === 0) open.end = next;
    else {
      open = { start: night, end: next };
      result.push(open);
    }
  }
  return result;
}
