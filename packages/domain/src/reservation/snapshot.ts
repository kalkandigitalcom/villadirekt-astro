import type { ExchangeRates } from "../money/exchange.ts";
import {
  money,
  percentOf,
  subtract,
  type BasisPoints,
  type Currency,
  type Money,
} from "../money/money.ts";
import { paymentPlan, type PaymentPreference } from "../pricing/payment.ts";
import type { QuoteAvailable } from "../pricing/quote.ts";
import { depositSnapshot } from "./deposit.ts";

/**
 * REZERVASYON FİNANSAL SNAPSHOT'I — rezervasyon anında dondurulan tüm tutarlar (kuruş, tam sayı).
 * Villa fiyatı, kur veya oranlar sonradan değişse de rezervasyonun tutarları değişmez.
 *
 * Kaynak iki türlüdür:
 *   - motor: `quoteStay(…, currency: "TRY")` sonucu (public talep ve varsayılan admin kaydı)
 *   - özel fiyat: admin tutarları elle girer (indirim/kampanya dışı pazarlık); gerekçe zorunludur
 * Her iki durumda da ön ödeme, kalan, komisyon ve depozito aynı kurallarla hesaplanır.
 */
export interface ReservationSnapshot {
  readonly quoteCurrency: Currency;
  /** 1 birim quoteCurrency = N TRY (8 hane metin); TRY ise null. */
  readonly exchangeRate: string | null;
  readonly accommodationOriginalMinor: number | null;
  readonly accommodationTryMinor: number;
  readonly accommodationBeforeDiscountTryMinor: number | null;
  readonly discountKind: "percent" | "fixed" | null;
  readonly discountPercentBp: number | null;
  readonly discountFixedMinor: number | null;
  readonly discountCurrency: Currency | null;
  readonly discountAmountTryMinor: number | null;
  readonly cleaningOriginalMinor: number | null;
  readonly cleaningCurrency: Currency | null;
  readonly cleaningTryMinor: number;
  readonly poolHeatingRequested: boolean;
  readonly poolHeatingOriginalMinor: number | null;
  readonly poolHeatingCurrency: Currency | null;
  readonly poolHeatingTryMinor: number;
  readonly totalTryMinor: number;
  readonly prepaymentTryMinor: number;
  readonly remainingTryMinor: number;
  readonly depositOriginalMinor: number | null;
  readonly depositCurrency: Currency | null;
  readonly depositTryMinor: number | null;
  readonly commissionRateBp: number;
  readonly commissionTryMinor: number;
  readonly customPrice: boolean;
}

export interface SnapshotTerms {
  readonly preference: PaymentPreference;
  readonly prepaymentRate: BasisPoints;
  readonly commissionRateBp: BasisPoints;
  readonly deposit: Money | null;
  readonly rates: ExchangeRates;
}

/** Ölçeklenmiş kuru 8 haneli metne çevirir (veritabanı `numeric(18,8)`). */
function rateText(rates: ExchangeRates, currency: Currency): string | null {
  if (currency === "TRY") return null;
  const scaled = rates.scaled[currency];
  if (scaled === undefined) return null;
  const whole = scaled / 100_000_000n;
  const fraction = (scaled % 100_000_000n).toString().padStart(8, "0");
  return `${whole}.${fraction}`;
}

function common(total: Money, accommodation: Money, terms: SnapshotTerms) {
  const plan = paymentPlan({
    accommodation,
    total,
    prepaymentRate: terms.prepaymentRate,
    preference: terms.preference,
  });
  const deposit = depositSnapshot(terms.deposit, terms.rates);
  return {
    totalTryMinor: total.amount,
    prepaymentTryMinor: plan.prepayment.amount,
    remainingTryMinor: plan.remainingOnArrival.amount,
    depositOriginalMinor: deposit?.original.amount ?? null,
    depositCurrency: deposit?.original.currency ?? null,
    depositTryMinor: deposit?.inTry?.amount ?? null,
    commissionRateBp: terms.commissionRateBp,
    commissionTryMinor: total.amount > 0 ? percentOf(total, terms.commissionRateBp).amount : 0,
  };
}

export function snapshotFromQuote(
  quote: QuoteAvailable,
  villaCurrency: Currency,
  terms: SnapshotTerms,
): ReservationSnapshot {
  if (quote.currency !== "TRY") throw new Error("Snapshot TRY teklifinden üretilir");
  const [onlyOriginal, ...more] = quote.accommodationOriginal;
  const rule = quote.discount?.rule ?? null;
  return {
    quoteCurrency: villaCurrency,
    exchangeRate: rateText(terms.rates, villaCurrency),
    accommodationOriginalMinor: onlyOriginal && more.length === 0 ? onlyOriginal.amount : null,
    accommodationTryMinor: quote.accommodation.amount,
    accommodationBeforeDiscountTryMinor: quote.accommodationBeforeDiscount.amount,
    discountKind: rule?.kind ?? null,
    discountPercentBp: rule?.kind === "percent" ? rule.basisPoints : null,
    discountFixedMinor: rule?.kind === "fixed" ? rule.nightly.amount : null,
    discountCurrency: rule?.kind === "fixed" ? rule.nightly.currency : null,
    discountAmountTryMinor: quote.discount ? quote.discount.amount.amount : null,
    cleaningOriginalMinor: quote.cleaningOriginal?.amount ?? null,
    cleaningCurrency: quote.cleaningOriginal?.currency ?? null,
    cleaningTryMinor: quote.cleaning.amount,
    poolHeatingRequested: quote.poolHeating.requested,
    poolHeatingOriginalMinor: quote.poolHeating.original?.amount ?? null,
    poolHeatingCurrency: quote.poolHeating.original?.currency ?? null,
    poolHeatingTryMinor: quote.poolHeating.total.amount,
    customPrice: false,
    ...common(quote.total, quote.accommodation, terms),
  };
}

export interface CustomPriceInput {
  readonly accommodationTryMinor: number;
  readonly cleaningTryMinor: number;
  readonly poolHeatingTryMinor: number;
  readonly poolHeatingRequested: boolean;
}

/** Admin'in elle belirlediği fiyat. Toplam = konaklama + temizlik + havuz ısıtma (tek kaynak). */
export function snapshotFromCustomPrice(
  input: CustomPriceInput,
  villaCurrency: Currency,
  terms: SnapshotTerms,
): ReservationSnapshot {
  for (const v of [input.accommodationTryMinor, input.cleaningTryMinor, input.poolHeatingTryMinor])
    if (!Number.isSafeInteger(v) || v < 0)
      throw new Error("Tutarlar sıfır veya pozitif tam sayı (kuruş) olmalı");
  const accommodation = money(input.accommodationTryMinor, "TRY");
  const total = money(
    input.accommodationTryMinor + input.cleaningTryMinor + input.poolHeatingTryMinor,
    "TRY",
  );
  return {
    quoteCurrency: villaCurrency,
    exchangeRate: rateText(terms.rates, villaCurrency),
    accommodationOriginalMinor: null,
    accommodationTryMinor: accommodation.amount,
    accommodationBeforeDiscountTryMinor: null,
    discountKind: null,
    discountPercentBp: null,
    discountFixedMinor: null,
    discountCurrency: null,
    discountAmountTryMinor: null,
    cleaningOriginalMinor: null,
    cleaningCurrency: null,
    cleaningTryMinor: input.cleaningTryMinor,
    poolHeatingRequested: input.poolHeatingRequested,
    poolHeatingOriginalMinor: null,
    poolHeatingCurrency: null,
    poolHeatingTryMinor: input.poolHeatingTryMinor,
    customPrice: true,
    ...common(total, accommodation, terms),
  };
}

/** Bakiye durumu: alınan tutar toplamla karşılaştırılır (iade gerekip gerekmediği dahil). */
export type PaymentState = "unpaid" | "partial" | "paid" | "overpaid";

export function paymentState(
  totalMinor: number,
  paidMinor: number,
): { state: PaymentState; balanceMinor: number } {
  const balance = subtract(money(totalMinor, "TRY"), money(paidMinor, "TRY")).amount;
  const state: PaymentState =
    paidMinor <= 0
      ? totalMinor > 0
        ? "unpaid"
        : "paid"
      : balance > 0
        ? "partial"
        : balance === 0
          ? "paid"
          : "overpaid";
  return { state, balanceMinor: balance };
}
