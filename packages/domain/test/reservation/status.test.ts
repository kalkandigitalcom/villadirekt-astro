import { describe, expect, it } from "vitest";
import {
  RESERVATION_STATUSES,
  blocksCalendar,
  canConfirm,
  isReservationStatus,
  planStatusChange,
  type ReservationStatus,
} from "../../src/reservation/index.ts";
import { m } from "../helpers.ts";

const paid = m(5000);

describe("takvimi kapatan durumlar", () => {
  it("yalnız confirmed kapatır; bekleyen talep takvimi açık bırakır", () => {
    expect(RESERVATION_STATUSES.filter(blocksCalendar)).toEqual(["confirmed"]);
    expect(isReservationStatus("confirmed")).toBe(true);
    expect(isReservationStatus("CONFIRMED")).toBe(false);
  });
});

describe("onay kuralı: ödeme alınmadan onay yok", () => {
  it("alınan tutar > 0 olmalı", () => {
    expect(canConfirm(null)).toBe(false);
    expect(canConfirm(m(0))).toBe(false);
    expect(canConfirm(m("0.01"))).toBe(true);
  });

  it("pending → confirmed ödeme yoksa reddedilir", () => {
    expect(planStatusChange("pending", "confirmed", { paidAmount: null })).toEqual({
      ok: false,
      reason: "PAYMENT_REQUIRED",
    });
    expect(planStatusChange("pending", "confirmed", { paidAmount: paid })).toMatchObject({
      ok: true,
      isConfirmation: true,
      blocksCalendar: true,
      // Bekleyen talep blok tutmaz: onay anında takvim kontrol edilir.
      requiresAvailabilityCheck: true,
    });
  });
});

describe("durum geçişleri", () => {
  const cases: [ReservationStatus, ReservationStatus, boolean][] = [
    ["pending", "rejected", true],
    ["pending", "cancelled", true],
    ["confirmed", "cancelled", true],
    ["confirmed", "pending", false],
    ["confirmed", "rejected", false],
    ["rejected", "pending", true],
    ["cancelled", "pending", true],
    ["rejected", "confirmed", false],
    ["cancelled", "confirmed", false],
    ["rejected", "cancelled", false],
  ];
  it.each(cases)("%s → %s: %s", (from, to, allowed) => {
    expect(planStatusChange(from, to, { paidAmount: paid }).ok).toBe(allowed);
  });

  it("aynı duruma geçiş değişiklik sayılmaz", () => {
    expect(planStatusChange("pending", "pending", { paidAmount: null })).toEqual({
      ok: false,
      reason: "NO_CHANGE",
    });
  });

  it("bekleyenin reddi/iptali kontrol istemez", () => {
    expect(planStatusChange("pending", "rejected", { paidAmount: null })).toMatchObject({
      ok: true,
      blocksCalendar: false,
      requiresAvailabilityCheck: false,
    });
  });

  it("iptal/red takvimi açar", () => {
    expect(planStatusChange("confirmed", "cancelled", { paidAmount: paid })).toMatchObject({
      ok: true,
      blocksCalendar: false,
    });
  });

  it("yeniden açma takvimi kapatmaz ama dolu tarih kontrolü ister", () => {
    expect(planStatusChange("cancelled", "pending", { paidAmount: null })).toMatchObject({
      ok: true,
      blocksCalendar: false,
      requiresAvailabilityCheck: true,
      isConfirmation: false,
    });
  });
});
