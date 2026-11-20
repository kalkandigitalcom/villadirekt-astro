import { describe, expect, it } from "vitest";
import {
  calendarDate as d,
  dateRange,
  money,
  villaReadiness,
  type ReadinessInput,
} from "../../src/index.ts";

const ready: ReadinessInput = {
  today: d("2027-01-01"),
  defaultLocale: "tr",
  enabledLocales: ["tr", "en"],
  translatedLocales: ["tr", "en"],
  regionId: "r1",
  regionEffectivelyActive: true,
  maxGuests: 8,
  readyImages: 5,
  pendingImages: 0,
  hasCover: true,
  prices: [{ period: dateRange(d("2026-12-01"), d("2028-02-01")), nightly: money(1, "TRY") }],
  ownerId: "o1",
};

describe("villa yayın kontrolü", () => {
  it("eksiksiz villa yayına hazır", () => {
    expect(villaReadiness(ready)).toEqual({ blocking: [], warnings: [] });
  });

  it("engelleyici eksikler", () => {
    const result = villaReadiness({
      ...ready,
      translatedLocales: ["en"],
      regionId: null,
      maxGuests: null,
      readyImages: 0,
      prices: [],
    });
    expect(result.blocking.map((i) => i.code)).toEqual([
      "MISSING_DEFAULT_TRANSLATION",
      "MISSING_REGION",
      "MISSING_CAPACITY",
      "NO_IMAGES",
      "NO_FUTURE_PRICES",
    ]);
  });

  it("kapak yoksa engeller; uyarılar: eksik dil, fiyat boşluğu, işlenen görsel, sahip, pasif bölge", () => {
    const result = villaReadiness({
      ...ready,
      hasCover: false,
      translatedLocales: ["tr"],
      prices: [{ period: dateRange(d("2027-01-01"), d("2027-06-01")), nightly: money(1, "TRY") }],
      pendingImages: 2,
      ownerId: null,
      regionEffectivelyActive: false,
    });
    expect(result.blocking.map((i) => i.code)).toEqual(["NO_COVER"]);
    expect(result.warnings.map((i) => i.code)).toEqual([
      "INACTIVE_REGION",
      "PRICE_GAPS",
      "MISSING_TRANSLATION",
      "IMAGES_PROCESSING",
      "MISSING_OWNER",
    ]);
    expect(result.warnings[1]!.detail).toBe("2027-06-01/2028-01-01");
  });
});
