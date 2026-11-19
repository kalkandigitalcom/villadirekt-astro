import { describe, expect, it } from "vitest";
import { parsePublicStay } from "../../src/reservation/index.ts";
import { d } from "../helpers.ts";

const today = d("2026-11-20");

describe("public rezervasyon tarih doğrulaması", () => {
  it("geçerli aralık", () => {
    expect(parsePublicStay("2026-11-20", "2026-11-25", today)).toEqual({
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
    expect(parsePublicStay(start, end, today)).toEqual({ ok: false, error });
  });

  it("90 gece sınırda kabul edilir", () => {
    expect(parsePublicStay("2026-12-01", "2027-03-01", today).ok).toBe(true);
  });
});
