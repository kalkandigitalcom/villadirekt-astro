import { describe, expect, it } from "vitest";
import { paymentPlan, resolvePrepaymentRate } from "../../src/pricing/index.ts";
import { m } from "../helpers.ts";

describe("ön ödeme oranı önceliği", () => {
  it("villa oranı → site ayarı → %20", () => {
    expect(resolvePrepaymentRate(30, 25)).toBe(3000);
    expect(resolvePrepaymentRate(null, 25)).toBe(2500);
    expect(resolvePrepaymentRate(undefined, undefined)).toBe(2000);
  });

  it("geçersiz değerler bir sonraki kaynağa düşer", () => {
    expect(resolvePrepaymentRate(0, 25)).toBe(2500);
    expect(resolvePrepaymentRate(150, Number.NaN)).toBe(2000);
    expect(resolvePrepaymentRate(12.5, null)).toBe(1250);
  });
});

describe("ödeme planı", () => {
  it("ön ödeme konaklama üzerinden hesaplanır (temizlik ve ısıtma hariç)", () => {
    // konaklama 20.000, temizlik 3.500, toplam 23.500 → %20 = 4.000
    const plan = paymentPlan({
      accommodation: m(20000),
      total: m(23500),
      prepaymentRate: 2000,
      preference: "prepayment",
    });
    expect(plan.prepayment).toEqual(m(4000));
    expect(plan.payNow).toEqual(m(4000));
    expect(plan.remainingOnArrival).toEqual(m(19500));
  });

  it("ön ödeme tam birime yuvarlanır: 61.728 × %20 = 12.345,60 → 12.346", () => {
    const plan = paymentPlan({
      accommodation: m(61728),
      total: m(61728),
      prepaymentRate: 2000,
      preference: "prepayment",
    });
    expect(plan.prepayment).toEqual(m(12346));
  });

  it("tam ödemede şimdi ödenecek = toplam, kalan 0", () => {
    const plan = paymentPlan({
      accommodation: m(20000),
      total: m(23500),
      prepaymentRate: 2000,
      preference: "full_payment",
    });
    expect(plan.payNow).toEqual(m(23500));
    expect(plan.remainingOnArrival).toEqual(m(0));
    expect(plan.prepayment).toEqual(m(4000));
  });
});
