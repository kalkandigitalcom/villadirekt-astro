import { DomainError } from "../errors.ts";
import { divRound, money, toSafeNumber, type Currency, type Money } from "./money.ts";

/**
 * Döviz kurları: "1 birim yabancı para = N TRY". Değerler ondalık METİN
 * olarak verilir (veritabanı `numeric(18,8)`, TCMB yanıtı) ve 8 haneye kadar
 * kesin işlenir; float'a çevrilmez.
 *
 * Eski sistem kur bulunamayınca sessizce 1:1 çeviriyordu. Burada kur yoksa,
 * sıfır ya da geçersizse DomainError fırlatılır: yanlış fiyat göstermektense
 * fiyat göstermemek tercih edilir.
 */
export type ExchangeRateInput = Partial<Record<Exclude<Currency, "TRY">, string>>;

const RATE_SCALE = 100_000_000n; // 8 ondalık hane

export interface ExchangeRates {
  /** Ölçeklenmiş kur: 1 birim = rate / 1e8 TRY. TRY her zaman 1e8. */
  readonly scaled: Readonly<Partial<Record<Currency, bigint>>>;
}

export function exchangeRates(input: ExchangeRateInput): ExchangeRates {
  const scaled: Partial<Record<Currency, bigint>> = { TRY: RATE_SCALE };
  for (const [code, value] of Object.entries(input) as [Currency, string | undefined][]) {
    if (value === undefined) continue;
    scaled[code] = parseRate(code, value);
  }
  return { scaled };
}

function parseRate(code: Currency, value: string): bigint {
  const match = /^(\d+)(?:\.(\d{1,8}))?$/.exec(value.trim());
  if (!match) throw new DomainError("INVALID_EXCHANGE_RATE", `${code} kuru geçersiz: "${value}"`);
  const fraction = (match[2] ?? "").padEnd(8, "0");
  const rate = BigInt(match[1] ?? "0") * RATE_SCALE + BigInt(fraction);
  if (rate <= 0n) throw new DomainError("INVALID_EXCHANGE_RATE", `${code} kuru sıfır olamaz`);
  return rate;
}

function rateOf(rates: ExchangeRates, code: Currency): bigint {
  const rate = rates.scaled[code];
  if (rate === undefined) throw new DomainError("MISSING_EXCHANGE_RATE", `${code} kuru bulunamadı`);
  return rate;
}

export function hasRate(rates: ExchangeRates, code: Currency): boolean {
  return rates.scaled[code] !== undefined;
}

/**
 * Para birimi dönüşümü, TRY üzerinden: tutar × kur(kaynak) / kur(hedef).
 * Ara adımda yuvarlama YAPILMAZ; sonuç tek seferde kuruşa yuvarlanır.
 */
export function convert(m: Money, to: Currency, rates: ExchangeRates): Money {
  if (m.currency === to) return m;
  const value = divRound(BigInt(m.amount) * rateOf(rates, m.currency), rateOf(rates, to));
  return money(toSafeNumber(value), to);
}

/**
 * Farklı para birimlerindeki tutarları hedef para biriminde toplar:
 * önce her para birimi kendi içinde toplanır, sonra her grup BİR KEZ çevrilir.
 */
export function convertAndSum(items: readonly Money[], to: Currency, rates: ExchangeRates): Money {
  const groups = new Map<Currency, number>();
  for (const m of items) groups.set(m.currency, (groups.get(m.currency) ?? 0) + m.amount);
  let total = 0;
  for (const [currency, amount] of groups) {
    total += convert(money(amount, currency), to, rates).amount;
  }
  return money(total, to);
}
