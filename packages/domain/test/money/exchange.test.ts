import { describe, expect, it } from "vitest";
import { convert, convertAndSum, exchangeRates, hasRate, money } from "../../src/money/index.ts";
import { DomainError } from "../../src/errors.ts";
import { m } from "../helpers.ts";

const rates = exchangeRates({ USD: "30", EUR: "33", GBP: "38.12345678" });

describe("kur dönüşümü (TRY üzerinden)", () => {
  it("aynı para birimi değişmez", () => {
    expect(convert(m(100, "USD"), "USD", rates)).toEqual(m(100, "USD"));
  });

  it("USD → TRY ve TRY → USD", () => {
    expect(convert(m(100, "USD"), "TRY", rates)).toEqual(m(3000, "TRY"));
    expect(convert(m(3000, "TRY"), "USD", rates)).toEqual(m(100, "USD"));
    expect(convert(m(100, "TRY"), "USD", rates)).toEqual(m("3.33", "USD"));
  });

  it("USD → EUR ara yuvarlama olmadan: 100 × 30 / 33 = 90,909… → 90,91", () => {
    expect(convert(m(100, "USD"), "EUR", rates)).toEqual(m("90.91", "EUR"));
  });

  it("8 ondalık haneli kur kesin işlenir", () => {
    expect(convert(m(1000, "GBP"), "TRY", rates)).toEqual(m("38123.46", "TRY"));
  });

  it("kur yoksa sessizce 1:1 çevirmez, hata verir", () => {
    const partial = exchangeRates({ USD: "30" });
    expect(hasRate(partial, "EUR")).toBe(false);
    expect(() => convert(m(100, "EUR"), "TRY", partial)).toThrow(
      expect.objectContaining({ code: "MISSING_EXCHANGE_RATE" }),
    );
  });

  it("sıfır veya bozuk kur reddedilir", () => {
    expect(() => exchangeRates({ USD: "0" })).toThrow(DomainError);
    expect(() => exchangeRates({ USD: "-30" })).toThrow(DomainError);
    expect(() => exchangeRates({ USD: "30,5" })).toThrow(DomainError);
    expect(() => exchangeRates({ USD: "30.123456789" })).toThrow(DomainError);
  });

  it("çok para birimli toplam: her grup bir kez çevrilir", () => {
    // 3 × 0,01 USD tek tek çevrilseydi 3 × 0,30 = 0,90; grupla 0,03 × 30 = 0,90 (aynı)
    // 3 × 0,01 EUR → TRY: grup 0,03 × 33 = 0,99 (tek tek de 0,33×3 = 0,99)
    const total = convertAndSum(
      [m(100, "USD"), m(50, "TRY"), m("0.01", "EUR"), m("0.01", "EUR"), m("0.01", "EUR")],
      "TRY",
      rates,
    );
    expect(total).toEqual(m("3050.99", "TRY"));
    expect(convertAndSum([], "EUR", rates)).toEqual(money(0, "EUR"));
  });
});
