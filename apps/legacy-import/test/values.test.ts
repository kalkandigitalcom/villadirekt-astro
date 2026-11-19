import { describe, expect, it } from "vitest";
import {
  closedRangeToDaterange,
  halfOpenRangeToDaterange,
  toBasisPoints,
  toCurrency,
  toMeters,
  toMinor,
  toOptionalMinor,
  toSlug,
} from "../src/index.ts";

describe("tutar → kuruş (kesin, float yok)", () => {
  it.each([
    ["12345.67", 1234567],
    ["12345.6", 1234560],
    ["12345", 1234500],
    [0.1 + 0.2, 30],
    [8750.5, 875050],
    ["-10.25", -1025],
    ["0", 0],
  ])("%s → %s kuruş", (input, expected) => {
    const r = toMinor(input);
    expect(r).toMatchObject({ ok: true, value: expected });
  });

  it("2 haneden fazla ondalık yuvarlanır ve UYARI üretir", () => {
    expect(toMinor("10.005")).toMatchObject({
      ok: true,
      value: 1001,
      warnings: [{ code: "AMOUNT_ROUNDED" }],
    });
    expect(toMinor("10.004")).toMatchObject({
      ok: true,
      value: 1000,
      warnings: [{ code: "AMOUNT_ROUNDED" }],
    });
    expect(toMinor("10.0000")).toMatchObject({ ok: true, value: 1000, warnings: [] });
  });

  it("boş/bozuk tutar HATA; isteğe bağlı tutarda boş null kalır (bilinmiyor ≠ 0)", () => {
    expect(toMinor(null)).toMatchObject({ ok: false, error: { code: "AMOUNT_MISSING" } });
    expect(toMinor("12,50")).toMatchObject({ ok: false, error: { code: "AMOUNT_INVALID" } });
    expect(toMinor(Number.NaN)).toMatchObject({ ok: false });
    expect(toOptionalMinor(null)).toMatchObject({ ok: true, value: null });
  });
});

describe("para birimi", () => {
  it("bilinen kod; küçük harf düzeltilir", () => {
    expect(toCurrency("eur")).toMatchObject({ ok: true, value: "EUR", warnings: [] });
  });
  it("boşsa TRY varsayılır ama raporlanır (eski kural)", () => {
    expect(toCurrency(null)).toMatchObject({
      ok: true,
      value: "TRY",
      warnings: [{ code: "CURRENCY_DEFAULTED" }],
    });
  });
  it("bilinmeyen kod HATA", () => {
    expect(toCurrency("JPY")).toMatchObject({ ok: false, error: { code: "CURRENCY_UNKNOWN" } });
  });
});

describe("tarih aralıkları", () => {
  it("eski KAPALI fiyat aralığı [1, 10 Ekim] → [1 Ekim, 11 Ekim)", () => {
    expect(closedRangeToDaterange("2026-10-01", "2026-10-10")).toMatchObject({
      ok: true,
      value: "[2026-10-01,2026-10-11)",
    });
    expect(closedRangeToDaterange("2026-10-01", "2026-10-01")).toMatchObject({
      ok: true,
      value: "[2026-10-01,2026-10-02)",
    });
    expect(closedRangeToDaterange(new Date("2026-12-31T00:00:00Z"), "2026-12-31")).toMatchObject({
      ok: true,
      value: "[2026-12-31,2027-01-01)",
    });
  });

  it("açık uçlu veya ters aralık HATA (uydurulmaz)", () => {
    expect(closedRangeToDaterange("2026-10-01", null)).toMatchObject({
      ok: false,
      error: { code: "RANGE_OPEN_ENDED" },
    });
    expect(closedRangeToDaterange("2026-10-05", "2026-10-01")).toMatchObject({
      ok: false,
      error: { code: "RANGE_REVERSED" },
    });
    expect(closedRangeToDaterange("2026-02-30", "2026-03-01")).toMatchObject({
      ok: false,
      error: { code: "DATE_INVALID" },
    });
  });

  it("konaklama (yarı açık) aynen; boş aralık HATA", () => {
    expect(halfOpenRangeToDaterange("2026-10-01", "2026-10-05")).toMatchObject({
      ok: true,
      value: "[2026-10-01,2026-10-05)",
    });
    expect(halfOpenRangeToDaterange("2026-10-05", "2026-10-05")).toMatchObject({
      ok: false,
      error: { code: "RANGE_EMPTY" },
    });
  });
});

describe("yüzde, ölçü, slug", () => {
  it("yüzde → baz puan", () => {
    expect(toBasisPoints(20)).toMatchObject({ ok: true, value: 2000 });
    expect(toBasisPoints("12.5")).toMatchObject({ ok: true, value: 1250 });
    expect(toBasisPoints(12.345)).toMatchObject({
      ok: true,
      value: 1235,
      warnings: [{ code: "PERCENT_ROUNDED" }],
    });
    expect(toBasisPoints(150)).toMatchObject({
      ok: false,
      error: { code: "PERCENT_OUT_OF_RANGE" },
    });
    expect(toBasisPoints("abc")).toMatchObject({ ok: false });
  });

  it.each([
    ["4", "4.00"],
    ["4,5", "4.50"],
    ["4.5 m", "4.50"],
    ["12.25m", "12.25"],
  ])("ölçü %s → %s m", (input, expected) => {
    expect(toMeters(input)).toMatchObject({ ok: true, value: expected });
  });

  it("çevrilemeyen ölçü HATA; boş ölçü null", () => {
    expect(toMeters("4x8")).toMatchObject({ ok: false, error: { code: "DIMENSION_UNPARSEABLE" } });
    expect(toMeters("0")).toMatchObject({ ok: false, error: { code: "DIMENSION_NOT_POSITIVE" } });
    expect(toMeters("  ")).toMatchObject({ ok: true, value: null });
  });

  it("slug yeni biçime uymuyorsa HATA (URL'yi kırmamak için otomatik değiştirilmez)", () => {
    expect(toSlug("kas-villa-deniz")).toMatchObject({ ok: true, value: "kas-villa-deniz" });
    expect(toSlug("Kaş-Villa")).toMatchObject({ ok: false, error: { code: "SLUG_INVALID" } });
    expect(toSlug("villa--deniz")).toMatchObject({ ok: false });
    expect(toSlug(null)).toMatchObject({ ok: true, value: null });
  });
});
