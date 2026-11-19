import { describe, expect, it } from "vitest";
import type { Block } from "../../src/availability/index.ts";
import { evaluateStayRules } from "../../src/stay-rules/index.ts";
import { d, r } from "../helpers.ts";

const block = (start: string, end: string): Block => ({
  id: `${start}`,
  kind: "reservation",
  period: r(start, end),
});
const today = d("2026-10-01");

const evaluate = (
  start: string,
  end: string,
  blocks: Block[],
  minNights: number | null,
  orphan = false,
) =>
  evaluateStayRules({ stay: r(start, end), blocks, minNights, today, orphanRuleEnabled: orphan });

describe("minimum konaklama", () => {
  it("minimum ≤ 1 veya tanımsızsa kural yok", () => {
    expect(evaluate("2026-10-10", "2026-10-11", [], null)).toMatchObject({
      ok: true,
      minNights: 0,
    });
    expect(evaluate("2026-10-10", "2026-10-11", [], 1)).toMatchObject({ ok: true, minNights: 0 });
  });

  it("gece < minimum ise ihlal; eşit veya fazlaysa geçerli", () => {
    expect(evaluate("2026-10-10", "2026-10-13", [], 5)).toMatchObject({
      ok: false,
      violations: ["MIN_STAY"],
    });
    expect(evaluate("2026-10-10", "2026-10-15", [], 5).ok).toBe(true);
  });

  describe("boşluk doldurma istisnası", () => {
    // 15 Ekim çıkış, 17 Ekim giriş → 2 gecelik boşluk
    const around = [block("2026-10-10", "2026-10-15"), block("2026-10-17", "2026-10-20")];

    it("boşluğu tam dolduran seçim minimumdan kısa da olsa geçerli (15 → 17)", () => {
      expect(evaluate("2026-10-15", "2026-10-17", around, 5)).toMatchObject({
        ok: true,
        gapFill: true,
      });
    });

    it("kısmi seçim istisna almaz (15 → 16, 16 → 17)", () => {
      expect(evaluate("2026-10-15", "2026-10-16", around, 5).ok).toBe(false);
      expect(evaluate("2026-10-16", "2026-10-17", around, 5).ok).toBe(false);
    });

    it("sol sınır bugün olabilir: bugün → sonraki giriş", () => {
      expect(
        evaluate("2026-10-01", "2026-10-03", [block("2026-10-03", "2026-10-10")], 5),
      ).toMatchObject({ ok: true, gapFill: true });
    });

    it("sağ sınır mutlaka bir giriş olmalı", () => {
      expect(evaluate("2026-10-20", "2026-10-22", around, 5).ok).toBe(false);
    });

    it("dolu dönemle çakışan seçim istisna almaz", () => {
      expect(evaluate("2026-10-14", "2026-10-17", around, 5).violations).toContain("MIN_STAY");
    });
  });
});

describe("orphan-gap kuralı", () => {
  const blocks = [block("2026-10-10", "2026-10-15"), block("2026-10-25", "2026-10-30")];

  it("kapalıyken kontrol edilmez", () => {
    expect(evaluate("2026-10-17", "2026-10-22", blocks, 3, false).ok).toBe(true);
  });

  it("önünde 2 gece bırakan seçim (min 3) reddedilir", () => {
    const res = evaluate("2026-10-17", "2026-10-22", blocks, 3, true);
    expect(res.violations).toEqual(["ORPHAN_GAP_BEFORE"]);
    expect(res.gapBefore).toBe(2);
  });

  it("arkasında 2 gece bırakan seçim reddedilir", () => {
    expect(evaluate("2026-10-15", "2026-10-23", blocks, 3, true).violations).toEqual([
      "ORPHAN_GAP_AFTER",
    ]);
  });

  it("bloğa dayanan veya ≥ minimum boşluk bırakan seçim geçerli", () => {
    expect(evaluate("2026-10-15", "2026-10-20", blocks, 3, true).ok).toBe(true);
    expect(evaluate("2026-10-18", "2026-10-22", blocks, 3, true).ok).toBe(true);
  });

  it("boşluğun tamamını dolduran seçim geçerli", () => {
    expect(evaluate("2026-10-15", "2026-10-25", blocks, 3, true).ok).toBe(true);
  });

  it("önündeki boşluk bugüne kadar sayılır (geçmiş satılamaz)", () => {
    // bugün 1 Ekim; seçim 3 Ekim → önünde 1–2 Ekim = 2 gece < 3
    expect(evaluate("2026-10-03", "2026-10-08", [], 3, true).violations).toEqual([
      "ORPHAN_GAP_BEFORE",
    ]);
    // seçim bugün başlıyorsa önünde boşluk yok
    expect(evaluate("2026-10-01", "2026-10-05", [], 3, true).ok).toBe(true);
  });

  it("arkada sınır yoksa boşluk minimuma ulaşır, sorun değil", () => {
    expect(
      evaluate("2026-10-15", "2026-10-18", [block("2026-10-10", "2026-10-15")], 3, true).ok,
    ).toBe(true);
  });

  it("minimum < 2 iken kural uygulanmaz", () => {
    expect(evaluate("2026-10-17", "2026-10-22", blocks, 1, true).ok).toBe(true);
  });
});
