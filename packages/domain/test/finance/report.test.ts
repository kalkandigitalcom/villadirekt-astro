import { describe, expect, it } from "vitest";
import { financeKpis, financeRangeStart } from "../../src/index.ts";

describe("finans göstergeleri (eski sistemle aynı)", () => {
  it("satış ve komisyon yalnız onaylılardan; bekleyen yalnız sayılır; ret/iptal hiç sayılmaz", () => {
    expect(
      financeKpis([
        { status: "confirmed", totalMinor: 1_000_000, commissionMinor: 200_000 },
        { status: "confirmed", totalMinor: 500_050, commissionMinor: null },
        { status: "pending", totalMinor: 9_999_999, commissionMinor: 1_999_999 },
        { status: "cancelled", totalMinor: 7_777_777, commissionMinor: 777_777 },
        { status: "rejected", totalMinor: 1, commissionMinor: 1 },
      ]),
    ).toEqual({
      totalSalesMinor: 1_500_050,
      totalCommissionMinor: 200_000,
      confirmedCount: 2,
      pendingCount: 1,
    });
    expect(financeKpis([])).toEqual({
      totalSalesMinor: 0,
      totalCommissionMinor: 0,
      confirmedCount: 0,
      pendingCount: 0,
    });
  });

  it("aralık başlangıcı: 7 gün / 30 gün / 1 yıl; tümü sınırsız", () => {
    const now = new Date("2026-11-22T12:00:00Z");
    expect(financeRangeStart("7d", now)?.toISOString()).toBe("2026-11-15T12:00:00.000Z");
    expect(financeRangeStart("30d", now)?.toISOString()).toBe("2026-10-23T12:00:00.000Z");
    expect(financeRangeStart("1y", now)?.toISOString()).toBe("2025-11-22T12:00:00.000Z");
    expect(financeRangeStart("all", now)).toBeNull();
  });
});
