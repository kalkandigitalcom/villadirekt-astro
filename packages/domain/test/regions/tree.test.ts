import { describe, expect, it } from "vitest";
import {
  MAX_REGION_DEPTH,
  buildRegionTree,
  isEffectivelyActive,
  pathOf,
  subtreeIds,
  validateRegionMove,
  type RegionNode,
} from "../../src/regions/index.ts";

const n = (id: string, parentId: string | null, sortOrder = 0, isActive = true): RegionNode => ({
  id,
  parentId,
  sortOrder,
  isActive,
});

// Antalya → Kaş → (Kalkan, Bezirgan, Patara); Antalya → Demre, Finike, Kemer
const regions = [
  n("antalya", null),
  n("kas", "antalya", 1),
  n("kalkan", "kas", 1),
  n("bezirgan", "kas", 2),
  n("patara", "kas", 3),
  n("demre", "antalya", 2),
  n("finike", "antalya", 3),
  n("kemer", "antalya", 4),
  n("mugla", null, 1),
  n("fethiye", "mugla"),
];

describe("bölge ağacı", () => {
  it("kardeşleri sıraya göre dizilmiş ağaç kurar", () => {
    const tree = buildRegionTree(regions);
    expect(tree.map((t) => t.region.id)).toEqual(["antalya", "mugla"]);
    const antalya = tree[0]!;
    expect(antalya.children.map((c) => c.region.id)).toEqual(["kas", "demre", "finike", "kemer"]);
    expect(antalya.children[0]!.children.map((c) => [c.region.id, c.depth])).toEqual([
      ["kalkan", 2],
      ["bezirgan", 2],
      ["patara", 2],
    ]);
  });

  it("yol (breadcrumb): Antalya › Kaş › Kalkan", () => {
    expect(pathOf(regions, "kalkan")?.map((r) => r.id)).toEqual(["antalya", "kas", "kalkan"]);
    expect(pathOf(regions, "yok")).toBeNull();
  });

  it("üst bölge filtresi alt bölgeleri de kapsar", () => {
    expect(subtreeIds(regions, "kas").sort()).toEqual(["bezirgan", "kalkan", "kas", "patara"]);
    expect(subtreeIds(regions, "antalya")).toHaveLength(8);
    expect(subtreeIds(regions, "kalkan")).toEqual(["kalkan"]);
    expect(subtreeIds(regions, "yok")).toEqual([]);
  });

  it("üst bölge pasifse alt bölgeler de etkin olarak pasiftir", () => {
    const withPassiveKas = regions.map((r) => (r.id === "kas" ? { ...r, isActive: false } : r));
    expect(isEffectivelyActive(withPassiveKas, "kalkan")).toBe(false);
    expect(isEffectivelyActive(withPassiveKas, "demre")).toBe(true);
    expect(isEffectivelyActive(regions, "kalkan")).toBe(true);
  });

  it("bozuk veride (döngü) sonsuz döngüye girmez", () => {
    const broken = [n("a", "b"), n("b", "a")];
    expect(pathOf(broken, "a")).toBeNull();
    expect(isEffectivelyActive(broken, "a")).toBe(false);
    expect(buildRegionTree(broken)).toEqual([]);
    expect(subtreeIds(broken, "a").sort()).toEqual(["a", "b"]);
  });
});

describe("bölge taşıma doğrulaması", () => {
  it("Kalkan'ı Muğla altına taşımak geçerli", () => {
    expect(validateRegionMove(regions, "kalkan", "mugla")).toEqual({ ok: true, newDepth: 1 });
  });

  it("köke taşımak geçerli", () => {
    expect(validateRegionMove(regions, "kas", null)).toEqual({ ok: true, newDepth: 0 });
  });

  it("kendi altına veya alt bölgesinin altına taşınamaz (döngü)", () => {
    expect(validateRegionMove(regions, "kas", "kas")).toEqual({ ok: false, error: "CYCLE" });
    expect(validateRegionMove(regions, "antalya", "kalkan")).toEqual({ ok: false, error: "CYCLE" });
  });

  it("olmayan bölge veya üst bölge", () => {
    expect(validateRegionMove(regions, "yok", null)).toEqual({ ok: false, error: "NOT_FOUND" });
    expect(validateRegionMove(regions, "kas", "yok")).toEqual({
      ok: false,
      error: "PARENT_NOT_FOUND",
    });
  });

  it("derinlik sınırı alt ağacın en derin noktasına göre kontrol edilir", () => {
    // 0..MAX derinlikte zincir
    const chain = Array.from({ length: MAX_REGION_DEPTH + 1 }, (_, i) =>
      n(`c${i}`, i === 0 ? null : `c${i - 1}`),
    );
    expect(validateRegionMove([...chain, n("x", null)], "x", `c${MAX_REGION_DEPTH - 1}`)).toEqual({
      ok: true,
      newDepth: MAX_REGION_DEPTH,
    });
    expect(validateRegionMove([...chain, n("x", null)], "x", `c${MAX_REGION_DEPTH}`)).toEqual({
      ok: false,
      error: "MAX_DEPTH",
    });
    // iki seviyeli alt ağaç (kas → kalkan) en derin yaprağın altına taşınamaz
    expect(validateRegionMove([...chain, ...regions], "kas", `c${MAX_REGION_DEPTH - 1}`)).toEqual({
      ok: false,
      error: "MAX_DEPTH",
    });
  });
});
