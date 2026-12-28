import { useQuery } from "@tanstack/react-query";
import { get } from "../../lib/api.ts";

export interface RegionNode {
  id: string;
  parentId: string | null;
  sortOrder: number;
  isActive: boolean;
  showInFilter: boolean;
  depth: number;
  latitude: string | null;
  longitude: string | null;
  villaCount: number;
  /** Alt bölgelerdekiler dahil. */
  subtreeVillaCount?: number;
  /** Kendisi ve bütün üstleri açık mı (sitede sayfası var mı). */
  effectivelyActive?: boolean;
  /** Kendi kapağı, yoksa içindeki bir villanın fotoğrafı. */
  photo?: { url: string; largeUrl: string; own: boolean } | null;
  translations: {
    locale: string;
    name: string;
    slug: string;
    description: string | null;
    seoTitle: string | null;
    seoDescription: string | null;
  }[];
  children: RegionNode[];
}

export interface CatalogItem {
  id: string;
  sortOrder: number;
  showOnHomepage?: boolean;
  /** Yalnız özelliklerde: ikon anahtarı (null = addan otomatik). */
  icon?: string | null;
  usage: number;
  translations: { locale: string; name: string; slug?: string }[];
}

export const CATALOG_KINDS = [
  { path: "villa-types", label: "Villa tipleri", slug: true },
  { path: "features", label: "Özellikler", slug: false },
  { path: "house-rules", label: "Ev kuralları", slug: false },
  { path: "price-inclusions", label: "Fiyata dahil", slug: false },
  { path: "distance-places", label: "Mesafe yerleri", slug: false },
] as const;
export type CatalogPath = (typeof CATALOG_KINDS)[number]["path"];

export const useRegions = (enabled = true) =>
  useQuery({
    queryKey: ["regions"],
    queryFn: () => get<RegionNode[]>("/regions"),
    enabled,
    staleTime: 60_000,
  });

export const useCatalog = (path: CatalogPath, enabled = true) =>
  useQuery({
    queryKey: ["catalog", path],
    queryFn: () => get<CatalogItem[]>(`/${path}`),
    enabled,
    staleTime: 60_000,
  });

export const useLocales = () =>
  useQuery({
    queryKey: ["locales"],
    queryFn: () =>
      get<{
        defaultLocale: string;
        items: { code: string; isEnabled: boolean; sortOrder: number }[];
      }>("/settings/locales"),
    staleTime: 300_000,
  });

export interface OwnerRow {
  id: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  email: string | null;
  iban: string | null;
  villaCount?: number;
}
export const useOwners = (enabled = true) =>
  useQuery({
    queryKey: ["owners"],
    queryFn: () => get<OwnerRow[]>("/owners"),
    enabled,
    staleTime: 60_000,
  });

export const nameOf = (t: { locale: string; name: string }[], locale = "tr") =>
  t.find((x) => x.locale === locale)?.name ?? t[0]?.name ?? "—";

/** Ağacı girintili düz listeye çevirir (seçim kutuları için). */
export function flattenRegions(
  nodes: RegionNode[],
  out: { id: string; label: string; node: RegionNode }[] = [],
) {
  for (const n of nodes) {
    out.push({ id: n.id, label: `${"— ".repeat(n.depth)}${nameOf(n.translations)}`, node: n });
    flattenRegions(n.children, out);
  }
  return out;
}
