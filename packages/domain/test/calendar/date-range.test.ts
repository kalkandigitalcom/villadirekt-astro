import { describe, expect, it } from "vitest";
import {
  containsNight,
  dateRange,
  eachNight,
  findOverlap,
  fromInclusive,
  lastDayOf,
  nightCount,
  overlaps,
} from "../../src/calendar/index.ts";
import { DomainError } from "../../src/errors.ts";
import { d, r } from "../helpers.ts";

describe("DateRange — yarı açık [başlangıç, bitiş)", () => {
  it("en az bir gün olmalı", () => {
    expect(() => dateRange(d("2026-10-05"), d("2026-10-05"))).toThrow(DomainError);
    expect(() => dateRange(d("2026-10-06"), d("2026-10-05"))).toThrow(DomainError);
  });

  it("gece sayısı ve geceler: çıkış günü gece değildir", () => {
    const stay = r("2026-10-05", "2026-10-08");
    expect(nightCount(stay)).toBe(3);
    expect([...eachNight(stay)]).toEqual(["2026-10-05", "2026-10-06", "2026-10-07"]);
    expect(containsNight(stay, d("2026-10-05"))).toBe(true);
    expect(containsNight(stay, d("2026-10-08"))).toBe(false);
  });

  it("kapalı gösterimden dönüşüm: 1–10 Ekim (dahil) = [1 Ekim, 11 Ekim)", () => {
    const period = fromInclusive(d("2026-10-01"), d("2026-10-10"));
    expect(period).toEqual({ start: "2026-10-01", end: "2026-10-11" });
    expect(lastDayOf(period)).toBe("2026-10-10");
    expect(nightCount(fromInclusive(d("2026-10-01"), d("2026-10-01")))).toBe(1);
  });

  it("uç uca aralıklar çakışmaz (1–5 ve 5–10)", () => {
    expect(overlaps(r("2026-10-01", "2026-10-05"), r("2026-10-05", "2026-10-10"))).toBe(false);
    expect(overlaps(r("2026-10-01", "2026-10-06"), r("2026-10-05", "2026-10-10"))).toBe(true);
    expect(overlaps(r("2026-10-02", "2026-10-03"), r("2026-10-01", "2026-10-10"))).toBe(true);
  });

  it("findOverlap: komşu olmayan çakışmayı da bulur", () => {
    const items = [
      { id: "a", period: r("2026-10-01", "2026-10-20") },
      { id: "b", period: r("2026-10-02", "2026-10-03") },
      { id: "c", period: r("2026-10-25", "2026-10-26") },
    ];
    expect(findOverlap(items)?.map((x) => x.id)).toEqual(["a", "b"]);

    const wide = [
      { id: "a", period: r("2026-10-01", "2026-10-20") },
      { id: "b", period: r("2026-10-02", "2026-10-03") },
      { id: "c", period: r("2026-10-05", "2026-10-06") },
    ];
    expect(findOverlap(wide.slice(0, 1).concat(wide.slice(2)))?.map((x) => x.id)).toEqual([
      "a",
      "c",
    ]);
  });

  it("findOverlap: uç uca veya boş liste → null", () => {
    expect(findOverlap([])).toBeNull();
    expect(
      findOverlap([
        { period: r("2026-10-01", "2026-10-05") },
        { period: r("2026-10-05", "2026-10-10") },
      ]),
    ).toBeNull();
  });
});
