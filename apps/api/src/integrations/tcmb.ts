import { exchangeRates as buildRates } from "@villa/domain";
import { XMLParser } from "fast-xml-parser";

/**
 * TCMB GÜNLÜK KURLARI (today.xml) — ayrıştırıcı saf; ağ isteği iş tarafında.
 *
 * Kur anlamı: `ForexSelling` = 1 birim döviz kaç TL (eski sistemle aynı). Yalnız birimi 1 olan EUR/USD/GBP.
 * Ayrıştırma hatası, eksik para birimi veya mantıksız değer → kur YAZILMAZ (eski kur korunur).
 * Varlık (entity) işleme kapalı (XML dış varlık saldırılarına karşı).
 */
export const TCMB_URL = "https://www.tcmb.gov.tr/kurlar/today.xml";
export const TCMB_CURRENCIES = ["EUR", "USD", "GBP"] as const;
export type TcmbCurrency = (typeof TCMB_CURRENCIES)[number];

export class TcmbParseError extends Error {
  constructor(readonly code: "tcmb_unrecognized" | "tcmb_missing_currency" | "tcmb_invalid_rate") {
    super(code);
  }
}

export interface TcmbBulletin {
  /** Bülten tarihi (YYYY-MM-DD). */
  date: string | null;
  rates: Record<TcmbCurrency, string>;
}

const parser = new XMLParser({
  ignoreAttributes: false,
  processEntities: false,
  allowBooleanAttributes: false,
  parseTagValue: false,
  parseAttributeValue: false,
});

export function parseTcmb(xml: string): TcmbBulletin {
  let doc: unknown;
  try {
    doc = parser.parse(xml);
  } catch {
    throw new TcmbParseError("tcmb_unrecognized");
  }
  const root = (doc as { Tarih_Date?: Record<string, unknown> }).Tarih_Date;
  const list = root?.["Currency"];
  if (!root || !Array.isArray(list)) throw new TcmbParseError("tcmb_unrecognized");
  const rawDate = typeof root["@_Date"] === "string" ? root["@_Date"] : null; // "11/20/2026"
  const m = rawDate ? /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(rawDate) : null;
  const date = m ? `${m[3]}-${m[1]}-${m[2]}` : null;
  const rates = {} as Record<TcmbCurrency, string>;
  for (const code of TCMB_CURRENCIES) {
    const row = (list as Record<string, unknown>[]).find((r) => r["@_CurrencyCode"] === code);
    if (!row) throw new TcmbParseError("tcmb_missing_currency");
    const unit = String(row["Unit"] ?? "1").trim();
    const value = String(row["ForexSelling"] ?? "")
      .trim()
      .replace(",", ".");
    if (unit !== "1" || !/^\d{1,6}(\.\d{1,8})?$/.test(value))
      throw new TcmbParseError("tcmb_invalid_rate");
    try {
      buildRates({ [code]: value });
    } catch {
      throw new TcmbParseError("tcmb_invalid_rate");
    }
    rates[code] = value;
  }
  return { date, rates };
}

/** Yeni kur öncekinden %20'den fazla saparsa otomatik uygulanmaz (hatalı yayın / ayrıştırma koruması). */
export const MAX_DAILY_DEVIATION = 0.2;

export function deviates(previous: string | null, next: string): boolean {
  if (!previous) return false;
  const p = Number(previous);
  const n = Number(next);
  return !(p > 0) || Math.abs(n - p) / p > MAX_DAILY_DEVIATION;
}
