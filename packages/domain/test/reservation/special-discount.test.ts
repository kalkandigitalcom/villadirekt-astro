import { describe, expect, it } from "vitest";
import {
  applySpecialDiscount,
  specialDiscountIssues,
  specialDiscountLimits,
} from "../../src/index.ts";

/* Rezervasyona özel indirim: emlak sahibi kapıda ödemeden, firma ön ödemeden düşer. */
const base = {
  totalTryMinor: 10_000_000, // 100.000 TL = 95.000 konaklama + 5.000 temizlik
  cleaningTryMinor: 500_000,
  poolHeatingTryMinor: 0,
  prepaymentTryMinor: 3_000_000,
  remainingTryMinor: 7_000_000,
  commissionTryMinor: 2_000_000,
};

describe("rezervasyona özel indirim", () => {
  it("indirim yoksa tutarlar aynı kalır", () => {
    expect(applySpecialDiscount(base, { ownerTryMinor: 0, companyTryMinor: 0 })).toEqual({
      totalTryMinor: 10_000_000,
      prepaymentTryMinor: 3_000_000,
      remainingTryMinor: 7_000_000,
      commissionTryMinor: 2_000_000,
    });
  });

  it("emlak sahibi indirimi kapıda ödemeden düşer; ön ödeme ve komisyon sabit", () => {
    expect(applySpecialDiscount(base, { ownerTryMinor: 1_000_000, companyTryMinor: 0 })).toEqual({
      totalTryMinor: 9_000_000,
      prepaymentTryMinor: 3_000_000,
      remainingTryMinor: 6_000_000,
      commissionTryMinor: 2_000_000,
    });
  });

  it("firma indirimi ön ödemeden ve komisyondan düşer; kapıda ödeme sabit", () => {
    expect(applySpecialDiscount(base, { ownerTryMinor: 0, companyTryMinor: 500_000 })).toEqual({
      totalTryMinor: 9_500_000,
      prepaymentTryMinor: 2_500_000,
      remainingTryMinor: 7_000_000,
      commissionTryMinor: 1_500_000,
    });
  });

  it("ikisi birden", () => {
    expect(
      applySpecialDiscount(base, { ownerTryMinor: 1_000_000, companyTryMinor: 500_000 }),
    ).toMatchObject({
      totalTryMinor: 8_500_000,
      prepaymentTryMinor: 2_500_000,
      remainingTryMinor: 6_000_000,
    });
  });

  it("sınırlar: emlak sahibi ≤ kapıda ödeme (temizlik hariç), firma ≤ ön ödeme", () => {
    expect(specialDiscountLimits(base)).toEqual({ owner: 7_000_000, company: 3_000_000 });
    // Kapıda ödeme temizlik hariç tutardan büyükse sınır temizlik hariç tutardır
    expect(
      specialDiscountLimits({ ...base, prepaymentTryMinor: 0, remainingTryMinor: 10_000_000 })
        .owner,
    ).toBe(9_500_000);
    expect(
      specialDiscountIssues(base, { ownerTryMinor: 7_000_001, companyTryMinor: 3_000_001 }).map(
        (i) => i.path,
      ),
    ).toEqual(["specialDiscount.owner", "specialDiscount.company"]);
    expect(() =>
      applySpecialDiscount(base, { ownerTryMinor: 0, companyTryMinor: 3_000_001 }),
    ).toThrow();
  });

  it("tamamı ödemede kapıda ödeme yok: emlak sahibi indirimi uygulanamaz", () => {
    const full = { ...base, prepaymentTryMinor: 10_000_000, remainingTryMinor: 0 };
    expect(specialDiscountIssues(full, { ownerTryMinor: 1, companyTryMinor: 0 })[0]?.message).toBe(
      "Kapıda ödeme olmadığı için emlak sahibi indirimi uygulanamaz",
    );
    expect(specialDiscountIssues(full, { ownerTryMinor: 0, companyTryMinor: 1_000_000 })).toEqual(
      [],
    );
  });

  it("negatif tutar reddedilir", () => {
    expect(specialDiscountIssues(base, { ownerTryMinor: -1, companyTryMinor: 0 })).toHaveLength(1);
  });
});
