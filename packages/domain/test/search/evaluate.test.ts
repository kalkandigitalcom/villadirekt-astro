import { describe, expect, it } from "vitest";
import {
  calendarDate,
  compareSearchResults,
  dateRange,
  evaluateSearchCandidate,
  exchangeRates,
  money,
  type Block,
  type SearchCandidate,
  type SearchCriteria,
  type SearchSort,
} from "../../src/index.ts";

const d = calendarDate;
const r = (a: string, b: string) => dateRange(d(a), d(b));
const ctx = {
  today: d("2027-05-01"),
  rates: exchangeRates({ EUR: "40" }),
  orphanRuleEnabled: true,
};
const none: SearchCriteria = {
  stay: null,
  guests: null,
  bedrooms: null,
  priceMin: null,
  priceMax: null,
};

function villa(over: Partial<SearchCandidate> = {}): SearchCandidate {
  return {
    id: "v1",
    sortOrder: 0,
    maxGuests: 6,
    bedrooms: 3,
    minimumStayNights: 3,
    pricing: {
      // Haziran 100 EUR, Temmuz 150 EUR; geçmiş dönem (Nisan) 50 EUR başlangıç fiyatına girmez
      prices: [
        { period: r("2027-04-01", "2027-05-01"), nightly: money(5000, "EUR") },
        { period: r("2027-06-01", "2027-07-01"), nightly: money(10000, "EUR") },
        { period: r("2027-07-01", "2027-08-01"), nightly: money(15000, "EUR") },
      ],
      discounts: [],
      cleaning: { fee: money(200000, "TRY"), waivedFromNights: 7 },
      poolHeating: null,
    },
    blocks: [],
    ...over,
  };
}
const block = (a: string, b: string): Block => ({
  id: `${a}`,
  kind: "reservation",
  period: r(a, b),
});

describe("villa araması — değerlendirme", () => {
  it("tarih yok: geçerli en düşük gecelik fiyat TRY'ye çevrilir (geçmiş dönem sayılmaz)", () => {
    const e = evaluateSearchCandidate(villa(), none, ctx);
    expect(e).toMatchObject({ match: true, stayPrice: null, nightlyTry: 400000 });
    if (e.match) expect(e.fromNightly).toEqual(money(400000, "TRY"));
  });

  it("kişi ve yatak odası alt sınırı; kapasitesi bilinmeyen villa uymaz", () => {
    expect(evaluateSearchCandidate(villa(), { ...none, guests: 7 }, ctx)).toEqual({
      match: false,
      reason: "GUESTS",
    });
    expect(evaluateSearchCandidate(villa(), { ...none, guests: 6 }, ctx).match).toBe(true);
    expect(
      evaluateSearchCandidate(villa({ maxGuests: null }), { ...none, guests: 1 }, ctx).match,
    ).toBe(false);
    expect(evaluateSearchCandidate(villa(), { ...none, bedrooms: 4 }, ctx)).toEqual({
      match: false,
      reason: "BEDROOMS",
    });
  });

  it("tarih: dolu takvim, minimum konaklama ve kısa boşluk kuralı rezervasyonla aynı", () => {
    const stay = { ...none, stay: r("2027-06-10", "2027-06-15") };
    expect(
      evaluateSearchCandidate(villa({ blocks: [block("2027-06-12", "2027-06-20")] }), stay, ctx),
    ).toEqual({
      match: false,
      reason: "UNAVAILABLE",
    });
    // Uç uca blok çakışma değildir
    expect(
      evaluateSearchCandidate(villa({ blocks: [block("2027-06-15", "2027-06-20")] }), stay, ctx)
        .match,
    ).toBe(true);
    expect(
      evaluateSearchCandidate(villa(), { ...none, stay: r("2027-06-10", "2027-06-12") }, ctx),
    ).toEqual({
      match: false,
      reason: "STAY_RULES",
    });
    // Arkasında 1 gecelik kiralanamaz boşluk bırakıyor (minimum 3)
    expect(
      evaluateSearchCandidate(villa({ blocks: [block("2027-06-16", "2027-06-20")] }), stay, ctx),
    ).toEqual({ match: false, reason: "STAY_RULES" });
  });

  it("tarih: fiyatı olmayan gece varsa listelenmez (fail-closed)", () => {
    expect(
      evaluateSearchCandidate(villa(), { ...none, stay: r("2027-08-30", "2027-09-04") }, ctx),
    ).toEqual({
      match: false,
      reason: "UNPRICED",
    });
  });

  it("tarih: konaklama + temizlik toplamı ve gece ortalaması; dönem geçişi", () => {
    const e = evaluateSearchCandidate(
      villa(),
      { ...none, stay: r("2027-06-29", "2027-07-03") },
      ctx,
    );
    // 2 gece × 4.000 + 2 gece × 6.000 = 20.000 TL; temizlik 2.000 TL (7 geceden azı)
    expect(e).toMatchObject({
      match: true,
      nightlyTry: 500000,
      stayPrice: {
        nights: 4,
        accommodation: money(2000000, "TRY"),
        cleaning: money(200000, "TRY"),
        total: money(2200000, "TRY"),
        totalBeforeDiscount: money(2200000, "TRY"),
        nightlyAverage: money(500000, "TRY"),
      },
    });
  });

  it("fiyat aralığı gecelik TRY ile; fiyatı bilinmeyen villa fiyat filtresine uymaz", () => {
    expect(evaluateSearchCandidate(villa(), { ...none, priceMax: 399999 }, ctx)).toEqual({
      match: false,
      reason: "PRICE_RANGE",
    });
    expect(
      evaluateSearchCandidate(villa(), { ...none, priceMin: 400000, priceMax: 400000 }, ctx).match,
    ).toBe(true);
    const unpriced = villa({ pricing: { ...villa().pricing, prices: [] } });
    expect(evaluateSearchCandidate(unpriced, none, ctx)).toMatchObject({
      match: true,
      fromNightly: null,
      nightlyTry: null,
    });
    expect(evaluateSearchCandidate(unpriced, { ...none, priceMin: 1 }, ctx).match).toBe(false);
  });

  it("kuru tanımsız para birimi tahmin edilmez: o fiyat yok sayılır", () => {
    const usd = villa({
      pricing: {
        ...villa().pricing,
        prices: [{ period: r("2027-06-01", "2027-07-01"), nightly: money(10000, "USD") }],
      },
    });
    expect(evaluateSearchCandidate(usd, none, ctx)).toMatchObject({
      match: true,
      fromNightly: null,
    });
    expect(
      evaluateSearchCandidate(usd, { ...none, stay: r("2027-06-10", "2027-06-15") }, ctx),
    ).toEqual({
      match: false,
      reason: "UNPRICED",
    });
  });
});

describe("villa araması — sıralama", () => {
  const rows = [
    { id: "a", sortOrder: 2, maxGuests: 4, nightlyTry: 300 },
    { id: "b", sortOrder: 1, maxGuests: 8, nightlyTry: null },
    { id: "c", sortOrder: 3, maxGuests: 8, nightlyTry: 100 },
    { id: "d", sortOrder: 0, maxGuests: 2, nightlyTry: 300 },
  ];
  const order = (s: SearchSort) =>
    [...rows].sort((x, y) => compareSearchResults(s, x, y)).map((x) => x.id);
  it("önerilen = yönetici sırası; fiyat sıralamasında fiyatsızlar sonda; eşitlikte yönetici sırası", () => {
    expect(order("recommended")).toEqual(["d", "b", "a", "c"]);
    expect(order("price_asc")).toEqual(["c", "d", "a", "b"]);
    expect(order("price_desc")).toEqual(["d", "a", "c", "b"]);
    expect(order("capacity_desc")).toEqual(["b", "c", "a", "d"]);
    expect(order("capacity_asc")).toEqual(["d", "a", "b", "c"]);
  });

  it("tarihli aramada fiyat anahtarı konaklama toplamı (temizlik dahil); kapasitesi bilinmeyen sonda", () => {
    const withTotals = [
      { id: "x", sortOrder: 0, maxGuests: null, nightlyTry: 100, stayTotalTry: 900 },
      { id: "y", sortOrder: 1, maxGuests: 4, nightlyTry: 200, stayTotalTry: 500 },
    ];
    const by = (s: SearchSort) =>
      [...withTotals].sort((p, q) => compareSearchResults(s, p, q)).map((p) => p.id);
    expect(by("price_asc")).toEqual(["y", "x"]);
    expect(by("capacity_asc")).toEqual(["y", "x"]);
    expect(by("capacity_desc")).toEqual(["y", "x"]);
  });
});
