import { parseCalendarDate, type CalendarDate } from "../calendar/calendar-date.ts";
import { nightCount, type DateRange } from "../calendar/date-range.ts";

/**
 * Tek rezervasyonda izin verilen en fazla gece — SİSTEM PARAMETRESİ.
 * Değer site ayarlarından gelir (admin değiştirebilir); ayar yoksa bu varsayılan kullanılır.
 */
export const DEFAULT_MAX_STAY_NIGHTS = 90;

/** Ayar olarak kabul edilen aralık: yanlış girilen bir değer sistemi kilitlememeli veya sınırsız bırakmamalı. */
export const MAX_STAY_NIGHTS_SETTING_RANGE = { min: 1, max: 365 } as const;

export function isValidMaxStayNightsSetting(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= MAX_STAY_NIGHTS_SETTING_RANGE.min &&
    value <= MAX_STAY_NIGHTS_SETTING_RANGE.max
  );
}

export interface StayDatePolicy {
  readonly today: CalendarDate;
  readonly maxNights: number;
  /** Girişi bugünden önce olan aralığa izin verilir mi? */
  readonly allowPastStart: boolean;
}

/**
 * Public rezervasyon talebi: giriş bugünden önce olamaz.
 */
export function publicStayPolicy(
  today: CalendarDate,
  maxNights: number = DEFAULT_MAX_STAY_NIGHTS,
): StayDatePolicy {
  return { today, maxNights, allowPastStart: false };
}

/**
 * Admin kaydı: geçmiş tarihli rezervasyon girilebilir (ör. telefonla alınmış,
 * sonradan sisteme işlenen konaklama). Azami gece sınırı yine uygulanır.
 */
export function adminStayPolicy(
  today: CalendarDate,
  maxNights: number = DEFAULT_MAX_STAY_NIGHTS,
): StayDatePolicy {
  return { today, maxNights, allowPastStart: true };
}

export type StayDatesError =
  "REQUIRED" | "INVALID_FORMAT" | "INVALID_RANGE" | "IN_PAST" | "TOO_LONG";

/**
 * Konaklama tarihlerini doğrular:
 * - tam "YYYY-MM-DD" ve gerçek takvim günü (otomatik düzeltme yok)
 * - en az 1 gece
 * - politika izin vermiyorsa giriş bugünden önce olamaz
 * - en fazla `policy.maxNights` gece
 */
export function parseStay(
  start: unknown,
  end: unknown,
  policy: StayDatePolicy,
): { ok: true; stay: DateRange } | { ok: false; error: StayDatesError } {
  if (isBlank(start) || isBlank(end)) return { ok: false, error: "REQUIRED" };
  const s = parseCalendarDate(start);
  const e = parseCalendarDate(end);
  if (!s || !e) return { ok: false, error: "INVALID_FORMAT" };
  if (e <= s) return { ok: false, error: "INVALID_RANGE" };
  if (!policy.allowPastStart && s < policy.today) return { ok: false, error: "IN_PAST" };
  const stay = { start: s, end: e };
  if (nightCount(stay) > policy.maxNights) return { ok: false, error: "TOO_LONG" };
  return { ok: true, stay };
}

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}
