import { describe, expect, it } from "vitest";
import type { Block } from "../../src/availability/index.ts";
import { findShortGaps } from "../../src/stay-rules/index.ts";
import { d, r } from "../helpers.ts";

let n = 0;
const block = (start: string, end: string): Block => ({
  id: String(n++),
  kind: "reservation",
  period: r(start, end),
});
const today = d("2026-06-01");

describe("kısa boşluklar (2–6 gece, iki dolu dönem arası)", () => {
  it("2 ve 6 gecelik boşlukları bulur; 1 ve 7 gecelikleri almaz", () => {
    const gaps = findShortGaps(
      [
        block("2026-06-05", "2026-06-10"),
        block("2026-06-12", "2026-06-15"), // 2 gece
        block("2026-06-21", "2026-06-25"), // 6 gece
        block("2026-06-26", "2026-06-28"), // 1 gece
        block("2026-07-05", "2026-07-08"), // 7 gece
      ],
      today,
    );
    expect(gaps.map((g) => [g.period.start, g.period.end, g.nights])).toEqual([
      ["2026-06-10", "2026-06-12", 2],
      ["2026-06-15", "2026-06-21", 6],
    ]);
  });

  it("uç uca ve çakışan bloklar tek dönem sayılır", () => {
    const gaps = findShortGaps(
      [
        block("2026-06-05", "2026-06-08"),
        block("2026-06-08", "2026-06-10"),
        block("2026-06-09", "2026-06-11"),
        block("2026-06-14", "2026-06-20"),
      ],
      today,
    );
    expect(gaps.map((g) => g.nights)).toEqual([3]);
  });

  it("kova: boşluğun başladığı ay", () => {
    const [gap] = findShortGaps(
      [block("2026-06-20", "2026-06-29"), block("2026-07-02", "2026-07-10")],
      today,
    );
    expect(gap).toMatchObject({ nights: 3, month: "2026-06-01" });
  });

  it("bugünden önce başlayan boşluk alınmaz", () => {
    expect(
      findShortGaps([block("2026-05-20", "2026-05-30"), block("2026-06-03", "2026-06-10")], today),
    ).toEqual([]);
  });

  it("6 aylık ufku aşan boşluk alınmaz; ufuk içi alınır", () => {
    // ufuk = 1 Aralık 2026; ufukta veya sonrasında başlayan blok dikkate alınmaz
    expect(
      findShortGaps([block("2026-11-20", "2026-11-28"), block("2026-12-01", "2026-12-10")], today),
    ).toEqual([]);
    expect(
      findShortGaps([block("2026-11-20", "2026-11-27"), block("2026-11-30", "2026-12-10")], today),
    ).toHaveLength(1);
  });

  it("son dönemden sonraki açık uç ve tek blok boşluk değildir", () => {
    expect(findShortGaps([block("2026-06-05", "2026-06-10")], today)).toEqual([]);
    expect(findShortGaps([], today)).toEqual([]);
  });
});
