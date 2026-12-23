import { describe, expect, it } from "vitest";
import {
  buildRegionTree,
  isCovered,
  isPartial,
  normalizeSelection,
  orderedSelection,
  toggleRegion,
} from "../src/lib/region-tree.ts";

/** Bölge ağacı seçimi: üst bölge altlarını kapsar; seçim kanonik (adres kısa). */
const flat = [
  { slug: "kalkan", name: "Kalkan", depth: 0 },
  { slug: "islamlar", name: "İslamlar", depth: 1 },
  { slug: "yukari", name: "Yukarı İslamlar", depth: 2 },
  { slug: "kiziltas", name: "Kızıltaş", depth: 1 },
  { slug: "kas", name: "Kaş", depth: 0 },
];
const tree = buildRegionTree(flat);
const node = (s: string) => tree.bySlug.get(s)!;
const pick = (...s: string[]) =>
  s.reduce((sel, x) => toggleRegion(node(x), sel), new Set<string>());

describe("bölge ağacı", () => {
  it("düz listeden ağaç (derinliğe göre)", () => {
    expect(tree.roots.map((r) => r.slug)).toEqual(["kalkan", "kas"]);
    expect(node("kalkan").children.map((c) => c.slug)).toEqual(["islamlar", "kiziltas"]);
    expect(node("yukari").parent?.slug).toBe("islamlar");
  });
  it("üst bölge seçilince altlar kapsanır ve ayrı tutulmaz", () => {
    const sel = pick("yukari", "kalkan");
    expect([...sel]).toEqual(["kalkan"]);
    expect(isCovered(node("yukari"), sel)).toBe(true);
  });
  it("kapsanan alt kaldırılınca üst yerine kalan kardeşler seçili kalır (her düzeyde)", () => {
    const sel = toggleRegion(node("yukari"), pick("kalkan"));
    expect(orderedSelection(flat, sel)).toEqual(["kiziltas"]);
    expect(isPartial(node("kalkan"), sel)).toBe(true);
    expect(isCovered(node("islamlar"), sel)).toBe(false);
    const sel2 = toggleRegion(node("kiziltas"), pick("kalkan"));
    expect(orderedSelection(flat, sel2)).toEqual(["islamlar"]);
    expect(isPartial(node("kalkan"), sel2)).toBe(true);
  });
  it("tüm altlar seçilse de üst bölgeye toplanmaz (üstün kendi villaları olabilir)", () => {
    expect(orderedSelection(flat, pick("islamlar", "kiziltas"))).toEqual(["islamlar", "kiziltas"]);
  });
  it("başlangıç seçimi kanonik: bilinmeyen ve üstü seçili alt atılır", () => {
    expect(
      orderedSelection(flat, normalizeSelection(tree, ["yukari", "kalkan", "x", "kas"])),
    ).toEqual(["kalkan", "kas"]);
  });
});
