import { describe, expect, it } from "vitest";
import {
  availableCurrencies,
  convertMinor,
  formatDisplay,
  formatPrice,
  resolveDisplay,
} from "../src/lib/currency.ts";

/** Görüntüleme para birimi: TL tutarları kurla çevrilir; kur yoksa kendi para biriminde kalır. */
describe("para birimi çevirisi", () => {
  const rates = { EUR: 40, GBP: 50 };
  it("yalnız kuru tanımlı para birimleri seçilebilir; TL her zaman", () => {
    expect(availableCurrencies(rates)).toEqual(["TRY", "EUR", "GBP"]);
    expect(availableCurrencies({})).toEqual(["TRY"]);
  });
  it("TL → döviz, döviz → döviz (TL üzerinden), kur yoksa null", () => {
    expect(convertMinor(400_000, "TRY", "EUR", rates)).toBe(10_000);
    expect(convertMinor(10_000, "EUR", "GBP", rates)).toBe(8_000);
    expect(convertMinor(100, "TRY", "USD", rates)).toBeNull();
  });
  it("biçim: yuvarlanmış, sembollü; kur yoksa kaynak para biriminde", () => {
    expect(formatDisplay(400_000, "TRY", "EUR", rates, "tr-TR")).toBe("€100");
    expect(formatDisplay(400_000, "TRY", "TRY", rates, "tr-TR")).toBe("₺4.000");
    expect(formatDisplay(10_000, "USD", "EUR", rates, "en-GB")).toBe("$100");
  });
  it("ana para birimi: kuru varsa kendisi, yoksa TL; sunucu çıktısı bu birimde", () => {
    expect(resolveDisplay("EUR", rates)).toBe("EUR");
    expect(resolveDisplay("USD", rates)).toBe("TRY");
    expect(resolveDisplay(undefined, rates)).toBe("TRY");
    expect(resolveDisplay("XYZ", rates)).toBe("TRY");
    expect(formatPrice(400_000, "de-DE", { cur: "EUR", rates })).toBe("100\u00a0€");
    expect(formatPrice(400_000, "tr-TR")).toBe("₺4.000");
  });
});
