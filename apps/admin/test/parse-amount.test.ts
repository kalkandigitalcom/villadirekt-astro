import { describe, expect, it } from "vitest";
import { parseAmount } from "../src/lib/format.ts";

describe("parseAmount (TL tutar girişi)", () => {
  it("önceden geçerli girişlerin anlamı değişmez", () => {
    expect(parseAmount("1500")).toBe("1500");
    expect(parseAmount("1500.5")).toBe("1500.5");
    expect(parseAmount("1500.50")).toBe("1500.50");
    expect(parseAmount("1.500,50")).toBe("1500.50");
    expect(parseAmount("1500,5")).toBe("1500.5");
    expect(parseAmount("₺ 2.000,00")).toBe("2000.00");
    expect(parseAmount("0")).toBe("0");
  });

  it("virgülsüz binlik yazım kabul edilir", () => {
    expect(parseAmount("10.000")).toBe("10000");
    expect(parseAmount("1.250.000")).toBe("1250000");
    expect(parseAmount("999.999")).toBe("999999");
  });

  it("geçersiz girişler reddedilir", () => {
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
    expect(parseAmount("-5")).toBeNull();
    expect(parseAmount("10.0000")).toBeNull();
    expect(parseAmount("1.5000")).toBeNull();
    expect(parseAmount("10.00.00")).toBeNull();
    expect(parseAmount("1,500,50")).toBeNull();
  });
});
