import { describe, expect, it } from "vitest";
import { maskEmail, maskFreeText, maskName, maskPhone } from "../../src/index.ts";

describe("kişisel veri maskeleme", () => {
  it("ad, telefon, e-posta, serbest metin", () => {
    expect(maskName("Ayşe  Yılmaz")).toBe("A*** Y***");
    expect(maskName("Çağrı")).toBe("Ç***");
    expect(maskPhone("+90 532 123 45 67")).toBe("***67");
    expect(maskPhone("12")).toBe("***");
    expect(maskEmail("ayse@example.com")).toBe("a***@e***");
    expect(maskEmail("bozuk")).toBe("b***@***");
    expect(maskFreeText("Atatürk Cad. 5")).toBe("***");
    for (const f of [maskName, maskPhone, maskEmail, maskFreeText]) expect(f(null)).toBeNull();
  });
});
