import { describe, expect, it } from "vitest";
import {
  calendarDate as d,
  dateRange,
  exchangeRates,
  ledgerBalance,
  money,
  paymentState,
  quoteStay,
  snapshotFromCustomPrice,
  snapshotFromQuote,
  validateLedger,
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
      "TRY",
      terms,
    );
    expect(s.accommodationTryMinor).toBe(8_641_969);
    expect(s.cleaningTryMinor).toBe(150_050);
    expect(s.totalTryMinor).toBe(8_792_019);
    expect(s.prepaymentTryMinor).toBe(1_728_400); // 8.641.969 × %20 = 1.728.393,8 → 17.284 TL
    expect(s.remainingTryMinor).toBe(8_792_019 - 1_728_400);
    expect(s.commissionTryMinor).toBe(1_538_603); // 8.792.019 × %17,5 = 1.538.603,3 → kuruşa
    expect(s.exchangeRate).toBeNull();
    expect(s.customPrice).toBe(false);
    for (const v of Object.values(s))
      if (typeof v === "number") expect(Number.isInteger(v)).toBe(true);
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
      "EUR",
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
    expect(s.depositOriginalMinor).toBe(50_000);
    expect(s.depositTryMinor).toBe(1_756_173);
  });

  it("özel fiyat: toplam parçalardan; ön ödeme, komisyon aynı kurallarla; negatif reddedilir", () => {
    const s = snapshotFromCustomPrice(
      {
        accommodationTryMinor: 5_000_000,
        cleaningTryMinor: 100_000,
        poolHeatingTryMinor: 0,
        poolHeatingRequested: false,
      },
      "TRY",
      terms,
    );
    expect(s).toMatchObject({
      customPrice: true,
      totalTryMinor: 5_100_000,
      prepaymentTryMinor: 1_000_000,
      commissionTryMinor: 892_500,
    });
    expect(() =>
      snapshotFromCustomPrice(
        {
          accommodationTryMinor: -1,
          cleaningTryMinor: 0,
          poolHeatingTryMinor: 0,
          poolHeatingRequested: false,
        },
        "TRY",
        terms,
      ),
    ).toThrow();
    expect(() =>
      snapshotFromCustomPrice(
        {
          accommodationTryMinor: 0.5,
          cleaningTryMinor: 0,
          poolHeatingTryMinor: 0,
          poolHeatingRequested: false,
        },
        "TRY",
        terms,
      ),
    ).toThrow();
  });

  it("bakiye durumu", () => {
    expect(paymentState(10_000, 0)).toEqual({ state: "unpaid", balanceMinor: 10_000 });
    expect(paymentState(10_000, 2_000)).toEqual({ state: "partial", balanceMinor: 8_000 });
    expect(paymentState(10_000, 10_000)).toEqual({ state: "paid", balanceMinor: 0 });
    expect(paymentState(10_000, 12_000)).toEqual({ state: "overpaid", balanceMinor: -2_000 });
  });
});

describe("ödeme defteri", () => {
  const e = (
    kind: "payment" | "refund" | "deposit_received" | "deposit_returned" | "deposit_withheld",
    amountMinor: number,
    voided = false,
  ) => ({
    kind,
    amountMinor,
    voided,
  });

  it("bakiye: iptal edilen kayıt sayılmaz", () => {
    expect(
      ledgerBalance([
        e("payment", 100_000),
        e("payment", 50_000, true),
        e("refund", 20_000),
        e("deposit_received", 30_000),
        e("deposit_returned", 25_000),
        e("deposit_withheld", 5_000),
      ]),
    ).toEqual({
      paidMinor: 80_000,
      depositReceivedMinor: 30_000,
      depositReturnedMinor: 25_000,
      depositWithheldMinor: 5_000,
      depositHeldMinor: 0,
    });
  });

  it("iade alınandan fazla olamaz; depozito iadesi+kesinti alınandan fazla olamaz", () => {
    expect(validateLedger([e("payment", 100), e("refund", 101)], { status: "pending" })).toEqual({
      ok: false,
      reason: "REFUND_EXCEEDS_PAID",
    });
    expect(
      validateLedger(
        [e("deposit_received", 100), e("deposit_returned", 60), e("deposit_withheld", 41)],
        { status: "pending" },
      ),
    ).toEqual({
      ok: false,
      reason: "DEPOSIT_EXCEEDS_HELD",
    });
  });

  it("onaylı rezervasyonda alınan tutar sıfıra düşemez; tutar pozitif tam sayı olmalı", () => {
    expect(validateLedger([e("payment", 100), e("refund", 100)], { status: "confirmed" })).toEqual({
      ok: false,
      reason: "CONFIRMED_REQUIRES_PAYMENT",
    });
    expect(validateLedger([e("payment", 100, true)], { status: "confirmed" })).toEqual({
      ok: false,
      reason: "CONFIRMED_REQUIRES_PAYMENT",
    });
    expect(validateLedger([e("payment", 0)], { status: "pending" })).toEqual({
      ok: false,
      reason: "INVALID_AMOUNT",
    });
    expect(validateLedger([e("payment", 1.5)], { status: "pending" })).toEqual({
      ok: false,
      reason: "INVALID_AMOUNT",
    });
    expect(validateLedger([e("payment", 100), e("refund", 100)], { status: "cancelled" }).ok).toBe(
      true,
    );
  });
});
