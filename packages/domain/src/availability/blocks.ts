import { compareDates, type CalendarDate } from "../calendar/calendar-date.ts";
import { dateRange, eachNight, overlaps, type DateRange } from "../calendar/date-range.ts";

/**
 * Doluluk bloğu: villanın satılamayan bir dönemi.
 *   reservation → takvimi kapatan durumdaki rezervasyon (pending | confirmed)
 *   owner       → admin'in kapattığı dönem (sahibin kullanımı vb.; eski "manuel rezervasyon")
 *   external    → aktif harici takvim olayı (iCal, Kiraligim)
 *
 * Hangi kaydın blok ÜRETTİĞİ (durum, aktiflik, geçmiş olay) bu modüldeki
 * kurallarla belirlenir; bloklar üretildikten sonra hepsi aynı muameleyi görür.
 */
export type BlockKind = "reservation" | "owner" | "external";

export interface Block {
  readonly id: string;
  readonly kind: BlockKind;
  readonly period: DateRange;
}

/**
 * Geçmişte bitmiş harici olay alınmaz/tutulmaz: bitiş (çıkış) < bugün.
 * Bugün çıkışı olan olay korunur. `today` iş saat diliminde (Europe/Istanbul) verilir.
 */
export function isPastExternalEvent(period: DateRange, today: CalendarDate): boolean {
  return period.end < today;
}

export interface ConflictOptions {
  /** Kontrol dışı bloklar (ör. düzenlenen rezervasyonun kendi bloğu). */
  readonly ignoreIds?: readonly string[];
}

/** Konaklamayla çakışan bloklar (yarı açık: uç uca olanlar çakışmaz). */
export function findConflicts(
  stay: DateRange,
  blocks: readonly Block[],
  options: ConflictOptions = {},
): Block[] {
  const ignore = new Set(options.ignoreIds ?? []);
  return blocks.filter((b) => !ignore.has(b.id) && overlaps(stay, b.period));
}

export function isAvailable(
  stay: DateRange,
  blocks: readonly Block[],
  options: ConflictOptions = {},
): boolean {
  return findConflicts(stay, blocks, options).length === 0;
}

/**
 * Blokları birleştirir: çakışan VEYA uç uca bloklar tek "ada" olur.
 * Sonuç başlangıca göre sıralıdır. Takvim gösterimi ve boşluk hesapları bunu kullanır.
 */
export function mergeBlocks(blocks: readonly Block[]): DateRange[] {
  const sorted = [...blocks].sort(
    (a, b) =>
      compareDates(a.period.start, b.period.start) || compareDates(a.period.end, b.period.end),
  );
  const islands: { start: CalendarDate; end: CalendarDate }[] = [];
  for (const { period } of sorted) {
    const last = islands.at(-1);
    if (last && period.start <= last.end) {
      if (period.end > last.end) last.end = period.end;
    } else {
      islands.push({ start: period.start, end: period.end });
    }
  }
  return islands.map((i) => dateRange(i.start, i.end));
}

/** Dolu gecelerin kümesi ("YYYY-MM-DD"). İsteğe bağlı pencereyle sınırlandırılabilir. */
export function occupiedNights(blocks: readonly Block[], window?: DateRange): Set<CalendarDate> {
  const result = new Set<CalendarDate>();
  for (const block of blocks) {
    let period = block.period;
    if (window) {
      if (!overlaps(period, window)) continue;
      const start = period.start > window.start ? period.start : window.start;
      const end = period.end < window.end ? period.end : window.end;
      period = { start, end };
    }
    for (const night of eachNight(period)) result.add(night);
  }
  return result;
}

/** Gün takvimde: gecesi dolu mu? */
export function isNightOccupied(night: CalendarDate, blocks: readonly Block[]): boolean {
  return blocks.some((b) => b.period.start <= night && night < b.period.end);
}
