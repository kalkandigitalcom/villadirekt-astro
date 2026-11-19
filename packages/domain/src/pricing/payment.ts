import {
  clampToZero,
  percentOf,
  percentToBasisPoints,
  roundToMajorUnit,
  subtract,
  type BasisPoints,
  type Money,
} from "../money/money.ts";

export const PAYMENT_PREFERENCES = ["prepayment", "full_payment"] as const;
export type PaymentPreference = (typeof PAYMENT_PREFERENCES)[number];

export const DEFAULT_PREPAYMENT_PERCENT = 20;

/**
 * Ön ödeme oranı önceliği: villaya özel oran → site ayarı → %20.
 * Geçersiz (aralık dışı, sayı olmayan) değerler bir sonraki kaynağa düşer.
 */
export function resolvePrepaymentRate(
  villaOverridePercent: number | null | undefined,
  sitePercent: number | null | undefined,
): BasisPoints {
  for (const candidate of [villaOverridePercent, sitePercent]) {
    if (
      typeof candidate === "number" &&
      Number.isFinite(candidate) &&
      candidate > 0 &&
      candidate <= 100
    ) {
      return percentToBasisPoints(candidate);
    }
  }
  return percentToBasisPoints(DEFAULT_PREPAYMENT_PERCENT);
}

export interface PaymentPlanInput {
  /** İndirim sonrası konaklama bedeli (temizlik ve havuz ısıtma HARİÇ). */
  readonly accommodation: Money;
  /** Genel toplam. */
  readonly total: Money;
  readonly prepaymentRate: BasisPoints;
  readonly preference: PaymentPreference;
}

export interface PaymentPlan {
  /** Ön ödeme tutarı: konaklama × oran, TAM BİRİME yuvarlanmış. */
  readonly prepayment: Money;
  /** Şimdi ödenecek: tam ödemede toplam, aksi halde ön ödeme. */
  readonly payNow: Money;
  /** Girişte ödenecek kalan (negatif olmaz). */
  readonly remainingOnArrival: Money;
}

export function paymentPlan(input: PaymentPlanInput): PaymentPlan {
  const prepayment = roundToMajorUnit(percentOf(input.accommodation, input.prepaymentRate));
  const payNow = input.preference === "full_payment" ? input.total : prepayment;
  return {
    prepayment,
    payNow,
    remainingOnArrival: clampToZero(subtract(input.total, payNow)),
  };
}
