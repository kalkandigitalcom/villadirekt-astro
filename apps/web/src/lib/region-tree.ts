/**
 * Bölge ağacı seçimi (üst/alt bölge). API düz listeyi ağaç sırasında ve derinlikle verir.
 *
 * Seçim KANONİK tutulur: bir üst bölge seçiliyse altları ayrıca tutulmaz (üst bölge altlarını kapsar; adres kısa
 * kalır). Kuralları:
 * - Üst bölge işaretlenir → altlarının ayrı seçimleri silinir.
 * - Seçili üst bölgenin bir altının işareti kaldırılır → üst bölge yerine kalan kardeşleri seçili olur.
 * - Altların hepsi seçilse de üst bölgeye TOPLANMAZ: üst bölgenin kendine bağlı villaları da olabilir.
 * Görünüm: üst bölge seçiliyse altlar da işaretli görünür; altlardan bazıları seçiliyse üst bölge "kısmen".
 */
export interface FlatRegion {
  slug: string;
  name: string;
  depth: number;
  villaCount?: number;
}

export interface RegionNode {
  slug: string;
  name: string;
  depth: number;
  count: number | null;
  parent: RegionNode | null;
  children: RegionNode[];
}

export function buildRegionTree(flat: readonly FlatRegion[]): {
  roots: RegionNode[];
  bySlug: Map<string, RegionNode>;
} {
  const roots: RegionNode[] = [];
  const bySlug = new Map<string, RegionNode>();
  const stack: RegionNode[] = [];
  for (const r of flat) {
    while (stack.length && (stack.at(-1)?.depth ?? -1) >= r.depth) stack.pop();
    const parent = stack.at(-1) ?? null;
    const node: RegionNode = {
      slug: r.slug,
      name: r.name,
      depth: r.depth,
      count: r.villaCount ?? null,
      parent,
      children: [],
    };
    (parent ? parent.children : roots).push(node);
    bySlug.set(r.slug, node);
    stack.push(node);
  }
  return { roots, bySlug };
}

const ancestors = (n: RegionNode) => {
  const out: RegionNode[] = [];
  for (let p = n.parent; p; p = p.parent) out.push(p);
  return out;
};
const descendants = (n: RegionNode): RegionNode[] =>
  n.children.flatMap((c) => [c, ...descendants(c)]);

/** Bölge (kendisi veya bir üstü seçili olduğu için) kapsanıyor mu. */
export function isCovered(n: RegionNode, sel: ReadonlySet<string>): boolean {
  return sel.has(n.slug) || ancestors(n).some((a) => sel.has(a.slug));
}

/** Kapsanmıyor ama altlarından en az biri seçili ("kısmen"). */
export function isPartial(n: RegionNode, sel: ReadonlySet<string>): boolean {
  return !isCovered(n, sel) && descendants(n).some((d) => sel.has(d.slug));
}

/** Seçili alt bölge sayısı (kapsama dahil) — grup başlığında gösterilir. */
export function coveredCount(n: RegionNode, sel: ReadonlySet<string>): number {
  return [n, ...descendants(n)].filter((x) => isCovered(x, sel)).length;
}

export function toggleRegion(n: RegionNode, sel: ReadonlySet<string>): Set<string> {
  const next = new Set(sel);
  if (isCovered(n, next)) {
    // Kapsayan en yakın seçimi (kendisi veya üstü) kaldır; aradaki kardeşleri ayrı ayrı seçili bırak.
    let cur: RegionNode = n;
    while (!next.has(cur.slug) && cur.parent) {
      const parent: RegionNode = cur.parent;
      for (const sib of parent.children) if (sib !== cur) next.add(sib.slug);
      cur = parent;
    }
    next.delete(cur.slug);
  } else {
    for (const d of descendants(n)) next.delete(d.slug);
    next.add(n.slug);
  }
  return next;
}

/** Ağaç sırasında seçili kanonik bölgeler (adrese yazılan). */
export function orderedSelection(flat: readonly FlatRegion[], sel: ReadonlySet<string>): string[] {
  return flat.map((r) => r.slug).filter((s) => sel.has(s));
}

/** Başlangıç seçimini kanonikleştirir (bilinmeyen atılır; üstü seçili alt atılır). */
export function normalizeSelection(
  tree: { bySlug: Map<string, RegionNode> },
  slugs: readonly string[],
): Set<string> {
  let sel = new Set<string>();
  for (const s of slugs) {
    const n = tree.bySlug.get(s);
    if (n && !isCovered(n, sel)) sel = toggleRegion(n, sel);
  }
  return sel;
}

/** Türkçe harf farkı gözetmeden karşılaştırma ("uzumlu" → "Üzümlü", "ISLAMLAR" → "İslamlar"). */
const fold = (s: string) =>
  s.toLocaleLowerCase("tr").replaceAll("ı", "i").normalize("NFD").replace(/\p{M}/gu, "");

/**
 * Bölge araması. Boş aramada hepsi, villası çok olan önce. Arama varken: adı böyle başlayan, sonra adında geçen,
 * sonra üst bölgesinin adında geçen; eşitlikte villası çok olan önce.
 */
export function matchRegions(nodes: readonly RegionNode[], query: string): RegionNode[] {
  const q = fold(query.trim());
  const rank = (n: RegionNode) => {
    if (!q) return 0;
    const name = fold(n.name);
    if (name.startsWith(q)) return 0;
    if (name.includes(q)) return 1;
    return ancestors(n).some((a) => fold(a.name).includes(q)) ? 2 : null;
  };
  return nodes
    .flatMap((node) => {
      const r = rank(node);
      return r === null ? [] : [{ node, r }];
    })
    .sort((a, b) => a.r - b.r || (b.node.count ?? 0) - (a.node.count ?? 0))
    .map((x) => x.node);
}
