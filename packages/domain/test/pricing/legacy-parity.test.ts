import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { calendarDate, dateRange, fromInclusive } from "../../src/calendar/index.ts";
import {
  exchangeRates,
  fromDecimal,
  isCurrency,
  percentToBasisPoints,
  toDecimalString,
  type Currency,
  type Money,
} from "../../src/money/index.ts";
import {
  paymentPlan,
  quoteStay,
  type DiscountRule,
  type VillaPricing,
} from "../../src/pricing/index.ts";

/**
 * ESKİ MOTORLA EŞDEĞERLİK
 *
 * Fixture, eski sistemin price.engine'i GERÇEKTEN çalıştırılarak üretilir
 * (tools/legacy/price-parity). Yeni motor aynı girdilerle aynı sonucu vermelidir.
 *
 * Bilinçli fark (ADR 0003): eski motor her geceyi ayrı ayrı float ile çevirip
 * `toFixed(2)` yapıyordu; yeni motor kuruşu tek noktada yuvarlar. Bu yüzden
 * gece başına en fazla 1 kuruş tolerans tanınır. Ön ödeme tam birime
 * yuvarlandığından ±1 birim tolerans vardır.
 */
const FIXTURE = new URL("../fixtures/legacy-price-parity.json", import.meta.url);

interface LegacyVilla {
  prices: { start: string; end: string; price: number; currency: string }[];
  discounts: {
    start: string;
    end: string;
    type: "percent" | "fixed";
    value: number;
    currency: string | null;
  }[];
  cleaning: { fee: number; currency: string; limit: number } | null;
  poolHeating: { fee: number; currency: string; months: number[] | null } | null;
}

interface Fixture {
  scenarios: {
    rates: Record<string, string>;
    prepaymentPercent: number;
    villas: Record<string, LegacyVilla>;
  };
  results: {
    villa: string;
    start: string;
    end: string;
    currency: string;
    poolHeating: boolean;
    legacy: {
      available: boolean;
      nights: number;
      stay: number;
      cleaning: number;
      poolHeating: number;
      total: number;
      prepayment: number;
    };
  }[];
}

const cur = (value: string | null | undefined): Currency => {
  if (!isCurrency(value)) throw new Error(`bilinmeyen para birimi: ${String(value)}`);
  return value;
};
const amount = (value: number, currency: string | null | undefined): Money =>
  fromDecimal(String(value), cur(currency));

function toPricing(villa: LegacyVilla): VillaPricing {
  return {
    // Eski aralıklar kapalı [başlangıç, bitiş]; yeni sistemde yarı açık.
    prices: villa.prices.map((p) => ({
      period: fromInclusive(calendarDate(p.start), calendarDate(p.end)),
      nightly: amount(p.price, p.currency),
    })),
    discounts: villa.discounts.map((x): DiscountRule => {
      const period = fromInclusive(calendarDate(x.start), calendarDate(x.end));
      return x.type === "percent"
        ? { period, kind: "percent", basisPoints: percentToBasisPoints(x.value) }
        : { period, kind: "fixed", nightly: amount(x.value, x.currency) };
    }),
    cleaning: villa.cleaning
      ? {
          fee: amount(villa.cleaning.fee, villa.cleaning.currency),
          waivedFromNights: villa.cleaning.limit || null,
        }
      : null,
    poolHeating: villa.poolHeating
      ? {
          nightly: amount(villa.poolHeating.fee, villa.poolHeating.currency),
          activeMonths: villa.poolHeating.months,
        }
      : null,
  };
}

const asNumber = (m: Money): number => Number(toDecimalString(m));

describe.skipIf(!existsSync(FIXTURE))("eski fiyat motoruyla eşdeğerlik", () => {
  const fixture = JSON.parse(readFileSync(FIXTURE, "utf8")) as Fixture;
  const rates = exchangeRates(fixture.scenarios.rates);
  const pricings = Object.fromEntries(
    Object.entries(fixture.scenarios.villas).map(([key, villa]) => [key, toPricing(villa)]),
  );

  it("fixture boş değil", () => {
    expect(fixture.results.length).toBeGreaterThan(100);
  });

  it.each(
    fixture.results.map(
      (r) =>
        [
          `${r.villa} ${r.start}→${r.end} ${r.currency}${r.poolHeating ? " +ısıtma" : ""}`,
          r,
        ] as const,
    ),
  )("%s", (_, row) => {
    const pricing = pricings[row.villa];
    if (!pricing) throw new Error(`villa yok: ${row.villa}`);
    const quote = quoteStay({
      stay: dateRange(calendarDate(row.start), calendarDate(row.end)),
      pricing,
      currency: cur(row.currency),
      rates,
      poolHeatingRequested: row.poolHeating,
    });
    const { legacy } = row;

    expect(quote.available).toBe(legacy.available);
    expect(quote.nights).toBe(legacy.nights);
    if (!quote.available) return;

    const nightTolerance = legacy.nights * 0.01 + 1e-9;
    expect(Math.abs(asNumber(quote.accommodation) - legacy.stay)).toBeLessThanOrEqual(
      nightTolerance,
    );
    expect(Math.abs(asNumber(quote.cleaning) - legacy.cleaning)).toBeLessThanOrEqual(0.01 + 1e-9);
    expect(Math.abs(asNumber(quote.poolHeating.total) - legacy.poolHeating)).toBeLessThanOrEqual(
      0.01 + 1e-9,
    );
    expect(Math.abs(asNumber(quote.total) - legacy.total)).toBeLessThanOrEqual(
      nightTolerance + 0.02,
    );

    const plan = paymentPlan({
      accommodation: quote.accommodation,
      total: quote.total,
      prepaymentRate: percentToBasisPoints(fixture.scenarios.prepaymentPercent),
      preference: "prepayment",
    });
    expect(Math.abs(asNumber(plan.prepayment) - legacy.prepayment)).toBeLessThanOrEqual(1);
  });
});
