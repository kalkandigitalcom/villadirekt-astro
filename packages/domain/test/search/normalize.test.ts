import { describe, expect, it } from "vitest";
import { normalizeSearchText } from "../../src/search/index.ts";

describe("arama metni normalizasyonu", () => {
  it("noktalı/noktasız i varyantları aynı anahtara iner", () => {
    for (const v of ["irmak", "ırmak", "Irmak", "IRMAK", "İrmak", "İRMAK"]) {
      expect(normalizeSearchText(v)).toBe("irmak");
    }
  });

  it("Türkçe harfler ve aksanlar katlanır", () => {
    expect(normalizeSearchText("KAŞ Çukurbağ Üzümlü Şövalye")).toBe("kas cukurbag uzumlu sovalye");
    expect(normalizeSearchText("Café Kâşif")).toBe("cafe kasif");
  });

  it("boşluk ve noktalama sadeleşir", () => {
    expect(normalizeSearchText("  Villa   Deniz-Yıldızı! ")).toBe("villa deniz yildizi");
    expect(normalizeSearchText(null)).toBe("");
  });
});
