import type { Money } from "../money/money.ts";

export const RESERVATION_STATUSES = ["pending", "confirmed", "rejected", "cancelled"] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export function isReservationStatus(value: unknown): value is ReservationStatus {
  return typeof value === "string" && (RESERVATION_STATUSES as readonly string[]).includes(value);
}

/**
 * Takvimi kapatan durumlar: yalnız onaylı. Bekleyen talep takvimi kapatmaz (aynı tarihlere başka talep gelebilir)
 * ama dolu tarihe giremez; onaylanınca çakışan bekleyenler reddedilir.
 */
export const CALENDAR_BLOCKING_STATUSES: readonly ReservationStatus[] = ["confirmed"];

/** Aktif (takvimde görünen) durumlar: bekleyen + onaylı. */
export const ACTIVE_RESERVATION_STATUSES: readonly ReservationStatus[] = ["pending", "confirmed"];

export function blocksCalendar(status: ReservationStatus): boolean {
  return CALENDAR_BLOCKING_STATUSES.includes(status);
}

/** Onay kuralı: alınan tutar > 0 olmadan rezervasyon onaylanamaz. */
export function canConfirm(paidAmount: Money | null): boolean {
  return paidAmount !== null && paidAmount.amount > 0;
}

/**
 * İzin verilen durum geçişleri:
 *   pending   → confirmed (ödeme alınmışsa) | rejected | cancelled
 *   confirmed → cancelled
 *   rejected  → pending   (yeniden açma; takvim boşsa)
 *   cancelled → pending   (yeniden açma; takvim boşsa)
 * Reddedilen/iptal edilen rezervasyon doğrudan onaylanamaz; önce yeniden açılır.
 */
const TRANSITIONS: Readonly<Record<ReservationStatus, readonly ReservationStatus[]>> = {
  pending: ["confirmed", "rejected", "cancelled"],
  confirmed: ["cancelled"],
  rejected: ["pending"],
  cancelled: ["pending"],
};

export type StatusChangeRejection = "NO_CHANGE" | "NOT_ALLOWED" | "PAYMENT_REQUIRED";

export type StatusChangePlan =
  | {
      readonly ok: true;
      readonly from: ReservationStatus;
      readonly to: ReservationStatus;
      /** Geçişten sonra rezervasyonun takvim bloğu olmalı mı? */
      readonly blocksCalendar: boolean;
      /**
       * Servis aynı transaction'da müsaitlik kontrolü yapmalı: onay (takvim kapanır) veya yeniden açma (bekleyen
       * talep dolu tarihe giremez).
       */
      readonly requiresAvailabilityCheck: boolean;
      /** Onay geçişi (onay maili / voucher tetikler). */
      readonly isConfirmation: boolean;
    }
  | { readonly ok: false; readonly reason: StatusChangeRejection };

export function planStatusChange(
  from: ReservationStatus,
  to: ReservationStatus,
  context: { readonly paidAmount: Money | null },
): StatusChangePlan {
  if (from === to) return { ok: false, reason: "NO_CHANGE" };
  if (!TRANSITIONS[from].includes(to)) return { ok: false, reason: "NOT_ALLOWED" };
  if (to === "confirmed" && !canConfirm(context.paidAmount)) {
    return { ok: false, reason: "PAYMENT_REQUIRED" };
  }
  return {
    ok: true,
    from,
    to,
    blocksCalendar: blocksCalendar(to),
    requiresAvailabilityCheck:
      (!blocksCalendar(from) && blocksCalendar(to)) ||
      (!ACTIVE_RESERVATION_STATUSES.includes(from) && ACTIVE_RESERVATION_STATUSES.includes(to)),
    isConfirmation: to === "confirmed",
  };
}
