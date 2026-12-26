// @vitest-environment node
import { describe, expect, it } from "vitest";
import { pickNights } from "../src/lib/pick-nights.ts";
import { resolveView } from "../src/lib/router.ts";
import { parseMonth, shortStaysPath } from "../src/lib/short-stays.ts";

describe("kısa süreli tarihler adresleri", () => {
  it("ay adı sayfanın dilinde; her adres kendi görünümüne çözülür", () => {
    expect(shortStaysPath("de", 3, 4)).toBe("/de/kurzaufenthalte/maerz/4");
    expect(shortStaysPath("tr", 2, 3)).toBe("/tr/kisa-sureli-tarihler/subat/3");
    for (const locale of ["tr", "en", "de"])
      for (let month = 1; month <= 12; month++)
        expect(resolveView(locale, shortStaysPath(locale, month, 2).slice(4))).toEqual({
          kind: "short_stays",
          month,
          nights: 2,
        });
    expect(resolveView("de", "kurzaufenthalte")).toEqual({
      kind: "short_stays",
      month: null,
      nights: null,
    });
    expect(resolveView("de", "kurzaufenthalte/mai/7").kind).toBe("not_found");
    expect(parseMonth("2027-05")).toBe(5);
    expect(parseMonth("2027-13")).toBeNull();
  });

  it("ay değişince: istenen gece doluysa korunur, yoksa ilk seçenek", () => {
    const nights = [
      { nights: 2, villas: 0 },
      { nights: 3, villas: 1 },
      { nights: 5, villas: 2 },
    ];
    expect(pickNights(nights, 5)).toBe(5);
    expect(pickNights(nights, 4)).toBe(3);
    expect(pickNights([{ nights: 2, villas: 0 }], 2)).toBeNull();
  });
});
