import { isAvailable, type Block } from "../availability/index.ts";
import {
  addDays,
  compareDates,
  dateRange,
  nightCount,
  overlaps,
  type CalendarDate,
  type DateRange,
} from "../calendar/index.ts";
import { evaluateStayRules, type StayRuleViolation } from "./stay-rules.ts";

/**
 * TAKVİMDE TARİH SEÇİMİ (Faz 8.3) — yeni kural içermez; public talebin sunucuda uyguladığı kuralları
 * (geçmiş tarih yok, azami gece, doluluk, minimum konaklama + boşluk doldurma istisnası, boş gün kuralı) ve
 * fiyatı olmayan geceleri tek bir kararda birleştirir. Takvim bileşeni bunu yalnız SEÇİM KOLAYLIĞI için kullanır;
 * kesin karar ve fiyat her zaman sunucudadır (teklif ve talep uçları aynı kuralları yeniden uygular).
 */
export interface StayCalendar {
  /** İş saat diliminde bugün (sunucudan gelir). */
  readonly today: CalendarDate;
  readonly maxNights: number;
  readonly minNights: number | null;
  readonly orphanRuleEnabled: boolean;
  /** Takvimi kapatan bloklar (birleştirilmiş dolu aralıklar yeterli). */
  readonly blocks: readonly Block[];
  /** Fiyatı tanımlı olmayan geceler (satılamaz; kural hesabına girmez). */
  readonly unpriced: readonly DateRange[];
}

export type StayProblem = "IN_PAST" | "TOO_LONG" | "UNAVAILABLE" | "UNPRICED" | StayRuleViolation;

export type StayCheck =
  | { readonly ok: true; readonly nights: number; readonly gapFill: boolean }
  | { readonly ok: false; readonly problems: readonly StayProblem[]; readonly minNights: number };

/** Tek bir konaklamanın takvim kurallarına uygunluğu (sunucudaki sırayla aynı denetimler). */
export function checkStay(stay: DateRange, cal: StayCalendar): StayCheck {
  const problems: StayProblem[] = [];
  if (compareDates(stay.start, cal.today) < 0) problems.push("IN_PAST");
  if (nightCount(stay) > cal.maxNights) problems.push("TOO_LONG");
  if (!isAvailable(stay, cal.blocks)) problems.push("UNAVAILABLE");
  if (cal.unpriced.some((r) => overlaps(r, stay))) problems.push("UNPRICED");
  const rules = evaluateStayRules({
    stay,
    blocks: cal.blocks,
    minNights: cal.minNights,
    today: cal.today,
    orphanRuleEnabled: cal.orphanRuleEnabled,
  });
  problems.push(...rules.violations);
  return problems.length === 0
    ? { ok: true, nights: nightCount(stay), gapFill: rules.gapFill }
    : { ok: false, problems, minNights: rules.minNights };
}

function nightClosed(night: CalendarDate, cal: StayCalendar): boolean {
  const one = dateRange(night, addDays(night, 1));
  return !isAvailable(one, cal.blocks) || cal.unpriced.some((r) => overlaps(r, one));
}

function* candidateStays(checkIn: CalendarDate, cal: StayCalendar): Generator<DateRange> {
  if (compareDates(checkIn, cal.today) < 0) return;
  for (
    let nights = 1, night = checkIn;
    nights <= cal.maxNights;
    nights++, night = addDays(night, 1)
  ) {
    if (nightClosed(night, cal)) return;
    yield dateRange(checkIn, addDays(checkIn, nights));
  }
}

/**
 * Seçilen giriş için olası çıkış günleri ve her birinin sonucu. İlk kapalı geceye kadar (o gün çıkış olarak
 * seçilebilir) ve azami gece kadar ilerler; ötesi zaten dolu/fiyatsızdır.
 */
export function checkOutOptions(
  checkIn: CalendarDate,
  cal: StayCalendar,
): Map<CalendarDate, StayCheck> {
  const out = new Map<CalendarDate, StayCheck>();
  for (const stay of candidateStays(checkIn, cal)) out.set(stay.end, checkStay(stay, cal));
  return out;
}

/** Gün giriş olarak seçilebilir mi: en az bir geçerli çıkış günü var (ilk geçerli çıkışta durur). */
export function isCheckInDay(day: CalendarDate, cal: StayCalendar): boolean {
  for (const stay of candidateStays(day, cal)) if (checkStay(stay, cal).ok) return true;
  return false;
}

/** Gecenin kapalı (dolu veya fiyatsız) olup olmadığı — takvimde gösterim için. */
export function isNightClosed(night: CalendarDate, cal: StayCalendar): boolean {
  return nightClosed(night, cal);
}
