/**
 * HİYERARŞİK BÖLGELER (saf).
 *
 * Bölge ağacı veritabanında `parent_id` ile tutulur; veritabanı döngüyü ve derinlik
 * sınırını ZORLAR. Bu modül aynı kuralları tarayıcıda anında geri bildirim ve
 * API'de ön doğrulama için uygular; nihai karar veritabanınındır.
 *
 * Derinlik 0'dan başlar (kök). En fazla MAX_REGION_DEPTH + 1 seviye.
 *   0 Antalya → 1 Kaş → 2 Kalkan → …
 */
export const MAX_REGION_DEPTH = 5;

export interface RegionNode {
  readonly id: string;
  readonly parentId: string | null;
  readonly sortOrder: number;
  readonly isActive: boolean;
}

export interface RegionTreeNode<T extends RegionNode = RegionNode> {
  readonly region: T;
  readonly depth: number;
  readonly children: readonly RegionTreeNode<T>[];
}

function index<T extends RegionNode>(nodes: readonly T[]): Map<string, T> {
  return new Map(nodes.map((n) => [n.id, n]));
}

/** Kökten bölgeye kadar atalar (bölge dahil). Bozuk veride (döngü/eksik üst) null. */
export function pathOf<T extends RegionNode>(
  nodes: readonly T[] | Map<string, T>,
  id: string,
): T[] | null {
  const byId = nodes instanceof Map ? nodes : index(nodes);
  const path: T[] = [];
  const seen = new Set<string>();
  let current = byId.get(id);
  while (current) {
    if (seen.has(current.id)) return null;
    seen.add(current.id);
    path.unshift(current);
    if (current.parentId === null) return path;
    current = byId.get(current.parentId);
  }
  return null;
}

/** Bölge ve TÜM alt bölgelerinin kimlikleri (filtre: üst bölge seçilince alt bölgeler dahil). */
export function subtreeIds(nodes: readonly RegionNode[], rootId: string): string[] {
  const children = new Map<string, string[]>();
  for (const n of nodes) {
    if (n.parentId === null) continue;
    const list = children.get(n.parentId) ?? [];
    list.push(n.id);
    children.set(n.parentId, list);
  }
  if (!nodes.some((n) => n.id === rootId)) return [];
  const result: string[] = [];
  const stack = [rootId];
  const seen = new Set<string>();
  while (stack.length > 0) {
    const id = stack.pop() as string;
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(id);
    stack.push(...(children.get(id) ?? []));
  }
  return result;
}

/**
 * Bölge kendisi ve tüm üstleri aktifse "etkin aktif"tir. Üst bölge pasife alınınca
 * alt bölgeler de site arayüzünde (filtre, menü, bölge sayfası) gizlenir.
 */
export function isEffectivelyActive(nodes: readonly RegionNode[], id: string): boolean {
  const path = pathOf(nodes, id);
  return path !== null && path.every((n) => n.isActive);
}

/** Düz listeden sıralı ağaç (kardeşler `sortOrder`, eşitse kimlik). Admin ağaç görünümü için. */
export function buildRegionTree<T extends RegionNode>(nodes: readonly T[]): RegionTreeNode<T>[] {
  const children = new Map<string | null, T[]>();
  for (const n of nodes) {
    const list = children.get(n.parentId) ?? [];
    list.push(n);
    children.set(n.parentId, list);
  }
  const sort = (list: T[]) =>
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  const build = (parentId: string | null, depth: number, seen: Set<string>): RegionTreeNode<T>[] =>
    sort([...(children.get(parentId) ?? [])])
      .filter((n) => !seen.has(n.id))
      .map((region) => {
        const next = new Set(seen).add(region.id);
        return { region, depth, children: build(region.id, depth + 1, next) };
      });
  return build(null, 0, new Set());
}

/** Alt ağacın yüksekliği (yalnız kök = 0). */
function subtreeHeight(nodes: readonly RegionNode[], rootId: string): number {
  const byId = index(nodes);
  const rootPath = pathOf(byId, rootId);
  if (!rootPath) return 0;
  let height = 0;
  for (const id of subtreeIds(nodes, rootId)) {
    const p = pathOf(byId, id);
    if (p) height = Math.max(height, p.length - rootPath.length);
  }
  return height;
}

export type RegionMoveError = "NOT_FOUND" | "PARENT_NOT_FOUND" | "CYCLE" | "MAX_DEPTH";

/**
 * Bölgeyi başka bir üst bölge altına (veya köke) taşıma doğrulaması:
 * - kendisinin altına veya kendi alt bölgelerinden birinin altına taşınamaz (döngü)
 * - taşındıktan sonra alt ağacın en derin bölgesi MAX_REGION_DEPTH'i aşamaz
 */
export function validateRegionMove(
  nodes: readonly RegionNode[],
  regionId: string,
  newParentId: string | null,
): { ok: true; newDepth: number } | { ok: false; error: RegionMoveError } {
  const byId = index(nodes);
  if (!byId.has(regionId)) return { ok: false, error: "NOT_FOUND" };
  let newDepth = 0;
  if (newParentId !== null) {
    if (!byId.has(newParentId)) return { ok: false, error: "PARENT_NOT_FOUND" };
    if (subtreeIds(nodes, regionId).includes(newParentId)) return { ok: false, error: "CYCLE" };
    const parentPath = pathOf(byId, newParentId);
    if (!parentPath) return { ok: false, error: "CYCLE" };
    newDepth = parentPath.length;
  }
  if (newDepth + subtreeHeight(nodes, regionId) > MAX_REGION_DEPTH)
    return { ok: false, error: "MAX_DEPTH" };
  return { ok: true, newDepth };
}
