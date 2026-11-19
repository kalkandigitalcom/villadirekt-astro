import { addMonths, startOfMonth, type CalendarDate } from "../calendar/calendar-date.ts";
import { dateRange, nightCount, type DateRange } from "../calendar/date-range.ts";
import { mergeBlocks, type Block } from "../availability/blocks.ts";

export const SHORT_GAP_MIN_NIGHTS = 2;
export const SHORT_GAP_MAX_NIGHTS = 6;
export const SHORT_GAP_HORIZON_MONTHS = 6;

export interface ShortGap {
  readonly period: DateRange;
  readonly nights: number;
  /** Boşluğun başladığı ayın ilk günü (sayfa/kova anahtarı). */
  readonly month: CalendarDate;
}

/**
 * Kısa boşluklar: iki dolu dönem ("ada") ARASINDA kalan 2–6 gecelik aralıklar.
 * Bugünden önce başlayan ve ufuk (bugün + 6 ay) dışına taşan boşluklar alınmaz.
 * Son adadan sonraki açık uçlu dönem boşluk sayılmaz.
 */
export function findShortGaps(blocks: readonly Block[], today: CalendarDate): ShortGap[] {
  const horizon = addMonths(today, SHORT_GAP_HORIZON_MONTHS);
  const relevant = blocks.filter((b) => b.period.end > today && b.period.start < horizon);
  const islands = mergeBlocks(relevant);
  const gaps: ShortGap[] = [];
  for (let i = 1; i < islands.length; i++) {
    const prev = islands[i - 1];
    const next = islands[i];
    if (!prev || !next) continue;
    const period = dateRange(prev.end, next.start);
    const nights = nightCount(period);
    if (nights < SHORT_GAP_MIN_NIGHTS || nights > SHORT_GAP_MAX_NIGHTS) continue;
    if (period.start < today || period.end > horizon) continue;
    gaps.push({ period, nights, month: startOfMonth(period.start) });
  }
  return gaps;
}
