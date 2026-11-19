import { describe, expect, it } from "vitest";
import { exchangeRates } from "../../src/money/index.ts";
import {
  applyDiscount,
  isDayClosedForPrice,
  isNightPriced,
  isStayPriceSelectable,
  startingPrice,
  unpricedNights,
  validatePeriods,
  type DiscountRule,
  type PriceRule,
} from "../../src/pricing/index.ts";
import { d, m, r } from "../helpers.ts";

const rates = exchangeRates({ USD: "30", EUR: "33" });
const price = (
  start: string,
  end: string,
  nightly: string | number,
  cur: "TRY" | "EUR" | "USD" = "TRY",
): PriceRule => ({
  period: r(start, end),
  nightly: m(nightly, cur),
});

describe("gece fiyat kapsaması (indirim öncesi fiyata bakılır)", () => {
  // 1–31 Ekim (31 Ekim dahil) 10.000; 1 Kasım fiyatsız; 2 Kasım’dan itibaren 12.000
  const prices = [
    price("2026-10-01", "2026-11-01", 10000),
    price("2026-11-02", "2026-12-01", 12000),
  ];

  it("dönemin son günü fiyatlı, boşluk günü fiyatsız", () => {
    expect(isNightPriced(d("2026-10-31"), prices)).toBe(true);
    expect(isNightPriced(d("2026-11-01"), prices)).toBe(false);
    expect(isDayClosedForPrice(d("2026-11-01"), prices)).toBe(true);
  });

  it("fiyatı 0 olan kural fiyatsızdır; boş liste fiyatsızdır", () => {
    expect(isNightPriced(d("2026-10-05"), [price("2026-10-01", "2026-10-10", 0)])).toBe(false);
    expect(isNightPriced(d("2026-10-05"), [])).toBe(false);
  });

  it("fiyatsız geceleri listeler; çıkış günü gece sayılmaz", () => {
    expect(unpricedNights(r("2026-10-28", "2026-11-03"), prices)).toEqual(["2026-11-01"]);
    expect(unpricedNights(r("2026-10-28", "2026-11-01"), prices)).toEqual([]);
  });

  it("muaf geceler kontrol dışı (admin kendi rezervasyonunu düzenlerken)", () => {
    const exempt = (n: string) => n === "2026-11-01";
    expect(unpricedNights(r("2026-10-28", "2026-11-03"), prices, { isExempt: exempt })).toEqual([]);
  });
});

describe("seçilebilirlik: çıkış gününün kendi gecesi de fiyatlı olmalı", () => {
  // Referans örnek: 30 Kas fiyatlı, 1 Ara fiyatsız, 2 Ara fiyatlı
  const prices = [
    price("2026-11-01", "2026-12-01", 10000),
    price("2026-12-02", "2027-01-01", 10000),
  ];

  it("30 Kas → 1 Ara, 1 Ara → 2 Ara, 30 Kas → 2 Ara hepsi reddedilir", () => {
    expect(isStayPriceSelectable(r("2026-11-30", "2026-12-01"), prices)).toBe(false);
    expect(isStayPriceSelectable(r("2026-12-01", "2026-12-02"), prices)).toBe(false);
    expect(isStayPriceSelectable(r("2026-11-30", "2026-12-02"), prices)).toBe(false);
  });

  it("tamamen fiyatlı aralık geçerli", () => {
    expect(isStayPriceSelectable(r("2026-11-20", "2026-11-30"), prices)).toBe(true);
  });

  it("sezon sonrası ilk gün çıkış olarak da geçersiz", () => {
    const season = [price("2026-10-01", "2026-11-01", 10000)];
    expect(isStayPriceSelectable(r("2026-10-25", "2026-11-01"), season)).toBe(false);
    expect(isStayPriceSelectable(r("2026-10-25", "2026-10-31"), season)).toBe(true);
  });

  it("muaf çıkış günü kontrol dışı", () => {
    const season = [price("2026-10-01", "2026-11-01", 10000)];
    expect(
      isStayPriceSelectable(r("2026-10-25", "2026-11-01"), season, {
        isExempt: (n) => n === "2026-11-01",
      }),
    ).toBe(true);
  });
});

describe("indirim uygulama", () => {
  const percent = (bp: number): DiscountRule => ({
    period: r("2026-10-01", "2026-10-11"),
    kind: "percent",
    basisPoints: bp,
  });
  const fixed = (v: string | number, cur: "TRY" | "EUR" = "TRY"): DiscountRule => ({
    period: r("2026-10-01", "2026-10-11"),
    kind: "fixed",
    nightly: m(v, cur),
  });

  it("indirim yoksa fiyat aynen", () => {
    expect(applyDiscount(m(10000), null, rates)).toEqual(m(10000));
  });

  it("%20: 10.000 → 8.000; 12.000 → 9.600", () => {
    expect(applyDiscount(m(10000), percent(2000), rates)).toEqual(m(8000));
    expect(applyDiscount(m(12000), percent(2000), rates)).toEqual(m(9600));
  });

  it("%100 indirim → 0 (meşru)", () => {
    expect(applyDiscount(m(10000), percent(10000), rates)).toEqual(m(0));
  });

  it("özel fiyat normalden düşülmez, gecenin fiyatı olur: 10.000 → 1.000", () => {
    expect(applyDiscount(m(10000), fixed(1000), rates)).toEqual(m(1000));
  });

  it("özel fiyat normalden yüksek olabilir: 4.000 → 5.000", () => {
    expect(applyDiscount(m(4000), fixed(5000), rates)).toEqual(m(5000));
  });

  it("farklı para birimindeki özel fiyat gecenin para birimine çevrilir", () => {
    // 100 EUR özel fiyat, TRY fiyatlı gece → 3.300 TRY
    expect(applyDiscount(m(10000), fixed(100, "EUR"), rates)).toEqual(m(3300));
  });

  it("negatif özel fiyat 0'a sabitlenir; fiyatsız geceye indirim uygulanmaz", () => {
    expect(applyDiscount(m(10000), fixed(-5), rates)).toEqual(m(0));
    expect(applyDiscount(m(0), percent(2000), rates)).toEqual(m(0));
  });
});

describe("dönem çakışması doğrulaması", () => {
  it("çakışan fiyat dönemlerini reddeder, uç uca olanları kabul eder", () => {
    expect(
      validatePeriods([price("2026-10-01", "2026-10-10", 1), price("2026-10-10", "2026-10-20", 1)]),
    ).toEqual({ ok: true });
    const result = validatePeriods([
      price("2026-10-01", "2026-10-11", 1),
      price("2026-10-10", "2026-10-20", 2),
    ]);
    expect(result.ok).toBe(false);
  });
});

describe("başlangıç fiyatı", () => {
  it("pozitif en düşük gecelik fiyat, kendi para biriminde", () => {
    const prices = [
      price("2026-06-01", "2026-07-01", 15000),
      price("2026-07-01", "2026-09-01", 0),
      price("2026-09-01", "2026-10-01", 9000),
    ];
    expect(startingPrice(prices, rates)).toEqual(m(9000));
  });

  it("farklı para birimleri TRY karşılığıyla karşılaştırılır", () => {
    // 250 EUR = 8.250 TRY < 9.000 TRY
    const prices = [
      price("2026-06-01", "2026-07-01", 9000),
      price("2026-07-01", "2026-08-01", 250, "EUR"),
    ];
    expect(startingPrice(prices, rates)).toEqual(m(250, "EUR"));
  });

  it("geçmişte kalmış dönemler istenirse dışlanır", () => {
    const prices = [
      price("2026-01-01", "2026-02-01", 1000),
      price("2026-06-01", "2026-07-01", 9000),
    ];
    expect(startingPrice(prices, rates, d("2026-03-01"))).toEqual(m(9000));
    expect(startingPrice(prices, rates, d("2026-01-31"))).toEqual(m(1000));
  });

  it("hiç fiyat yoksa null", () => {
    expect(startingPrice([], rates)).toBeNull();
  });
});
