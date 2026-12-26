import { describe, expect, it } from "vitest";
import { exchangeRates, type Currency } from "../../src/money/index.ts";
import {
  cleaningFeeFor,
  isPoolHeatingOffered,
  nightlyPriceRanges,
  quoteStay,
  type DiscountRule,
  type PriceRule,
  type QuoteAvailable,
  type VillaPricing,
} from "../../src/pricing/index.ts";
import { m, r } from "../helpers.ts";

const rates = exchangeRates({ USD: "30", EUR: "33" });

const price = (start: string, end: string, nightly: number, cur: Currency = "TRY"): PriceRule => ({
  period: r(start, end),
  nightly: m(nightly, cur),
});
const percentOff = (start: string, end: string, percent: number): DiscountRule => ({
  period: r(start, end),
  kind: "percent",
  basisPoints: percent * 100,
});
const special = (
  start: string,
  end: string,
  nightly: number,
  cur: Currency = "TRY",
): DiscountRule => ({
  period: r(start, end),
  kind: "fixed",
  nightly: m(nightly, cur),
});

const pricing = (over: Partial<VillaPricing> = {}): VillaPricing => ({
  prices: [price("2026-01-01", "2027-01-01", 10000)],
  discounts: [],
  cleaning: null,
  poolHeating: null,
  ...over,
});

function quote(
  start: string,
  end: string,
  p: VillaPricing,
  opts: { currency?: Currency; heat?: boolean } = {},
): QuoteAvailable {
  const q = quoteStay({
    stay: r(start, end),
    pricing: p,
    currency: opts.currency ?? "TRY",
    rates,
    poolHeatingRequested: opts.heat ?? false,
  });
  if (!q.available) throw new Error(`teklif yok: ${q.unpricedNights.join(",")}`);
  return q;
}

describe("temel hesap", () => {
  it("7 gece × 10.000 = 70.000", () => {
    const q = quote("2026-10-05", "2026-10-12", pricing());
    expect(q.nights).toBe(7);
    expect(q.accommodation).toEqual(m(70000));
    expect(q.total).toEqual(m(70000));
    expect(q.discount).toBeNull();
  });

  it("1 gece ve 30 gece doğru çarpılır", () => {
    expect(quote("2026-10-05", "2026-10-06", pricing()).total).toEqual(m(10000));
    expect(quote("2026-10-01", "2026-10-31", pricing()).total).toEqual(m(300000));
  });

  it("sezon geçişi: her gece kendi döneminin fiyatıyla", () => {
    const p = pricing({
      prices: [price("2026-10-01", "2026-10-10", 10000), price("2026-10-10", "2026-11-01", 20000)],
    });
    // 5,6,7,8,9 → 10.000; 10,11,12 → 20.000
    expect(quote("2026-10-05", "2026-10-13", p).accommodation).toEqual(m(110000));
  });

  it("EUR fiyatlı villa, TRY gösterim: 7 × 272,73 EUR değil, toplam bir kez çevrilir", () => {
    const p = pricing({ prices: [price("2026-01-01", "2027-01-01", 273, "EUR")] });
    const q = quote("2026-10-05", "2026-10-12", p);
    expect(q.accommodationOriginal).toEqual([m(1911, "EUR")]);
    expect(q.accommodation).toEqual(m(63063));
    expect(q.currency).toBe("TRY");
  });

  it("TRY fiyatlı villa, USD gösterim", () => {
    const q = quote("2026-10-05", "2026-10-08", pricing(), { currency: "USD" });
    expect(q.total).toEqual(m(1000, "USD"));
  });
});

describe("fail-closed fiyat kapsaması", () => {
  const twoSeasons = pricing({
    prices: [price("2026-10-01", "2026-10-12", 10000), price("2026-10-13", "2026-11-01", 10000)],
  });

  it("bir gece fiyatsızsa teklif yok ve tutar üretilmez", () => {
    const q = quoteStay({
      stay: r("2026-10-08", "2026-10-15"),
      pricing: twoSeasons,
      currency: "TRY",
      rates,
      poolHeatingRequested: false,
    });
    expect(q).toEqual({
      available: false,
      reason: "UNPRICED_NIGHTS",
      nights: 7,
      unpricedNights: ["2026-10-12"],
    });
  });

  it("hiç fiyat yoksa teklif yok", () => {
    const q = quoteStay({
      stay: r("2026-10-08", "2026-10-10"),
      pricing: pricing({ prices: [] }),
      currency: "TRY",
      rates,
      poolHeatingRequested: false,
    });
    expect(q.available).toBe(false);
  });

  it("temizlik ve indirim varken de kapsama eksikse teklif yok", () => {
    const p = {
      ...twoSeasons,
      cleaning: { fee: m(2000), waivedFromNights: null },
      discounts: [percentOff("2026-10-01", "2026-11-01", 20)],
    };
    expect(
      quoteStay({
        stay: r("2026-10-08", "2026-10-15"),
        pricing: p,
        currency: "TRY",
        rates,
        poolHeatingRequested: false,
      }).available,
    ).toBe(false);
  });

  it("%100 indirimli gece fiyatlıdır: konaklama 0, teklif geçerli", () => {
    const q = quote(
      "2026-10-05",
      "2026-10-07",
      pricing({ discounts: [percentOff("2026-10-01", "2026-11-01", 100)] }),
    );
    expect(q.accommodation).toEqual(m(0));
    expect(q.accommodationBeforeDiscount).toEqual(m(20000));
  });
});

describe("indirim / özel fiyat (gece başına)", () => {
  const varied = pricing({
    prices: [
      price("2026-10-01", "2026-10-02", 10000),
      price("2026-10-02", "2026-10-03", 12000),
      price("2026-10-03", "2026-10-04", 15000),
      price("2026-10-04", "2026-10-05", 10000),
    ],
  });

  it("10.000 × 4 gece + %20 → 32.000", () => {
    const q = quote(
      "2026-10-05",
      "2026-10-09",
      pricing({ discounts: [percentOff("2026-10-01", "2026-11-01", 20)] }),
    );
    expect(q.accommodation).toEqual(m(32000));
    expect(q.discount?.amount).toEqual(m(8000));
  });

  it("farklı gecelik fiyatlar + %20 → 8.000+9.600+12.000+8.000 = 37.600", () => {
    const q = quote("2026-10-01", "2026-10-05", {
      ...varied,
      discounts: [percentOff("2026-10-01", "2026-11-01", 20)],
    });
    expect(q.accommodation).toEqual(m(37600));
  });

  it("özel fiyat 5.000: farklı normal fiyatların hepsi 5.000 olur → 20.000", () => {
    const q = quote("2026-10-01", "2026-10-05", {
      ...varied,
      discounts: [special("2026-10-01", "2026-11-01", 5000)],
    });
    expect(q.accommodation).toEqual(m(20000));
    expect(q.discount?.amount).toEqual(m(27000));
  });

  it("özel fiyat normalden yüksekse indirim tutarı negatiftir (snapshot'ta korunur)", () => {
    const q = quote(
      "2026-10-05",
      "2026-10-07",
      pricing({
        prices: [price("2026-01-01", "2027-01-01", 4000)],
        discounts: [special("2026-10-01", "2026-11-01", 5000)],
      }),
    );
    expect(q.accommodation).toEqual(m(10000));
    expect(q.discount?.amount).toEqual(m(-2000));
  });

  it("indirim 1–10 Ekim (dahil), konaklama 8–12 Ekim → yalnız 8, 9, 10 indirimli", () => {
    const q = quote(
      "2026-10-08",
      "2026-10-12",
      pricing({ discounts: [percentOff("2026-10-01", "2026-10-11", 20)] }),
    );
    expect(q.nightly.map((n) => n.final.amount / 100)).toEqual([8000, 8000, 8000, 10000]);
    expect(q.accommodation).toEqual(m(34000));
  });

  it("indirim döneminin dışındaki konaklama etkilenmez", () => {
    const q = quote(
      "2026-10-11",
      "2026-10-15",
      pricing({ discounts: [special("2026-10-01", "2026-10-11", 5000)] }),
    );
    expect(q.accommodation).toEqual(m(40000));
    expect(q.discount).toBeNull();
  });

  it("snapshot ilk indirimli gecenin kuralını taşır", () => {
    const first = percentOff("2026-10-06", "2026-10-07", 10);
    const second = special("2026-10-07", "2026-10-09", 1000);
    const q = quote("2026-10-05", "2026-10-09", pricing({ discounts: [second, first] }));
    expect(q.discount?.rule).toBe(first);
  });

  it("temizlik ve havuz ısıtma indirimden etkilenmez", () => {
    const q = quote(
      "2026-10-05",
      "2026-10-09",
      pricing({
        discounts: [percentOff("2026-10-01", "2026-11-01", 20)],
        cleaning: { fee: m(3500), waivedFromNights: null },
        poolHeating: { nightly: m(1000), activeMonths: null },
      }),
      { heat: true },
    );
    expect(q.accommodation).toEqual(m(32000));
    expect(q.cleaning).toEqual(m(3500));
    expect(q.poolHeating.total).toEqual(m(4000));
    expect(q.total).toEqual(m(39500));
  });
});

describe("temizlik ücreti", () => {
  const fee = { fee: m(2000), waivedFromNights: 7 };
  it("limit yoksa her konaklamada; limit varsa gece < limit iken", () => {
    expect(cleaningFeeFor(10, { fee: m(2000), waivedFromNights: null })).toEqual(m(2000));
    expect(cleaningFeeFor(10, { fee: m(2000), waivedFromNights: 0 })).toEqual(m(2000));
    expect(cleaningFeeFor(6, fee)).toEqual(m(2000));
    expect(cleaningFeeFor(7, fee)).toBeNull();
    expect(cleaningFeeFor(8, fee)).toBeNull();
  });

  it("ücret 0 veya tanımsızsa alınmaz", () => {
    expect(cleaningFeeFor(3, null)).toBeNull();
    expect(cleaningFeeFor(3, { fee: m(0), waivedFromNights: null })).toBeNull();
  });

  it("teklifte kendi para biriminden çevrilir", () => {
    const q = quote(
      "2026-10-05",
      "2026-10-07",
      pricing({ cleaning: { fee: m(100, "EUR"), waivedFromNights: null } }),
    );
    expect(q.cleaningOriginal).toEqual(m(100, "EUR"));
    expect(q.cleaning).toEqual(m(3300));
    expect(q.total).toEqual(m(23300));
  });
});

describe("havuz ısıtma", () => {
  const heated = (activeMonths: number[] | null) =>
    pricing({ poolHeating: { nightly: m(1000), activeMonths } });

  it("seçilmezse 0; seçilirse gece × ücret (5 Ekim → 10 Ekim = 5.000)", () => {
    expect(quote("2026-10-05", "2026-10-10", heated(null)).poolHeating.total).toEqual(m(0));
    const q = quote("2026-10-05", "2026-10-10", heated(null), { heat: true });
    expect(q.poolHeating).toEqual({
      requested: true,
      offered: true,
      total: m(5000),
      original: m(5000),
    });
    expect(q.total).toEqual(m(55000));
  });

  it("ücret 0 veya tanımsızsa sunulmaz", () => {
    const q = quote(
      "2026-10-05",
      "2026-10-10",
      pricing({ poolHeating: { nightly: m(0), activeMonths: null } }),
      { heat: true },
    );
    expect(q.poolHeating.offered).toBe(false);
    expect(q.poolHeating.total).toEqual(m(0));
    expect(quote("2026-10-05", "2026-10-10", pricing(), { heat: true }).poolHeating.offered).toBe(
      false,
    );
  });

  const winter = [1, 2, 3, 4, 5, 9, 10, 11, 12];
  it.each([
    ["10–15 Ekim (aktif)", "2026-10-10", "2026-10-15", winter, true],
    ["10–15 Temmuz (pasif)", "2026-07-10", "2026-07-15", winter, false],
    ["28 May → 3 Haz (biri pasif)", "2026-05-28", "2026-06-03", winter, false],
    ["28 Ağu → 3 Eyl (biri pasif)", "2026-08-28", "2026-09-03", winter, false],
    ["30 Ara → 3 Oca (yıl sınırı)", "2026-12-30", "2027-01-03", winter, true],
    ["31 Ağu → 1 Eyl: çıkış günü ayı sayılmaz", "2026-08-31", "2026-09-01", winter, false],
    ["30 Eyl → 1 Eki: tek gece aktif", "2026-09-30", "2026-10-01", winter, true],
    ["ay listesi null → 12 ay", "2026-07-10", "2026-07-15", null, true],
    ["boş liste → hiçbir ay", "2026-10-10", "2026-10-15", [], false],
  ] as const)("%s", (_, s, e, months, expected) => {
    expect(
      isPoolHeatingOffered(r(s, e), {
        nightly: m(1000),
        activeMonths: months === null ? null : [...months],
      }),
    ).toBe(expected);
  });

  it("pasif ayda istense bile ücret alınmaz", () => {
    const q = quote("2026-07-10", "2026-07-15", heated(winter), { heat: true });
    expect(q.poolHeating).toMatchObject({ requested: true, offered: false });
    expect(q.total).toEqual(m(50000));
  });
});

describe("nightlyPriceRanges (takvim gecelik fiyatları)", () => {
  it("aynı fiyatlı ardışık geceleri birleştirir; indirim ve kur uygulanır; fiyatsız gece atlanır", () => {
    const out = nightlyPriceRanges(
      r("2026-06-01", "2026-06-08"),
      {
        prices: [
          price("2026-06-01", "2026-06-04", 10000),
          price("2026-06-05", "2026-06-10", 100, "EUR"),
        ],
        discounts: [percentOff("2026-06-02", "2026-06-03", 10)],
      },
      "TRY",
      rates,
    );
    expect(out).toEqual([
      { start: "2026-06-01", end: "2026-06-02", nightly: 1_000_000 },
      { start: "2026-06-02", end: "2026-06-03", nightly: 900_000, base: 1_000_000 },
      { start: "2026-06-03", end: "2026-06-04", nightly: 1_000_000 },
      { start: "2026-06-05", end: "2026-06-08", nightly: 330_000 },
    ]);
  });

  it("fiyatı yükselten özel fiyat indirim sayılmaz (base yok)", () => {
    const out = nightlyPriceRanges(
      r("2026-06-01", "2026-06-03"),
      {
        prices: [price("2026-06-01", "2026-06-03", 10000)],
        discounts: [
          {
            kind: "fixed",
            period: r("2026-06-01", "2026-06-02"),
            nightly: { amount: 1_200_000, currency: "TRY" },
          },
        ],
      },
      "TRY",
      rates,
    );
    expect(out[0]).toEqual({ start: "2026-06-01", end: "2026-06-02", nightly: 1_200_000 });
  });

  it("kuru tanımsız para birimindeki geceyi atlar", () => {
    expect(
      nightlyPriceRanges(
        r("2026-06-01", "2026-06-03"),
        { prices: [price("2026-06-01", "2026-06-03", 100, "GBP")], discounts: [] },
        "TRY",
        rates,
      ),
    ).toEqual([]);
  });
});
