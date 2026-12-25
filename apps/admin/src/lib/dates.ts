import { addDaysIso, todayIso } from "./format.ts";

/*
 * Ortak tarih yardımcıları (tarih seçici sistemi). Bağımlılıksız; tüm hesaplar "YYYY-MM-DD" metni
 * üzerinde ve UTC gece yarısıyla yapılır → saat dilimi kayması olmaz. "Bugün" mevcut davranışla
 * aynı: Europe/Istanbul (lib/format.ts → todayIso). API'ye giden değer biçimleri değişmez.
 */

export { addDaysIso, todayIso };

export const MONTHS_TR = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
] as const;
export const MONTHS_TR_SHORT = [
  "Oca",
  "Şub",
  "Mar",
  "Nis",
  "May",
  "Haz",
  "Tem",
  "Ağu",
  "Eyl",
  "Eki",
  "Kas",
  "Ara",
] as const;
/** Pazartesi ile başlar. */
export const WEEKDAYS_TR = [
  "Pazartesi",
  "Salı",
  "Çarşamba",
  "Perşembe",
  "Cuma",
  "Cumartesi",
  "Pazar",
] as const;
export const WEEKDAYS_TR_SHORT = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"] as const;

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Geçerli bir takvim günü mü (2026-02-30 gibi taşmaları reddeder). */
export function isIsoDate(v: string | null | undefined): v is string {
  if (!v) return false;
  const m = ISO.exec(v);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === v && Number(m[1]) >= 1900 && Number(m[1]) <= 2200;
}

const utc = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
/** a ile b arasındaki gün farkı (b − a). */
export const diffDays = (a: string, b: string) => Math.round((utc(b) - utc(a)) / 86_400_000);
/** Pazartesi = 0 … Pazar = 6 */
export const weekdayIndex = (iso: string) => (new Date(utc(iso)).getUTCDay() + 6) % 7;

export const monthOf = (iso: string) => iso.slice(0, 7);
export const yearOf = (ym: string) => Number(ym.slice(0, 4));
export const monthIndex = (ym: string) => Number(ym.slice(5, 7)) - 1;
export const ym = (year: number, month0: number) =>
  new Date(Date.UTC(year, month0, 1)).toISOString().slice(0, 7);

/** 6 haftalık (42 gün) ay ızgarası; Pazartesi başlangıçlı, önceki/sonraki ay günleri dahil. */
export function monthGrid(month: string) {
  const first = `${month}-01`;
  const start = addDaysIso(first, -weekdayIndex(first));
  return Array.from({ length: 42 }, (_, i) => addDaysIso(start, i));
}

export function shiftMonth(month: string, delta: number) {
  return ym(yearOf(month), monthIndex(month) + delta);
}

export const lastDayOfMonth = (month: string) => addDaysIso(`${shiftMonth(month, 1)}-01`, -1);

/** Aynı gün numarasıyla ay kaydır (31 → ayın son günü). */
export function addMonthsIso(iso: string, delta: number) {
  const target = shiftMonth(monthOf(iso), delta);
  const day = Math.min(Number(iso.slice(8, 10)), Number(lastDayOfMonth(target).slice(8, 10)));
  return `${target}-${String(day).padStart(2, "0")}`;
}

export const clampIso = (iso: string, min?: string, max?: string) =>
  min && iso < min ? min : max && iso > max ? max : iso;

/** "22.11.2026" */
export function formatTr(iso: string) {
  return isIsoDate(iso) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "";
}
/** "22 Kasım 2026 Pazar" — ekran okuyucu için tam ad. */
export function longTr(iso: string) {
  const m = monthIndex(iso);
  return `${Number(iso.slice(8, 10))} ${MONTHS_TR[m]} ${iso.slice(0, 4)} ${WEEKDAYS_TR[weekdayIndex(iso)]}`;
}
/** "22 Kas" (aynı yıl) / "22 Kas 2027" */
export function shortTr(iso: string, withYear = false) {
  return `${Number(iso.slice(8, 10))} ${MONTHS_TR_SHORT[monthIndex(iso)]}${withYear ? ` ${iso.slice(0, 4)}` : ""}`;
}
/** Dönemin yazıyla okunuşu: "15 – 30 Nisan 2027", "15 Haziran – 15 Eylül 2027", "31 Aralık 2027". */
export function rangeTr(first: string, last: string): string {
  const day = (iso: string) => String(Number(iso.slice(8, 10)));
  const month = (iso: string) => MONTHS_TR[monthIndex(iso)] ?? "";
  const end = `${day(last)} ${month(last)} ${last.slice(0, 4)}`;
  if (first === last) return end;
  if (first.slice(0, 7) === last.slice(0, 7)) return `${day(first)} – ${end}`;
  const sameYear = first.slice(0, 4) === last.slice(0, 4);
  return `${day(first)} ${month(first)}${sameYear ? "" : ` ${first.slice(0, 4)}`} – ${end}`;
}
export const monthTitle = (month: string) => `${MONTHS_TR[monthIndex(month)]} ${yearOf(month)}`;

/**
 * Elle yazılan tarihi ISO'ya çevirir; geçersizse null.
 * Kabul: "22.11.2026", "22/11/2026", "22-11-2026", "2.1.2026", "22112026", "2026-11-22".
 */
export function parseTypedDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (ISO.test(s)) return isIsoDate(s) ? s : null;
  let d: string | undefined, m: string | undefined, y: string | undefined;
  const parts = s.split(/[./\-\s]+/).filter(Boolean);
  if (parts.length === 3) [d, m, y] = parts;
  else if (/^\d{8}$/.test(s)) [d, m, y] = [s.slice(0, 2), s.slice(2, 4), s.slice(4)];
  if (!d || !m || !y || !/^\d{1,2}$/.test(d) || !/^\d{1,2}$/.test(m) || !/^\d{4}$/.test(y))
    return null;
  const iso = `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  return isIsoDate(iso) ? iso : null;
}

/** "YYYY-MM-DDTHH:mm" ayrıştırma/birleştirme (datetime-local ile aynı biçim). */
export function splitDateTime(v: string) {
  const [date = "", time = ""] = v.split("T");
  return {
    date: isIsoDate(date) ? date : "",
    time: /^\d{2}:\d{2}/.test(time) ? time.slice(0, 5) : "",
  };
}
/** Yalnız tarih VE saat varsa değer; biri eksikse "" (datetime-local'in tamamlanmamış hâli gibi). */
export const joinDateTime = (date: string, time: string) => (date && time ? `${date}T${time}` : "");

export function parseTypedTime(raw: string): string | null {
  const m = /^(\d{1,2})[:.]?(\d{2})$/.exec(raw.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  return h < 24 && mi < 60 ? `${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}` : null;
}

export interface DateRange {
  from: string;
  to: string;
}
export interface RangePreset {
  label: string;
  range: (today: string) => DateRange;
}

const weekStart = (iso: string) => addDaysIso(iso, -weekdayIndex(iso));
/** Hızlı seçimler (bugün Europe/Istanbul). */
export const PRESETS = {
  today: { label: "Bugün", range: (t) => ({ from: t, to: t }) },
  thisWeek: {
    label: "Bu hafta",
    range: (t) => ({ from: weekStart(t), to: addDaysIso(weekStart(t), 6) }),
  },
  thisMonth: {
    label: "Bu ay",
    range: (t) => ({ from: `${monthOf(t)}-01`, to: lastDayOfMonth(monthOf(t)) }),
  },
  last7: { label: "Son 7 gün", range: (t) => ({ from: addDaysIso(t, -6), to: t }) },
  last30: { label: "Son 30 gün", range: (t) => ({ from: addDaysIso(t, -29), to: t }) },
  next30: { label: "Gelecek 30 gün", range: (t) => ({ from: t, to: addDaysIso(t, 29) }) },
  nextMonth: {
    label: "Gelecek ay",
    range: (t) => {
      const m = shiftMonth(monthOf(t), 1);
      return { from: `${m}-01`, to: lastDayOfMonth(m) };
    },
  },
  last12m: {
    label: "Son 12 ay",
    range: (t) => ({ from: `${shiftMonth(monthOf(t), -11)}-01`, to: lastDayOfMonth(monthOf(t)) }),
  },
  thisYear: {
    label: "Bu yıl",
    range: (t) => ({ from: `${t.slice(0, 4)}-01-01`, to: `${t.slice(0, 4)}-12-31` }),
  },
  lastYear: {
    label: "Geçen yıl",
    range: (t) => ({
      from: `${Number(t.slice(0, 4)) - 1}-01-01`,
      to: `${Number(t.slice(0, 4)) - 1}-12-31`,
    }),
  },
  nextYear: {
    label: "Gelecek yıl",
    range: (t) => ({
      from: `${Number(t.slice(0, 4)) + 1}-01-01`,
      to: `${Number(t.slice(0, 4)) + 1}-12-31`,
    }),
  },
} satisfies Record<string, RangePreset>;
export const DEFAULT_PRESETS = [
  PRESETS.today,
  PRESETS.thisWeek,
  PRESETS.thisMonth,
  PRESETS.last7,
  PRESETS.last30,
] as RangePreset[];
