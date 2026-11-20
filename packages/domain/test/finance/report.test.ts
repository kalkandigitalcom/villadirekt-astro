import { describe, expect, it } from "vitest";
import { financeReport, type FinanceRow } from "../../src/index.ts";

const row = (o: Partial<FinanceRow>): FinanceRow => ({
  villaId: "v1",
  checkIn: "2027-06-01",
  status: "confirmed",
  totalMinor: 100_000,
  paidMinor: 20_000,
  commissionMinor: 20_000,
  depositReceivedMinor: 0,
  depositReturnedMinor: 0,
  depositWithheldMinor: 0,
  nights: 3,
  ...o,
});

describe("finans raporu", () => {
  it("onaylı: brüt, komisyon, sahip payı, tahsil, açık bakiye, fazla ödeme (kuruş)", () => {
    const r = financeReport([
      row({}),
      row({
        villaId: "v2",
        checkIn: "2027-07-10",
        totalMinor: 50_001,
        paidMinor: 60_000,
        commissionMinor: 10_000,
        nights: 2,
      }),
    ]);
    expect(r.totals).toEqual({
      reservations: 2,
      nights: 5,
      grossMinor: 150_001,
      commissionMinor: 30_000,
      ownerShareMinor: 120_001,
      collectedMinor: 80_000,
      outstandingMinor: 80_000,
      overpaidMinor: 9_999,
      cancelledRetainedMinor: 0,
      depositHeldMinor: 0,
    });
    expect(Object.keys(r.byMonth).sort()).toEqual(["2027-06", "2027-07"]);
    expect(r.byVilla["v2"]?.grossMinor).toBe(50_001);
  });

  it("bekleyen girmez; iptalde yalnız elde kalan tahsilat; depozito bakiyesi", () => {
    const r = financeReport([
      row({ status: "pending", paidMinor: 10_000 }),
      row({ status: "cancelled", paidMinor: 5_000 }),
      row({ status: "cancelled", paidMinor: 0 }),
      row({
        depositReceivedMinor: 50_000,
        depositReturnedMinor: 30_000,
        depositWithheldMinor: 5_000,
      }),
    ]);
    expect(r.totals).toMatchObject({
      reservations: 1,
      grossMinor: 100_000,
      collectedMinor: 25_000,
      cancelledRetainedMinor: 5_000,
      depositHeldMinor: 15_000,
    });
  });

  it("boş liste sıfır toplam", () => {
    expect(financeReport([]).totals.grossMinor).toBe(0);
  });
});
