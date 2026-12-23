import { addDays, type Currency, type ExchangeRates, type QuoteAvailable } from "@villa/domain";

/**
 * Teklifin gece dökümü (sezon farkları görünür olsun): aynı fiyatlı ardışık geceler tek satır. Tutarlar fiyatın
 * KENDİ para biriminde gösterilir; TRY toplamı para birimi grubu başına tek dönüşümle hesaplandığı için TRY'ye
 * gece gece çevrilmiş satırlar toplamla kuruşu kuruşuna tutmayabilirdi. Yabancı para biriminde kullanılan kur
 * ayrıca döner (şeffaflık).
 */
export interface BreakdownSegment {
  checkIn: string;
  checkOut: string;
  nights: number;
  currency: Currency;
  /** İndirim sonrası gecelik. */
  nightlyMinor: number;
  /** İndirim varsa indirimsiz gecelik. */
  baseNightlyMinor: number | null;
}

function rateText(rates: ExchangeRates, currency: Currency): string | null {
  const scaled = rates.scaled[currency];
  if (scaled === undefined) return null;
  const whole = scaled / 100_000_000n;
  const fraction = (scaled % 100_000_000n).toString().padStart(8, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : `${whole}`;
}

export function priceBreakdown(quote: QuoteAvailable, rates: ExchangeRates) {
  const segments: BreakdownSegment[] = [];
  for (const n of quote.nightly) {
    const discounted = n.final.amount !== n.base.amount;
    const last = segments.at(-1);
    if (
      last &&
      last.checkOut === n.night &&
      last.currency === n.final.currency &&
      last.nightlyMinor === n.final.amount &&
      last.baseNightlyMinor === (discounted ? n.base.amount : null)
    ) {
      last.nights += 1;
      last.checkOut = addDays(n.night, 1);
      continue;
    }
    segments.push({
      checkIn: n.night,
      checkOut: addDays(n.night, 1),
      nights: 1,
      currency: n.final.currency,
      nightlyMinor: n.final.amount,
      baseNightlyMinor: discounted ? n.base.amount : null,
    });
  }
  const foreign = [...new Set(segments.map((s) => s.currency))].filter((c) => c !== "TRY");
  return {
    segments,
    exchangeRates: foreign.map((currency) => ({ currency, rate: rateText(rates, currency) })),
  };
}
