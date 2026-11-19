import {
  addDays,
  isCurrency,
  parseCalendarDate,
  percentToBasisPoints,
  type CalendarDate,
  type Currency,
} from "@villa/domain";
import { fail, ok, warning, type Transformed } from "./result.ts";

/**
 * Eski `numeric` / float tutarı kuruşa çevirir. Kesin: metin üzerinden çalışır.
 * 2 haneden fazla ondalık varsa yarım-yukarı yuvarlanır ve UYARI üretilir.
 */
export function toMinor(value: unknown): Transformed<number> {
  if (value === null || value === undefined || value === "")
    return fail("AMOUNT_MISSING", "Tutar boş");
  const text = typeof value === "number" ? numberToText(value) : String(value).trim();
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) return fail("AMOUNT_INVALID", "Tutar sayı değil", value);
  const negative = match[1] === "-";
  const whole = BigInt(match[2] ?? "0");
  const fraction = match[3] ?? "";
  const kept = BigInt((fraction + "00").slice(0, 2));
  const rest = fraction.slice(2);
  let minor = whole * 100n + kept;
  const warnings = [];
  if (rest && /[1-9]/.test(rest)) {
    if ((rest[0] ?? "0") >= "5") minor += 1n;
    warnings.push(warning("AMOUNT_ROUNDED", "2 haneden fazla ondalık kuruşa yuvarlandı", value));
  }
  const n = Number(negative ? -minor : minor);
  if (!Number.isSafeInteger(n))
    return fail("AMOUNT_TOO_LARGE", "Tutar güvenli sınırı aşıyor", value);
  return ok(n, warnings);
}

/** Boş tutar null kalır (bilinmiyor ≠ 0). */
export function toOptionalMinor(value: unknown): Transformed<number | null> {
  if (value === null || value === undefined || value === "") return ok(null);
  return toMinor(value);
}

function numberToText(value: number): string {
  if (!Number.isFinite(value)) return "NaN";
  return value.toFixed(10).replace(/0+$/, "").replace(/\.$/, "");
}

/**
 * Para birimi. Eski sistemde boş para birimi TRY varsayılıyordu (bilinçli kural);
 * bu varsayım uyarı olarak raporlanır. Bilinmeyen kod hatadır.
 */
export function toCurrency(value: unknown, fallback: Currency = "TRY"): Transformed<Currency> {
  if (value === null || value === undefined || value === "") {
    return ok(fallback, [warning("CURRENCY_DEFAULTED", `Para birimi boş; ${fallback} varsayıldı`)]);
  }
  const code = String(value).trim().toUpperCase();
  return isCurrency(code)
    ? ok(code)
    : fail("CURRENCY_UNKNOWN", "Desteklenmeyen para birimi", value);
}

export function toCalendarDate(value: unknown): Transformed<CalendarDate> {
  const text = value instanceof Date ? value.toISOString().slice(0, 10) : value;
  const date = parseCalendarDate(text);
  return date ? ok(date) : fail("DATE_INVALID", "Geçersiz tarih", value);
}

/** PostgreSQL daterange metni: "[başlangıç,bitiş)". */
export function toDaterange(start: CalendarDate, endExclusive: CalendarDate): string {
  return `[${start},${endExclusive})`;
}

/**
 * Eski KAPALI aralık [başlangıç, bitiş] → yeni yarı açık [başlangıç, bitiş+1).
 * (villa_prices, villa_discounts). Bitiş boşsa veya başlangıçtan önceyse HATA:
 * açık uçlu fiyat dönemi yeni sistemde tanımlı değildir (❓ karar bekliyor).
 */
export function closedRangeToDaterange(start: unknown, end: unknown): Transformed<string> {
  const s = toCalendarDate(start);
  if (!s.ok) return s;
  if (end === null || end === undefined || end === "") {
    return fail("RANGE_OPEN_ENDED", "Bitiş tarihi boş (açık uçlu dönem)", { start });
  }
  const e = toCalendarDate(end);
  if (!e.ok) return e;
  if (e.value < s.value) return fail("RANGE_REVERSED", "Bitiş başlangıçtan önce", { start, end });
  return ok(toDaterange(s.value, addDays(e.value, 1)));
}

/** Eski YARI AÇIK aralık (konaklama, takvim olayı): aynen; boş/ters aralık hata. */
export function halfOpenRangeToDaterange(start: unknown, end: unknown): Transformed<string> {
  const s = toCalendarDate(start);
  if (!s.ok) return s;
  const e = toCalendarDate(end);
  if (!e.ok) return e;
  if (e.value <= s.value)
    return fail("RANGE_EMPTY", "Aralık en az bir gece olmalı", { start, end });
  return ok(toDaterange(s.value, e.value));
}

/** Yüzde (ör. 12.5) → baz puan (1250). */
export function toBasisPoints(value: unknown): Transformed<number> {
  const n = typeof value === "number" ? value : Number(String(value ?? "").trim());
  if (value === null || value === undefined || value === "" || !Number.isFinite(n)) {
    return fail("PERCENT_INVALID", "Yüzde sayı değil", value);
  }
  try {
    const bp = percentToBasisPoints(n);
    return Math.abs(bp / 100 - n) > 1e-9
      ? ok(bp, [warning("PERCENT_ROUNDED", "Yüzde 2 ondalığa yuvarlandı", value)])
      : ok(bp);
  } catch {
    return fail("PERCENT_OUT_OF_RANGE", "Yüzde 0–100 dışında", value);
  }
}

/**
 * Eski metin ölçü ("4", "4,5", "4.5 m", "4.50m") → metre. Çevrilemezse HATA
 * (değer uydurulmaz; ❓ eski verideki biçimler dökümden sonra kesinleşir).
 */
export function toMeters(value: unknown): Transformed<string | null> {
  if (value === null || value === undefined || String(value).trim() === "") return ok(null);
  const text = String(value)
    .trim()
    .toLowerCase()
    .replace(",", ".")
    .replace(/\s*(m|mt|metre|meter)\.?$/, "");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text))
    return fail("DIMENSION_UNPARSEABLE", "Ölçü sayıya çevrilemedi", value);
  const n = Number(text);
  return n > 0 ? ok(n.toFixed(2)) : fail("DIMENSION_NOT_POSITIVE", "Ölçü pozitif olmalı", value);
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Slug biçimi yeni kısıta uymuyorsa HATA (otomatik değiştirmek URL'leri kırardı). */
export function toSlug(value: unknown): Transformed<string | null> {
  if (value === null || value === undefined || value === "") return ok(null);
  const text = String(value);
  return SLUG.test(text) && text.length <= 160
    ? ok(text)
    : fail("SLUG_INVALID", "Slug biçimi geçersiz", value);
}
