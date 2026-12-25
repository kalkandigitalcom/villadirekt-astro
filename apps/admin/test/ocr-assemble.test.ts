import { describe, expect, it } from "vitest";
import { assembleOcr, repairWord, type OcrWord } from "../src/lib/ocr-assemble.ts";

/** Satırlar: [y, [x, kelime], …]. Harf genişliği 20, yükseklik 40. */
const page = (rows: [number, ...[number, string][]][], conf = 90): OcrWord[] =>
  rows.flatMap(([y, ...words]) =>
    words.map(([x, text]) => ({
      text,
      conf,
      x0: x,
      x1: x + text.length * 20,
      y0: y,
      y1: y + 40,
      slope: 0,
      lw: 900,
    })),
  );
const six = (f: (i: number) => OcrWord[]) => Array.from({ length: 6 }, (_, i) => f(i));

describe("OCR okumalarını birleştirme", () => {
  it("aynı okunan satır aynen yazılır; sağdaki not fiyat satırına karışmaz", () => {
    const t = assembleOcr(
      six(() =>
        page([
          [0, [0, "Haftalık"], [200, "Fiyatlar"]],
          [
            100,
            [0, "15-30"],
            [140, "Nisan"],
            [500, "24.500"],
            [640, "TL"],
            [1100, "Depozito"],
            [1300, "5.000"],
            [1420, "TL"],
          ],
        ]),
      ),
    );
    expect(t.split("\n")).toEqual([
      "Haftalık Fiyatlar",
      "15 - 30 Nisan | 24.500 TL",
      "Depozito 5.000 TL",
    ]);
  });

  it("okumalar tutarda anlaşamazsa ? yazılır; azınlıktaki hata çoğunluğu bozmaz", () => {
    const row = (amount: string) =>
      page([[100, [0, "1-14"], [120, "Mayıs"], [500, amount], [640, "TL"]]]);
    expect(assembleOcr(six((i) => row(i % 2 ? "31.500" : "37.500")))).toBe(
      "1 - 14 Mayıs | ?000 TL",
    );
    expect(assembleOcr(six((i) => row(i === 0 ? "37.500" : "31.500")))).toBe(
      "1 - 14 Mayıs | 31.500 TL",
    );
  });

  it("düşen gün tek geceye dönüşmez, ? olur; olmayan gün de ?", () => {
    const row = (days: string) =>
      page([[100, [0, days], [160, "Ağustos"], [500, "70.000"], [640, "TL"]]]);
    expect(assembleOcr(six(() => row("31")))).toBe("? - 31 Ağustos | 70.000 TL");
    expect(assembleOcr(six(() => row("1-311")))).toBe("1 - ? Ağustos | 70.000 TL");
  });

  it("harfi yanlış okunan ay düzeltilir, başlık ay sanılmaz", () => {
    expect(repairWord("İlazıran")).toBe("Haziran");
    expect(repairWord("Mazıran")).toBe("Haziran");
    expect(repairWord("Aralığ")).toBe("Aralığı");
    expect(repairWord("Aralık")).toBe("Aralık");
    expect(repairWord("Mart")).toBe("Mart");
    expect(repairWord("merhaba")).toBe("merhaba");
  });

  it("boş fotoğraf boş döner", () => {
    expect(assembleOcr(six(() => []))).toBe("");
  });
});
