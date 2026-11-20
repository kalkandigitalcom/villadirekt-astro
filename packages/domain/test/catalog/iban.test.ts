import { describe, expect, it } from "vitest";
import { formatIban, isValidIban, maskIban, normalizeIban } from "../../src/index.ts";

describe("IBAN", () => {
  it("geçerli IBAN'ları kabul eder (boşluklu/küçük harf dahil)", () => {
    expect(isValidIban("TR33 0006 1005 1978 6457 8413 26")).toBe(true);
    expect(isValidIban("tr330006100519786457841326")).toBe(true);
    expect(isValidIban("DE89 3704 0044 0532 0130 00")).toBe(true);
    expect(isValidIban("GB82 WEST 1234 5698 7654 32")).toBe(true);
  });

  it("kontrol hanesi, uzunluk veya biçim hatalı IBAN'ı reddeder", () => {
    expect(isValidIban("TR34 0006 1005 1978 6457 8413 26")).toBe(false);
    expect(isValidIban("TR33 0006 1005 1978 6457 8413")).toBe(false);
    expect(isValidIban("1234")).toBe(false);
    expect(isValidIban("")).toBe(false);
  });

  it("normalize, maskeleme ve biçimlendirme", () => {
    expect(normalizeIban(" tr33-0006 ")).toBe("TR330006");
    expect(maskIban("TR330006100519786457841326")).toBe("TR** **** **** 1326");
    expect(formatIban("TR330006100519786457841326")).toBe("TR33 0006 1005 1978 6457 8413 26");
  });
});
