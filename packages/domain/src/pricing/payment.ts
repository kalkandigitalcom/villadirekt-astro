import {
  clampToZero,
  money,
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
  /**
   * Yöneticinin elle girdiği "şimdi ödenecek tutar" (eski sistemde `prepayment_amount` düzenlemesi).
   * Yalnız ön ödeme tercihinde geçerli; 0 ile toplam arasına sıkıştırılır. Boşsa otomatik hesap.
   */
  readonly manualPrepayment?: Money | null | undefined;
}

export interface PaymentPlan {
  /** Otomatik ön ödeme: konaklama × oran, TAM BİRİME yuvarlanmış (elle tutardan bağımsız). */
  readonly autoPrepayment: Money;
  /** Ön ödeme: elle girilmişse o tutar, aksi halde otomatik ön ödeme. */
  readonly prepayment: Money;
  /** Şimdi ödenecek: tam ödemede toplam, aksi halde ön ödeme. */
  readonly payNow: Money;
  /** Girişte ödenecek kalan (negatif olmaz). */
  readonly remainingOnArrival: Money;
}

export function paymentPlan(input: PaymentPlanInput): PaymentPlan {
  const autoPrepayment = roundToMajorUnit(percentOf(input.accommodation, input.prepaymentRate));
  const manual = input.manualPrepayment;
  const prepayment =
    manual && input.preference === "prepayment"
      ? money(Math.min(Math.max(manual.amount, 0), input.total.amount), input.total.currency)
      : autoPrepayment;
  const payNow = input.preference === "full_payment" ? input.total : prepayment;
  return {
    autoPrepayment,
    prepayment,
    payNow,
    remainingOnArrival: clampToZero(subtract(input.total, payNow)),
  };
}
