/**
 * PUBLIC SİTE ADRES YAPISI (Faz 8, ADR 0016) — API (sitemap, yönlendirme hedefleri) ve site aynı kuralı kullanır.
 *
 * Her adres dil önekiyle başlar (`/tr/…`, `/en/…`); kök `/` varsayılan dile yönlenir. Bölüm adları dile göre
 * yerelleştirilir (SEO). Tanımsız diller İngilizce bölüm adlarını kullanır. CMS sayfaları dil kökündedir
 * (`/tr/hakkimizda`); bu yüzden bölüm adları sayfa slug'ı olarak kullanılamaz (ayrılmış slug'lar).
 */
export type RouteKind =
  | "home"
  | "villa"
  | "region"
  | "villa_type"
  | "page"
  | "blog"
  | "blog_post"
  | "blog_category"
  | "reservation_check"
  | "private_villa"
  | "shared_list";

const SEGMENTS = {
  tr: {
    villa: "villa",
    region: "bolge",
    villa_type: "villa-tipi",
    blog: "blog",
    blog_category: "kategori",
    reservation_check: "rezervasyon-kontrol",
    private_villa: "ozel-villa",
    shared_list: "villa-listesi",
  },
  en: {
    villa: "villa",
    region: "region",
    villa_type: "villa-type",
    blog: "blog",
    blog_category: "category",
    reservation_check: "reservation-check",
    private_villa: "private-villa",
    shared_list: "villa-list",
  },
} as const;
type Segments = (typeof SEGMENTS)["en"];

export function routeSegments(locale: string): { [K in keyof Segments]: string } {
  return locale in SEGMENTS ? SEGMENTS[locale as keyof typeof SEGMENTS] : SEGMENTS.en;
}

/** Site içi yol. `key` slug veya token'dır (gerekenlerde zorunlu). */
export function sitePath(locale: string, kind: RouteKind, key?: string): string {
  const s = routeSegments(locale);
  const need = (k: string | undefined) => {
    if (!k) throw new Error(`sitePath: ${kind} için anahtar gerekli`);
    return encodeURIComponent(k);
  };
  switch (kind) {
    case "home":
      return `/${locale}/`;
    case "page":
      return `/${locale}/${need(key)}`;
    case "blog":
      return `/${locale}/${s.blog}`;
    case "blog_post":
      return `/${locale}/${s.blog}/${need(key)}`;
    case "blog_category":
      return `/${locale}/${s.blog}/${s.blog_category}/${need(key)}`;
    case "reservation_check":
      return `/${locale}/${s.reservation_check}`;
    default:
      return `/${locale}/${s[kind]}/${need(key)}`;
  }
}

/** CMS sayfası slug'ı olamayacak adlar: tüm dillerdeki bölüm adları ve teknik yollar. */
export const RESERVED_PAGE_SLUGS: ReadonlySet<string> = new Set([
  ...Object.values(SEGMENTS).flatMap((s) => Object.values(s)),
  "api",
  "admin",
  "sitemap",
  "robots",
  "favicon",
  "assets",
]);

export function isReservedPageSlug(slug: string): boolean {
  return RESERVED_PAGE_SLUGS.has(slug) || slug.startsWith("_");
}
