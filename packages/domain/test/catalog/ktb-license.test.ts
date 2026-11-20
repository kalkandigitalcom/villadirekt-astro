import { describe, expect, it } from "vitest";
import type { emptyLicenseState } from "../../src/index.ts";
import { applyLicenseCheck } from "../../src/index.ts";

const t = (n: number) => new Date(Date.UTC(2027, 0, n));
const check = (
  prev: ReturnType<typeof emptyLicenseState> | null,
  result: "VALID" | "NOT_FOUND" | "INVALID" | "CHECK_FAILED",
  n: number,
  doc = "07-6195",
) =>
  applyLicenseCheck(prev, { documentNumber: doc, result, reasonCode: null, checkedAt: t(n) }).next;

describe("KTB belge durum makinesi", () => {
  it("ilk VALID: durum, ilk/son geçerli zaman; inceleme yok", () => {
    const s = check(null, "VALID", 1);
    expect([s.currentStatus, s.previousStatus, s.reviewState]).toEqual(["VALID", null, "ok"]);
    expect(s.firstValidAt).toEqual(t(1));
  });

  it("CHECK_FAILED durumu ve incelemeyi değiştirmez, yalnız hata sayacı artar", () => {
    const v = check(null, "VALID", 1);
    const f = check(check(v, "CHECK_FAILED", 2), "CHECK_FAILED", 3);
    expect([f.currentStatus, f.reviewState, f.consecutiveFailures, f.lastSuccessAt]).toEqual([
      "VALID",
      "ok",
      2,
      t(1),
    ]);
    expect(check(f, "VALID", 4).consecutiveFailures).toBe(0);
  });

  it("VALID → NOT_FOUND: önceden geçerliydi incelemesi; ardışık sayaç", () => {
    const n1 = check(check(null, "VALID", 1), "NOT_FOUND", 2);
    expect([n1.currentStatus, n1.previousStatus, n1.reviewReason, n1.consecutiveNotFound]).toEqual([
      "NOT_FOUND",
      "VALID",
      "not_found_after_valid",
      1,
    ]);
    expect(check(n1, "NOT_FOUND", 3).consecutiveNotFound).toBe(2);
    expect(check(null, "NOT_FOUND", 1).reviewReason).toBe("not_found");
  });

  it("tekrar VALID incelemeyi kapatır; belge numarası değişince durum sıfırdan başlar", () => {
    const back = check(check(check(null, "VALID", 1), "INVALID", 2), "VALID", 3);
    expect([back.reviewState, back.previousStatus, back.firstValidAt]).toEqual([
      "ok",
      "INVALID",
      t(1),
    ]);
    const other = check(back, "NOT_FOUND", 4, "07-9999");
    expect([other.previousStatus, other.firstValidAt, other.reviewReason]).toEqual([
      null,
      null,
      "not_found",
    ]);
  });
});
