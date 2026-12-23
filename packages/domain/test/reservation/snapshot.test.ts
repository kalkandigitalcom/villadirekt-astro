import { describe, expect, it } from "vitest";
import {
  calendarDate as d,
  dateRange,
  exchangeRates,
  money,
  paymentSplit,
  paymentState,
  quoteStay,
  snapshotFromQuote,
  type QuoteAvailable,
  type VillaPricing,
} from "../../src/index.ts";

const rates = exchangeRates({ EUR: "35.12345678", USD: "32.50000000" });
const stay = dateRange(d("2027-07-01"), d("2027-07-08")); // 7 gece

function quote(pricing: VillaPricing, poolHeatingRequested = false): QuoteAvailable {
  const q = quoteStay({ stay, pricing, currency: "TRY", rates, poolHeatingRequested });
  if (!q.available) throw new Error("teklif yok");
  return q;
}

const terms = {
  preference: "prepayment" as const,
  prepaymentRate: 2000,
  commissionRateBp: 1750,
  deposit: null,
  rates,
};

describe("rezervasyon finansal snapshot'ı", () => {
  it("TRY villa: tutarlar kuruş, toplam = konaklama + temizlik, ön ödeme tam TL'ye yuvarlı", () => {
    const s = snapshotFromQuote(
      quote({
        prices: [
          { period: dateRange(d("2027-06-01"), d("2027-09-01")), nightly: money(1_234_567, "TRY") },
        ],
        discounts: [],
        cleaning: { fee: money(150_050, "TRY"), waivedFromNights: null },
        poolHeating: null,
      }),
      terms,
    );
    expect(s.accommodationTryMinor).toBe(8_641_969);
    expect(s.cleaningTryMinor).toBe(150_050);
    expect(s.totalTryMinor).toBe(8_792_019);
    expect(s.prepaymentTryMinor).toBe(1_728_400); // 8.641.969 × %20 = 1.728.393,8 → 17.284 TL
    expect(s.remainingTryMinor).toBe(8_792_019 - 1_728_400);
    expect(s.commissionTryMinor).toBe(1_538_603); // 8.792.019 × %17,5 = 1.538.603,3 → kuruşa
    expect(s.exchangeRate).toBeNull();
    for (const v of Object.values(s))
      if (typeof v === "number") expect(Number.isInteger(v)).toBe(true);
  });

  it("dönem fiyatı villanın genel para biriminden farklıysa (TRY ayarlı villa, USD fiyat) para birimi ve kur fiyattan alınır", () => {
    const s = snapshotFromQuote(
      quote({
        prices: [
          { period: dateRange(d("2027-06-01"), d("2027-09-01")), nightly: money(10_000, "USD") },
        ],
        discounts: [],
        cleaning: { fee: money(600_000, "TRY"), waivedFromNights: null },
        poolHeating: null,
      }),
      terms,
    );
    expect(s.quoteCurrency).toBe("USD");
    expect(s.exchangeRate).toBe("32.50000000");
    expect(s.accommodationOriginalMinor).toBe(70_000); // 7 × 100 USD
    expect(s.accommodationTryMinor).toBe(2_275_000); // 700 × 32,50
    expect(s.cleaningCurrency).toBe("TRY");
  });

  it("konaklama farklı para birimli dönemlere yayılırsa orijinal para birimi TRY, kur yok", () => {
    const s = snapshotFromQuote(
      quote({
        prices: [
          { period: dateRange(d("2027-06-01"), d("2027-07-04")), nightly: money(10_000, "USD") },
          { period: dateRange(d("2027-07-04"), d("2027-09-01")), nightly: money(10_000, "EUR") },
        ],
        discounts: [],
        cleaning: null,
        poolHeating: null,
      }),
      terms,
    );
    expect(s.quoteCurrency).toBe("TRY");
    expect(s.exchangeRate).toBeNull();
    expect(s.accommodationOriginalMinor).toBeNull();
    // 3 gece × 100 USD × 32,50 = 9.750 TL; 4 gece × 100 EUR × 35,12345678 = 14.049,38 TL
    expect(s.accommodationTryMinor).toBe(975_000 + 1_404_938);
  });

  it("EUR villa: kur snapshot'a 8 haneyle yazılır; indirim ve havuz ısıtma ayrı alanlarda", () => {
    const s = snapshotFromQuote(
      quote(
        {
          prices: [
            { period: dateRange(d("2027-06-01"), d("2027-09-01")), nightly: money(25_000, "EUR") },
          ],
          discounts: [
            {
              period: dateRange(d("2027-07-01"), d("2027-07-03")),
              kind: "percent",
              basisPoints: 1000,
            },
          ],
          cleaning: null,
          poolHeating: { nightly: money(3_000, "EUR"), activeMonths: [6, 7, 8] },
        },
        true,
      ),
      { ...terms, deposit: money(50_000, "EUR"), preference: "full_payment" },
    );
    expect(s.exchangeRate).toBe("35.12345678");
    expect(s.quoteCurrency).toBe("EUR");
    expect(s.accommodationOriginalMinor).toBe(170_000); // 2×225 + 5×250 EUR
    expect(s.accommodationTryMinor).toBe(5_970_988); // 1700 EUR × 35,12345678 = 59.709,8765… → 59.709,88 TL
    expect(s.discountKind).toBe("percent");
    expect(s.discountPercentBp).toBe(1000);
    expect(s.discountAmountTryMinor).toBe(175_617);
    expect(s.poolHeatingOriginalMinor).toBe(21_000);
    expect(s.poolHeatingTryMinor).toBe(737_593);
    expect(s.totalTryMinor).toBe(s.accommodationTryMinor + s.poolHeatingTryMinor);
    expect(s.remainingTryMinor).toBe(0); // tam ödeme
    expect(s.prepaymentTryMinor).toBe(s.totalTryMinor); // kayıtlı ön ödeme = şimdi ödenecek
    expect(s.depositOriginalMinor).toBe(50_000);
    expect(s.depositTryMinor).toBe(1_756_173);
  });

  it("elle ön ödeme: ön ödeme tercihinde geçerli, toplamla sınırlı; tam ödemede yok sayılır", () => {
    const stored = {
      totalTryMinor: 10_000_000,
      cleaningTryMinor: 0,
      poolHeatingTryMinor: 0,
      prepaymentRate: 2000,
    };
    const manual = paymentSplit({
      ...stored,
      preference: "prepayment",
      manualPrepaymentTryMinor: 3_500_000,
    });
    expect([manual.prepaymentTryMinor, manual.remainingTryMinor]).toEqual([3_500_000, 6_500_000]);
    const capped = paymentSplit({
      ...stored,
      preference: "prepayment",
      manualPrepaymentTryMinor: 99_000_000,
    });
    expect([capped.prepaymentTryMinor, capped.remainingTryMinor]).toEqual([10_000_000, 0]);
    const full = paymentSplit({
      ...stored,
      preference: "full_payment",
      manualPrepaymentTryMinor: 3_500_000,
    });
    expect([full.prepaymentTryMinor, full.remainingTryMinor]).toEqual([10_000_000, 0]);
  });

  it("kayıtlı tutarlardan ödeme bölümü (yeniden fiyatlama yok): konaklama tabanı = toplam − temizlik − havuz", () => {
    const stored = {
      totalTryMinor: 8_792_019,
      cleaningTryMinor: 150_050,
      poolHeatingTryMinor: 0,
      prepaymentRate: 2000,
    };
    expect(paymentSplit({ ...stored, preference: "prepayment" })).toEqual({
      prepaymentTryMinor: 1_728_400,
      remainingTryMinor: 7_063_619,
      autoPrepaymentTryMinor: 1_728_400,
    });
    expect(paymentSplit({ ...stored, preference: "full_payment" })).toEqual({
      prepaymentTryMinor: 8_792_019,
      remainingTryMinor: 0,
      autoPrepaymentTryMinor: 1_728_400,
    });
    expect(
      paymentSplit({ ...stored, preference: "prepayment", manualPrepaymentTryMinor: 2_000_000 }),
    ).toEqual({
      prepaymentTryMinor: 2_000_000,
      remainingTryMinor: 6_792_019,
      autoPrepaymentTryMinor: 1_728_400,
    });
  });

  it("ödeme durumu (eski sistemle aynı): 0 → ödenmedi; az → kısmi; toplam veya üzeri → tamamı", () => {
    expect(paymentState(10_000, 0)).toEqual({ state: "unpaid", balanceMinor: 10_000 });
    expect(paymentState(10_000, 2_000)).toEqual({ state: "partial", balanceMinor: 8_000 });
    expect(paymentState(10_000, 10_000)).toEqual({ state: "paid", balanceMinor: 0 });
    expect(paymentState(10_000, 12_000)).toEqual({ state: "paid", balanceMinor: 0 });
    expect(paymentState(0, 0)).toEqual({ state: "unpaid", balanceMinor: 0 });
  });
});
