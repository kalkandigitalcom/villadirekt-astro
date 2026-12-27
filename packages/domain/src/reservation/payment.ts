import { DomainError } from "../errors.ts";
import { percentOf, percentToBasisPoints, type Money } from "../money/money.ts";
import { planStatusChange, type ReservationStatus } from "./status.ts";

export const PAYMENT_METHOD_TYPES = [
  "credit_card",
  "bank_transfer",
  "western_union",
  "paypal",
] as const;
export type PaymentMethodType = (typeof PAYMENT_METHOD_TYPES)[number];

/**
 * Ödeme talebi biçimi yönteme göre değişir:
 *   credit_card   → ödeme linki gönderilir
 *   paypal        → PayPal linki (paypal.me veya PayPal faturası) aynı ödeme linki alanından gönderilir
 *   bank_transfer → banka hesap bilgileri gönderilir
 *   western_union → Western Union alıcı bilgileri gönderilir
 */
export type PaymentRequestKind = "payment_link" | "bank_details" | "western_union_details";

export function paymentRequestKind(type: PaymentMethodType): PaymentRequestKind {
  switch (type) {
    case "credit_card":
    case "paypal":
      return "payment_link";
    case "bank_transfer":
      return "bank_details";
    case "western_union":
      return "western_union_details";
  }
}

export const PAYMENT_LINK_STATUSES = ["pending", "sent", "paid", "expired"] as const;
export type PaymentLinkStatus = (typeof PAYMENT_LINK_STATUSES)[number];

/**
 * Ödeme linki: pending → sent → paid | expired. Gönderilmiş veya süresi dolmuş
 * link yeniden gönderilebilir (sent). Ödenmiş link son durumdur.
 */
const LINK_TRANSITIONS: Readonly<Record<PaymentLinkStatus, readonly PaymentLinkStatus[]>> = {
  pending: ["sent"],
  sent: ["sent", "paid", "expired"],
  expired: ["sent"],
  paid: [],
};

export function canChangePaymentLink(from: PaymentLinkStatus, to: PaymentLinkStatus): boolean {
  return LINK_TRANSITIONS[from].includes(to);
}

export interface PaymentConfirmation {
  readonly status: "confirmed";
  readonly paidAmount: Money;
  readonly paymentLinkStatus: PaymentLinkStatus | null;
}

/**
 * "Ödemeyi onayla": alınan tutar kaydedilir, rezervasyon onaylanır ve varsa
 * ödeme linki "paid" olur — üçü birlikte, tek işlem olarak.
 */
export function confirmPayment(
  current: {
    readonly status: ReservationStatus;
    readonly paymentLinkStatus: PaymentLinkStatus | null;
  },
  paidAmount: Money,
): PaymentConfirmation {
  const plan = planStatusChange(current.status, "confirmed", { paidAmount });
  if (!plan.ok) {
    throw new DomainError("INVALID_STATUS_TRANSITION", `Ödeme onaylanamaz: ${plan.reason}`);
  }
  return {
    status: "confirmed",
    paidAmount,
    paymentLinkStatus: current.paymentLinkStatus === null ? null : "paid",
  };
}

export const DEFAULT_COMMISSION_PERCENT = 20;

/**
 * Komisyon: rezervasyon anındaki villa komisyon oranı × genel toplam (TRY).
 * Oran tanımsız veya 0–100 dışındaysa %20. Sonuç snapshot olarak saklanır.
 */
export function commissionFor(totalTry: Money, villaRatePercent: number | null | undefined): Money {
  const valid =
    typeof villaRatePercent === "number" &&
    Number.isFinite(villaRatePercent) &&
    villaRatePercent >= 0 &&
    villaRatePercent <= 100;
  const rate = percentToBasisPoints(valid ? villaRatePercent : DEFAULT_COMMISSION_PERCENT);
  return totalTry.amount > 0
    ? percentOf(totalTry, rate)
    : { amount: 0, currency: totalTry.currency };
}
