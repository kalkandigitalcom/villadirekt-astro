import { describe, expect, it } from "vitest";
import {
  isExpiredRequest,
  planExpiryExtension,
  publicRequestExpiry,
  type ExpiryCandidate,
} from "../../src/index.ts";

const created = new Date("2027-01-01T10:00:00Z");
const base: ExpiryCandidate = {
  source: "public",
  status: "pending",
  paidMinor: 0,
  expiresAt: publicRequestExpiry(created),
};
const at = (h: number) => new Date(created.getTime() + h * 3_600_000);

describe("KRR-22 bekleyen public talep süresi", () => {
  it("son tarih oluşturma + 48 saat", () => {
    expect(publicRequestExpiry(created).toISOString()).toBe("2027-01-03T10:00:00.000Z");
  });

  it("48. saatte dolar, öncesinde dolmaz", () => {
    expect(isExpiredRequest(base, at(47.99))).toBe(false);
    expect(isExpiredRequest(base, at(48))).toBe(true);
  });

  it("admin kaydı, ödemesi alınmış, onaylı/reddedilmiş/iptal veya süresiz talep etkilenmez", () => {
    const now = at(100);
    expect(isExpiredRequest({ ...base, source: "admin" }, now)).toBe(false);
    expect(isExpiredRequest({ ...base, paidMinor: 1 }, now)).toBe(false);
    for (const status of ["confirmed", "rejected", "cancelled"] as const)
      expect(isExpiredRequest({ ...base, status }, now)).toBe(false);
    expect(isExpiredRequest({ ...base, expiresAt: null }, now)).toBe(false);
  });

  it("uzatma: yalnız ileri tarih, geçmiş değil, ≤ 30 gün, yalnız süresi işleyen talep", () => {
    const now = at(10);
    expect(planExpiryExtension(base, at(72), now)).toEqual({ ok: true });
    expect(planExpiryExtension(base, at(40), now)).toEqual({ ok: false, reason: "NOT_LATER" });
    expect(planExpiryExtension(base, at(5), now)).toEqual({ ok: false, reason: "IN_PAST" });
    expect(planExpiryExtension(base, at(10 + 31 * 24), now)).toEqual({
      ok: false,
      reason: "TOO_FAR",
    });
    expect(planExpiryExtension({ ...base, paidMinor: 5 }, at(72), now)).toEqual({
      ok: false,
      reason: "NOT_EXTENDABLE",
    });
    expect(planExpiryExtension({ ...base, source: "admin", expiresAt: null }, at(72), now)).toEqual(
      {
        ok: false,
        reason: "NOT_EXTENDABLE",
      },
    );
  });
});
