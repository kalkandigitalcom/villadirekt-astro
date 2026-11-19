import { describe, expect, it } from "vitest";
import {
  findConflicts,
  isAvailable,
  isNightOccupied,
  isPastExternalEvent,
  mergeBlocks,
  occupiedNights,
  type Block,
} from "../../src/availability/index.ts";
import { d, r } from "../helpers.ts";

const block = (
  id: string,
  start: string,
  end: string,
  kind: Block["kind"] = "reservation",
): Block => ({
  id,
  kind,
  period: r(start, end),
});

const blocks = [
  block("res-1", "2026-10-01", "2026-10-05"),
  block("owner-1", "2026-10-10", "2026-10-12", "owner"),
  block("ext-1", "2026-10-20", "2026-10-25", "external"),
];

describe("çakışma (yarı açık)", () => {
  it("uç uca konaklama çakışmaz: 5 Ekim çıkış = 5 Ekim giriş", () => {
    expect(isAvailable(r("2026-10-05", "2026-10-10"), blocks)).toBe(true);
  });

  it("bir gece bile örtüşürse çakışır; tüm blok türleri takvimi kapatır", () => {
    expect(findConflicts(r("2026-10-04", "2026-10-06"), blocks).map((b) => b.id)).toEqual([
      "res-1",
    ]);
    expect(findConflicts(r("2026-10-11", "2026-10-21"), blocks).map((b) => b.id)).toEqual([
      "owner-1",
      "ext-1",
    ]);
  });

  it("düzenlenen kaydın kendi bloğu yok sayılır", () => {
    expect(isAvailable(r("2026-10-02", "2026-10-06"), blocks, { ignoreIds: ["res-1"] })).toBe(true);
  });
});

describe("harici olay geçmiş kuralı", () => {
  it("çıkışı bugünden önceyse geçmiş; bugün çıkışlı olay korunur", () => {
    expect(isPastExternalEvent(r("2026-11-10", "2026-11-19"), d("2026-11-20"))).toBe(true);
    expect(isPastExternalEvent(r("2026-11-10", "2026-11-20"), d("2026-11-20"))).toBe(false);
    expect(isPastExternalEvent(r("2026-11-18", "2026-11-25"), d("2026-11-20"))).toBe(false);
  });
});

describe("blok birleştirme ve dolu geceler", () => {
  it("çakışan ve uç uca bloklar tek ada olur", () => {
    const islands = mergeBlocks([
      block("a", "2026-10-10", "2026-10-12"),
      block("b", "2026-10-01", "2026-10-05"),
      block("c", "2026-10-05", "2026-10-07"),
      block("d", "2026-10-03", "2026-10-04"),
    ]);
    expect(islands).toEqual([r("2026-10-01", "2026-10-07"), r("2026-10-10", "2026-10-12")]);
    expect(mergeBlocks([])).toEqual([]);
  });

  it("dolu geceler; pencere ile sınırlandırma", () => {
    expect([...occupiedNights([block("a", "2026-10-01", "2026-10-03")])]).toEqual([
      "2026-10-01",
      "2026-10-02",
    ]);
    const windowed = occupiedNights(blocks, r("2026-10-04", "2026-10-11"));
    expect([...windowed]).toEqual(["2026-10-04", "2026-10-10"]);
    expect(isNightOccupied(d("2026-10-04"), blocks)).toBe(true);
    expect(isNightOccupied(d("2026-10-05"), blocks)).toBe(false);
  });
});
