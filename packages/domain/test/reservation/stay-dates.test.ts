import { describe, expect, it } from "vitest";
import {
  DEFAULT_MAX_STAY_NIGHTS,
  adminStayPolicy,
  isValidMaxStayNightsSetting,
  parseStay,
  publicStayPolicy,
} from "../../src/reservation/index.ts";
import { d } from "../helpers.ts";

const today = d("2026-11-20");
const pub = publicStayPolicy(today);
const admin = adminStayPolicy(today);

describe("public rezervasyon tarih doğrulaması", () => {
  it("geçerli aralık", () => {
    expect(parseStay("2026-11-20", "2026-11-25", pub)).toEqual({
      ok: true,
      stay: { start: "2026-11-20", end: "2026-11-25" },
    });
  });

  it.each([
    [undefined, "2026-11-25", "REQUIRED"],
    ["", "2026-11-25", "REQUIRED"],
    ["2026/11/21", "2026-11-25", "INVALID_FORMAT"],
    ["2026-02-30", "2026-11-25", "INVALID_FORMAT"],
    ["2026-11-21T00:00", "2026-11-25", "INVALID_FORMAT"],
    ["2026-11-25", "2026-11-25", "INVALID_RANGE"],
    ["2026-11-26", "2026-11-25", "INVALID_RANGE"],
    ["2026-11-19", "2026-11-25", "IN_PAST"],
    ["2026-11-21", "2027-03-01", "TOO_LONG"],
  ])("%s → %s: %s", (start, end, error) => {
    expect(parseStay(start, end, pub)).toEqual({ ok: false, error });
  });

  it("varsayılan azami gece 90; sınırda kabul edilir", () => {
    expect(DEFAULT_MAX_STAY_NIGHTS).toBe(90);
    expect(parseStay("2026-12-01", "2027-03-01", pub).ok).toBe(true);
  });
});

describe("azami gece bir sistem parametresidir", () => {
  it("ayardan gelen değer uygulanır", () => {
    const strict = publicStayPolicy(today, 14);
    expect(parseStay("2026-12-01", "2026-12-15", strict).ok).toBe(true);
    expect(parseStay("2026-12-01", "2026-12-16", strict)).toEqual({ ok: false, error: "TOO_LONG" });
    expect(parseStay("2026-12-01", "2027-06-01", publicStayPolicy(today, 365)).ok).toBe(true);
  });

  it("ayar değeri 1–365 arası tam sayı olmalı", () => {
    expect(isValidMaxStayNightsSetting(90)).toBe(true);
    expect(isValidMaxStayNightsSetting(1)).toBe(true);
    expect(isValidMaxStayNightsSetting(365)).toBe(true);
    for (const bad of [0, -5, 366, 30.5, Number.NaN, "90", null]) {
      expect(isValidMaxStayNightsSetting(bad)).toBe(false);
    }
  });
});

describe("admin kaydı", () => {
  it("geçmiş tarihli rezervasyon girilebilir", () => {
    expect(parseStay("2026-08-01", "2026-08-08", admin)).toEqual({
      ok: true,
      stay: { start: "2026-08-01", end: "2026-08-08" },
    });
  });

  it("biçim, aralık ve azami gece kuralları admin için de geçerli", () => {
    expect(parseStay("2026/08/01", "2026-08-08", admin)).toEqual({
      ok: false,
      error: "INVALID_FORMAT",
    });
    expect(parseStay("2026-08-08", "2026-08-01", admin)).toEqual({
      ok: false,
      error: "INVALID_RANGE",
    });
    expect(parseStay("2026-01-01", "2026-06-01", admin)).toEqual({ ok: false, error: "TOO_LONG" });
  });
});
