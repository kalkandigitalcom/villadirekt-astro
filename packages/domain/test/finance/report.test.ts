import { describe, expect, it } from "vitest";
import {
  financeByVilla,
  financeKpis,
  financeRangeStart,
  financeTimeline,
} from "../../src/index.ts";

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

describe("finans kırılımları", () => {
  const row = (
    villaId: string,
    at: string,
    totalMinor: number,
    commissionMinor: number | null,
    status = "confirmed",
  ) => ({ villaId, createdAt: new Date(at), totalMinor, commissionMinor, status });
  const now = new Date("2026-11-22T12:00:00Z");

  it("villa: yalnız onaylılar, en çok komisyon getiren üstte", () => {
    expect(
      financeByVilla([
        row("a", "2026-11-20T10:00:00Z", 1000, 200),
        row("b", "2026-11-20T10:00:00Z", 1500, 300),
        row("a", "2026-11-21T10:00:00Z", 1000, 250),
        row("c", "2026-11-21T10:00:00Z", 9000, 900, "pending"),
      ]),
    ).toEqual([
      { villaId: "a", count: 2, salesMinor: 2000, commissionMinor: 450 },
      { villaId: "b", count: 1, salesMinor: 1500, commissionMinor: 300 },
    ]);
  });

  it("zaman: günler iş saat dilimine göre, boş günler sıfır; toplam göstergeyle aynı", () => {
    const rows = [
      row("a", "2026-11-20T21:30:00Z", 1000, null), // Türkiye'de 21 Kasım
      row("a", "2026-11-15T12:00:00Z", 500, 50),
      row("a", "2026-11-22T11:00:00Z", 70, 7, "pending"),
    ];
    const t = financeTimeline(rows, "7d", now);
    expect(t).toHaveLength(8);
    expect(t[0]).toEqual({ key: "2026-11-15", count: 1, salesMinor: 500, commissionMinor: 50 });
    expect(t.find((x) => x.key === "2026-11-21")?.salesMinor).toBe(1000);
    expect(t.at(-1)).toMatchObject({ key: "2026-11-22", count: 0 });
    expect(t.reduce((n, x) => n + x.salesMinor, 0)).toBe(financeKpis(rows).totalSalesMinor);
  });

  it("1 yıl ve tümü ay ay; tümü ilk onaylı kayıttan başlar", () => {
    expect(financeTimeline([], "1y", now).map((x) => x.key)).toHaveLength(13);
    expect(financeTimeline([], "all", now).map((x) => x.key)).toEqual(["2026-11"]);
    expect(
      financeTimeline([row("a", "2026-08-31T22:00:00Z", 1, 1)], "all", now).map((x) => x.key),
    ).toEqual(["2026-09", "2026-10", "2026-11"]);
  });
});
