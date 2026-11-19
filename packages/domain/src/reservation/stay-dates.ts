import { parseCalendarDate, type CalendarDate } from "../calendar/calendar-date.ts";
import { nightCount, type DateRange } from "../calendar/date-range.ts";

/** Tek rezervasyonda izin verilen en fazla gece (bozuk/kötü niyetli girdiye karşı üst sınır). */
export const MAX_STAY_NIGHTS = 90;

export type StayDatesError =
  "REQUIRED" | "INVALID_FORMAT" | "INVALID_RANGE" | "IN_PAST" | "TOO_LONG";

/**
 * Public rezervasyon tarih doğrulaması:
 * - tam "YYYY-MM-DD" ve gerçek takvim günü (otomatik düzeltme yok)
 * - en az 1 gece
 * - giriş bugünden önce olamaz (bugün = iş saat dilimi)
 * - en fazla MAX_STAY_NIGHTS gece
 */
export function parsePublicStay(
  start: unknown,
  end: unknown,
  today: CalendarDate,
): { ok: true; stay: DateRange } | { ok: false; error: StayDatesError } {
  if (
    start === undefined ||
    start === null ||
    start === "" ||
    end === undefined ||
    end === null ||
    end === ""
  ) {
    return { ok: false, error: "REQUIRED" };
  }
  const s = parseCalendarDate(start);
  const e = parseCalendarDate(end);
  if (!s || !e) return { ok: false, error: "INVALID_FORMAT" };
  if (e <= s) return { ok: false, error: "INVALID_RANGE" };
  if (s < today) return { ok: false, error: "IN_PAST" };
  const stay = { start: s, end: e };
  if (nightCount(stay) > MAX_STAY_NIGHTS) return { ok: false, error: "TOO_LONG" };
  return { ok: true, stay };
}
