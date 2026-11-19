import { DomainError } from "../errors.ts";

/**
 * Takvim günü: "YYYY-MM-DD". Saat ve saat dilimi KAVRAMI YOKTUR.
 *
 * Eski sistemdeki gün kaymalarının kaynağı, takvim günlerinin yerel saat
 * dilimli `Date` nesnelerine çevrilmesiydi. Burada tüm aritmetik UTC gün
 * numarası üzerinden yapılır; sonuç çalışan makinenin saat diliminden bağımsızdır.
 *
 * Marka (brand) tipi sayesinde doğrulanmamış bir string, CalendarDate
 * bekleyen bir fonksiyona derleme zamanında verilemez.
 */
export type CalendarDate = string & { readonly __brand: "CalendarDate" };

const PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

/** Gün numarası (1970-01-01 = 0). İç kullanım. */
function toDayNumber(date: CalendarDate): number {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const d = Number(date.slice(8, 10));
  return Date.UTC(y, m - 1, d) / MS_PER_DAY;
}

function fromDayNumber(day: number): CalendarDate {
  return new Date(day * MS_PER_DAY).toISOString().slice(0, 10) as CalendarDate;
}

/**
 * Sıkı ayrıştırma: yalnız tam olarak "YYYY-MM-DD" ve gerçek bir takvim günü.
 * "2027-02-30", "2027/09/27", "2027-09-23T00:00" gibi değerler reddedilir.
 */
export function parseCalendarDate(value: unknown): CalendarDate | null {
  if (typeof value !== "string") return null;
  const match = PATTERN.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  if (year < 1900 || year > 2999) return null;
  const candidate = value as CalendarDate;
  // Taşan günleri (30 Şubat) yakalamak için gidiş-dönüş karşılaştırması.
  if (fromDayNumber(toDayNumber(candidate)) !== value) return null;
  return candidate;
}

/** Ayrıştırır; geçersizse DomainError fırlatır. Güvenilir kaynaklar (DB) için. */
export function calendarDate(value: string): CalendarDate {
  const parsed = parseCalendarDate(value);
  if (!parsed) throw new DomainError("INVALID_DATE", `Geçersiz takvim günü: "${value}"`);
  return parsed;
}

export function addDays(date: CalendarDate, days: number): CalendarDate {
  if (!Number.isInteger(days)) throw new DomainError("INVALID_DATE", "Gün sayısı tam sayı olmalı");
  return fromDayNumber(toDayNumber(date) + days);
}

/** `to - from` gün farkı (to sonraysa pozitif). */
export function daysBetween(from: CalendarDate, to: CalendarDate): number {
  return toDayNumber(to) - toDayNumber(from);
}

/** Sıralama karşılaştırıcısı. "YYYY-MM-DD" metin sırası kronolojik sıraya eşittir. */
export function compareDates(a: CalendarDate, b: CalendarDate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Ay numarası, 1 = Ocak … 12 = Aralık. */
export function monthOf(date: CalendarDate): number {
  return Number(date.slice(5, 7));
}

/** Ayın ilk günü. */
export function startOfMonth(date: CalendarDate): CalendarDate {
  return `${date.slice(0, 7)}-01` as CalendarDate;
}

/** Ay ekler; gün taşarsa ayın son gününe sabitlenir (31 Oca + 1 ay = 28/29 Şub). */
export function addMonths(date: CalendarDate, months: number): CalendarDate {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7)) - 1 + months;
  const d = Number(date.slice(8, 10));
  const targetYear = y + Math.floor(m / 12);
  const targetMonth = ((m % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return fromDayNumber(Date.UTC(targetYear, targetMonth, day) / MS_PER_DAY);
}

/**
 * Verilen saat diliminde "bugün". Domain saati KENDİSİ okumaz; çağıran `now`
 * verir. İş kuralları için saat dilimi Europe/Istanbul'dur (BUSINESS_TIME_ZONE).
 */
export function todayIn(timeZone: string, now: Date): CalendarDate {
  return calendarDate(now.toLocaleDateString("en-CA", { timeZone }));
}

export const BUSINESS_TIME_ZONE = "Europe/Istanbul";
