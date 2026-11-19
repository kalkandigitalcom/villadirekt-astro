import { DomainError } from "../errors.ts";

export const CURRENCIES = ["TRY", "USD", "EUR", "GBP"] as const;
export type Currency = (typeof CURRENCIES)[number];

export function isCurrency(value: unknown): value is Currency {
  return typeof value === "string" && (CURRENCIES as readonly string[]).includes(value);
}

/**
 * Para: en küçük birim (kuruş, cent) cinsinden TAM SAYI + para birimi.
 *
 * Float kullanılmaz. Eski sistemde her gece ayrı `toFixed(2)` yuvarlaması
 * yapılıyordu; burada tutarlar tam sayıdır ve yuvarlama yalnız bölme gereken
 * işlemlerde (yüzde, kur) belgelenmiş kuralla yapılır: yarım değer sıfırdan
 * UZAĞA (12,5 → 13; −12,5 → −13).
 */
export interface Money {
  readonly amount: number;
  readonly currency: Currency;
}

const MINOR_PER_MAJOR = 100;

export function money(amount: number, currency: Currency): Money {
  if (!Number.isSafeInteger(amount)) {
    throw new DomainError("INVALID_AMOUNT", `Tutar kuruş cinsinden tam sayı olmalı: ${amount}`);
  }
  if (!isCurrency(currency)) {
    throw new DomainError("INVALID_CURRENCY", `Desteklenmeyen para birimi: ${String(currency)}`);
  }
  return { amount, currency };
}

export const zero = (currency: Currency): Money => money(0, currency);

/**
 * Ondalık metinden (ör. veritabanı `numeric` değeri veya "1234.5") Money üretir.
 * Kesindir: float'a çevrilmez. 2 haneden fazla ondalık yarım-yukarı yuvarlanır.
 */
export function fromDecimal(value: string | number, currency: Currency): Money {
  const text = typeof value === "number" ? numberToPlainString(value) : value.trim();
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) throw new DomainError("INVALID_AMOUNT", `Geçersiz tutar: "${String(value)}"`);
  const negative = match[1] === "-";
  const whole = BigInt(match[2] ?? "0");
  const fraction = match[3] ?? "";
  const scale = 10n ** BigInt(fraction.length);
  const numerator = (whole * scale + BigInt(fraction || "0")) * 100n;
  const minor = divRound(negative ? -numerator : numerator, scale);
  return money(toSafeNumber(minor), currency);
}

/** Tam birimden (ör. 1500 TL) Money. */
export function fromMajor(major: number, currency: Currency): Money {
  if (!Number.isSafeInteger(major)) {
    throw new DomainError("INVALID_AMOUNT", `Tam birim tutarı tam sayı olmalı: ${major}`);
  }
  return money(major * MINOR_PER_MAJOR, currency);
}

/** "1234.50" biçiminde metin (veritabanı / dışa aktarım için). */
export function toDecimalString(m: Money): string {
  const sign = m.amount < 0 ? "-" : "";
  const abs = Math.abs(m.amount);
  const major = Math.trunc(abs / MINOR_PER_MAJOR);
  const minor = abs % MINOR_PER_MAJOR;
  return `${sign}${major}.${String(minor).padStart(2, "0")}`;
}

function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    throw new DomainError(
      "CURRENCY_MISMATCH",
      `Farklı para birimleri: ${a.currency} / ${b.currency}`,
    );
  }
}

export function add(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(a.amount + b.amount, a.currency);
}

export function subtract(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(a.amount - b.amount, a.currency);
}

export function sum(items: readonly Money[], currency: Currency): Money {
  return items.reduce((acc, m) => add(acc, m), zero(currency));
}

export function multiply(m: Money, factor: number): Money {
  if (!Number.isInteger(factor)) {
    throw new DomainError(
      "INVALID_AMOUNT",
      "Çarpan tam sayı olmalı (oranlar için percentOf kullanın)",
    );
  }
  return money(m.amount * factor, m.currency);
}

/** Negatifse sıfır. */
export function clampToZero(m: Money): Money {
  return m.amount < 0 ? zero(m.currency) : m;
}

export function isPositive(m: Money): boolean {
  return m.amount > 0;
}

export function equals(a: Money, b: Money): boolean {
  return a.currency === b.currency && a.amount === b.amount;
}

/**
 * Yüzde: baz puan cinsinden (1 baz puan = %0,01; %20 = 2000).
 * Yüzdeler ondalıklı olabildiği için (ör. %12,5) baz puan kullanılır.
 */
export type BasisPoints = number;

export function percentToBasisPoints(percent: number): BasisPoints {
  const bp = Math.round(percent * 100);
  if (!Number.isFinite(percent) || bp < 0 || bp > 10_000) {
    throw new DomainError("INVALID_PERCENT", `Yüzde 0–100 arasında olmalı: ${percent}`);
  }
  return bp;
}

/** Tutarın yüzdesi, kuruşa yuvarlanmış. */
export function percentOf(m: Money, basisPoints: BasisPoints): Money {
  if (!Number.isInteger(basisPoints) || basisPoints < 0 || basisPoints > 10_000) {
    throw new DomainError("INVALID_PERCENT", `Geçersiz baz puan: ${basisPoints}`);
  }
  return money(toSafeNumber(divRound(BigInt(m.amount) * BigInt(basisPoints), 10_000n)), m.currency);
}

/** En yakın TAM birime yuvarlar (ör. 12.345,60 TL → 12.346 TL). Ön ödeme kuralı. */
export function roundToMajorUnit(m: Money): Money {
  return money(
    toSafeNumber(divRound(BigInt(m.amount), BigInt(MINOR_PER_MAJOR))) * MINOR_PER_MAJOR,
    m.currency,
  );
}

/* ---------- iç yardımcılar ---------- */

/** Bölme; yarım değer sıfırdan uzağa yuvarlanır. Payda pozitif olmalı. */
export function divRound(numerator: bigint, denominator: bigint): bigint {
  const negative = numerator < 0n;
  const abs = negative ? -numerator : numerator;
  const q = (abs * 2n + denominator) / (denominator * 2n);
  return negative ? -q : q;
}

export function toSafeNumber(value: bigint): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n))
    throw new DomainError("INVALID_AMOUNT", "Tutar güvenli tam sayı sınırını aşıyor");
  return n;
}

function numberToPlainString(value: number): string {
  if (!Number.isFinite(value)) throw new DomainError("INVALID_AMOUNT", `Geçersiz tutar: ${value}`);
  // Üstel gösterimi (1e-7) önlemek için 8 haneye kadar sabit gösterim.
  return value.toFixed(8).replace(/\.?0+$/, "");
}
