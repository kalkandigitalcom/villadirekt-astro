import { describe, expect, it } from "vitest";
import { DomainError } from "../../src/errors.ts";
import { exchangeRates } from "../../src/money/index.ts";
import {
  canChangePaymentLink,
  commissionFor,
  confirmPayment,
  depositSnapshot,
  paymentRequestKind,
} from "../../src/reservation/index.ts";
import { m } from "../helpers.ts";

describe("ödeme talebi yöntemi", () => {
  it("kart → link, havale → banka bilgisi, Western Union → alıcı bilgisi", () => {
    expect(paymentRequestKind("credit_card")).toBe("payment_link");
    expect(paymentRequestKind("paypal")).toBe("payment_link");
    expect(paymentRequestKind("bank_transfer")).toBe("bank_details");
    expect(paymentRequestKind("western_union")).toBe("western_union_details");
  });
});

describe("ödeme linki durumları", () => {
  it.each([
    ["pending", "sent", true],
    ["pending", "paid", false],
    ["sent", "sent", true],
    ["sent", "paid", true],
    ["sent", "expired", true],
    ["expired", "sent", true],
    ["expired", "paid", false],
    ["paid", "sent", false],
    ["paid", "expired", false],
  ] as const)("%s → %s: %s", (from, to, allowed) => {
    expect(canChangePaymentLink(from, to)).toBe(allowed);
  });
});

describe("ödemeyi onayla", () => {
  it("tutar + onay + link 'paid' birlikte", () => {
    expect(confirmPayment({ status: "pending", paymentLinkStatus: "sent" }, m(4000))).toEqual({
      status: "confirmed",
      paidAmount: m(4000),
      paymentLinkStatus: "paid",
    });
  });

  it("link yoksa link durumu boş kalır", () => {
    expect(
      confirmPayment({ status: "pending", paymentLinkStatus: null }, m(4000)).paymentLinkStatus,
    ).toBeNull();
  });

  it("tutar 0 veya iptal edilmiş rezervasyon onaylanamaz", () => {
    expect(() => confirmPayment({ status: "pending", paymentLinkStatus: null }, m(0))).toThrow(
      DomainError,
    );
    expect(() => confirmPayment({ status: "cancelled", paymentLinkStatus: null }, m(100))).toThrow(
      DomainError,
    );
  });
});

describe("komisyon", () => {
  it("genel toplam (TRY) × villa oranı", () => {
    expect(commissionFor(m(50000), 15)).toEqual(m(7500));
    expect(commissionFor(m(50000), 0)).toEqual(m(0));
  });

  it("oran tanımsız/geçersizse %20", () => {
    expect(commissionFor(m(50000), null)).toEqual(m(10000));
    expect(commissionFor(m(50000), 150)).toEqual(m(10000));
    expect(commissionFor(m(50000), Number.NaN)).toEqual(m(10000));
  });

  it("toplam 0 ise komisyon 0", () => {
    expect(commissionFor(m(0), 20)).toEqual(m(0));
  });
});

describe("hasar depozitosu snapshot'ı", () => {
  const rates = exchangeRates({ EUR: "33" });

  it("yoksa null; TRY ise aynen", () => {
    expect(depositSnapshot(null, rates)).toBeNull();
    expect(depositSnapshot(m(0), rates)).toBeNull();
    expect(depositSnapshot(m(5000), rates)).toEqual({ original: m(5000), inTry: m(5000) });
  });

  it("yabancı para birimi TRY karşılığıyla dondurulur", () => {
    expect(depositSnapshot(m(500, "EUR"), rates)).toEqual({
      original: m(500, "EUR"),
      inTry: m(16500),
    });
  });

  it("kur yoksa TRY karşılığı null (sessizce 0 yazılmaz)", () => {
    expect(depositSnapshot(m(500, "USD"), rates)).toEqual({ original: m(500, "USD"), inTry: null });
  });
});
