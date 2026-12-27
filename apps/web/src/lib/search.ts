import type { SearchApplied } from "./api.ts";

/**
 * Arama adresinin kanonik sorgu dizesi: yalnız UYGULANAN ölçütler, sabit sırada, boş alan yok.
 * JS'siz form boş alanları da gönderir (`?guests=&region=`); site bu adrese 302 ile yönlendirir. Böylece aynı
 * arama tek adreste toplanır (önbellek ve paylaşım), geçersiz parametre adreste kalmaz.
 */
export function searchQuery(a: SearchApplied, page = 1): string {
  const q = new URLSearchParams();
  if (a.checkIn && a.checkOut) {
    q.set("checkIn", a.checkIn);
    q.set("checkOut", a.checkOut);
  }
  if (a.guests !== null) q.set("guests", String(a.guests));
  if (a.guests !== null && a.children) q.set("children", String(a.children));
  if (a.flex && a.checkIn) q.set("flex", "1");
  if (a.regions?.length) q.set("region", a.regions.map((r) => r.slug).join(","));
  if (a.types?.length) q.set("type", a.types.map((x) => x.slug).join(","));
  if (a.bedrooms !== null) q.set("bedrooms", String(a.bedrooms));
  if (a.priceMin !== null) q.set("priceMin", String(a.priceMin));
  if (a.priceMax !== null) q.set("priceMax", String(a.priceMax));
  for (const k of ["heatedPool", "shelteredPool", "childPool", "indoorPool"] as const)
    if (a[k]) q.set(k, "1");
  if (a.features.length) q.set("features", [...a.features].sort().join(","));
  if (a.sort !== "recommended") q.set("sort", a.sort);
  if (a.pageSize && a.pageSize !== 12) q.set("pageSize", String(a.pageSize));
  if (page > 1) q.set("page", String(page));
  return q.toString();
}

/** Villa detayına taşınacak tarih ve kişi (detay sayfası aynı tarihlerle açılır). */
export function stayQuery(a: SearchApplied): string {
  const q = new URLSearchParams();
  if (a.checkIn && a.checkOut) {
    q.set("checkIn", a.checkIn);
    q.set("checkOut", a.checkOut);
  }
  if (a.guests !== null) q.set("guests", String(a.guests));
  if (a.guests !== null && a.children) q.set("children", String(a.children));
  return q.toString();
}

/** Çoklu seçim alanları: formda tekrarlanan ad (onay kutuları) veya virgüllü tek değer olarak gelebilir. */
const LIST_PARAMS = ["features", "region", "type"] as const;

/** Formdan gelen tekrarlı liste alanlarını API'nin beklediği virgüllü tek değere çevirir. */
export function apiSearchParams(input: URLSearchParams): URLSearchParams {
  const out = new URLSearchParams();
  const lists = new Map<string, string[]>();
  for (const [k, v] of input) {
    if ((LIST_PARAMS as readonly string[]).includes(k)) {
      const list = lists.get(k) ?? [];
      list.push(...v.split(","));
      lists.set(k, list);
    } else if (v !== "" && !out.has(k)) out.set(k, v);
  }
  for (const k of LIST_PARAMS) {
    const l = [...new Set((lists.get(k) ?? []).filter(Boolean))];
    if (l.length) out.set(k, l.join(","));
  }
  return out;
}

/** Arama sayfası bağlantıları: uygulanan ölçütler korunur; yalnız sayfa, sıralama veya sayfa boyutu değişir. */
export function searchHref(
  base: string,
  a: SearchApplied,
  next: { page?: number; sort?: SearchApplied["sort"]; pageSize?: number } = {},
): string {
  const q = searchQuery(
    { ...a, sort: next.sort ?? a.sort, pageSize: next.pageSize ?? a.pageSize ?? 12 },
    next.page ?? 1,
  );
  return q ? `${base}?${q}` : base;
}

/** Numaralı sayfalama penceresi: 1 … 4 5 6 … 12 */
export function pageWindow(current: number, total: number): (number | "…")[] {
  const set = new Set(
    [1, total, current - 1, current, current + 1].filter((n) => n >= 1 && n <= total),
  );
  const sorted = [...set].sort((x, y) => x - y);
  const out: (number | "…")[] = [];
  for (const n of sorted) {
    const prev = out.at(-1);
    if (typeof prev === "number" && n - prev > 1) out.push(n - prev === 2 ? prev + 1 : "…");
    out.push(n);
  }
  return out;
}

/** Hiç ölçüt seçilmemiş arama (bölge ve villa tipi sayfaları kendi seçimini ekler). */
export const EMPTY_SEARCH: SearchApplied = {
  checkIn: null,
  checkOut: null,
  guests: null,
  children: 0,
  flex: false,
  bedrooms: null,
  region: null,
  regions: [],
  type: null,
  types: [],
  features: [],
  heatedPool: false,
  childPool: false,
  indoorPool: false,
  shelteredPool: false,
  priceMin: null,
  priceMax: null,
  sort: "recommended",
  pageSize: 12,
};

/**
 * Hızlı villa tipi bağlantısı: seçili tipe basınca kalkar, başka tipe basınca onun yerine geçer; diğer ölçütler
 * korunur. Tek ölçüt tipse tipin kendi sayfasına, hiç ölçüt kalmazsa kiralık villalar sayfasına gider.
 */
export function typeHref(
  paths: { search: string; all: string; type: (slug: string) => string },
  a: SearchApplied,
  type: { slug: string; name: string },
): string {
  const on = a.types.some((x) => x.slug === type.slug);
  const next: SearchApplied = {
    ...a,
    type: null,
    types: on ? a.types.filter((x) => x.slug !== type.slug) : [type],
  };
  const bare = { ...next, sort: "recommended" as const, pageSize: 12 };
  if (searchQuery(bare) === "") return searchHref(paths.all, next);
  if (!on && a.sort === "recommended" && searchQuery({ ...bare, types: [] }) === "")
    return paths.type(type.slug);
  return searchHref(paths.search, next);
}
