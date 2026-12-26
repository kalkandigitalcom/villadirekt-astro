/**
 * PUBLIC SİTE ADRES YAPISI (Faz 8, ADR 0016) — API (sitemap, yönlendirme hedefleri) ve site aynı kuralı kullanır.
 *
 * Her adres dil önekiyle başlar (`/tr/…`, `/en/…`, `/de/…`); kök `/` varsayılan dile yönlenir. Bölüm adları dile göre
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
  | "search"
  | "all_villas"
  | "short_stays"
  | "booking_request"
  | "contact"
  | "offer_request"
  | "private_villa"
  | "shared_list"
  | "favorites"
  | "shared_favorites";

const SEGMENTS = {
  tr: {
    villa: "villa",
    region: "bolge",
    villa_type: "villa-tipi",
    blog: "blog",
    blog_category: "kategori",
    reservation_check: "rezervasyon-kontrol",
    search: "arama",
    all_villas: "kiralik-villalar",
    short_stays: "kisa-sureli-tarihler",
    booking_request: "rezervasyon-talebi",
    contact: "iletisim",
    offer_request: "teklif-al",
    private_villa: "ozel-villa",
    shared_list: "villa-listesi",
    favorites: "favoriler",
    shared_favorites: "favori-listesi",
  },
  en: {
    villa: "villa",
    region: "region",
    villa_type: "villa-type",
    blog: "blog",
    blog_category: "category",
    reservation_check: "reservation-check",
    search: "search",
    all_villas: "villas-for-rent",
    short_stays: "short-stays",
    booking_request: "booking-request",
    contact: "contact",
    offer_request: "get-an-offer",
    private_villa: "private-villa",
    shared_list: "villa-list",
    favorites: "favorites",
    shared_favorites: "favorite-list",
  },
  // Almanca: villadirekt.com'un mevcut bölüm adlarıyla aynı (villentypen, regionen, villen, suche…).
  de: {
    villa: "villa",
    region: "regionen",
    villa_type: "villentypen",
    blog: "blog",
    blog_category: "kategorie",
    reservation_check: "buchungsstatus",
    search: "suche",
    all_villas: "villen",
    short_stays: "kurzaufenthalte",
    booking_request: "buchungsanfrage",
    contact: "kontakt",
    offer_request: "angebot-anfragen",
    private_villa: "private-villa",
    shared_list: "villenliste",
    favorites: "favoriten",
    shared_favorites: "favoritenliste",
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
    case "search":
      return `/${locale}/${s.search}`;
    case "all_villas":
      return `/${locale}/${s.all_villas}`;
    case "short_stays":
      return `/${locale}/${s.short_stays}`;
    case "booking_request":
      return `/${locale}/${s.booking_request}`;
    case "contact":
      return `/${locale}/${s.contact}`;
    case "offer_request":
      return `/${locale}/${s.offer_request}`;
    case "favorites":
      return `/${locale}/${s.favorites}`;
    default:
      return `/${locale}/${s[kind]}/${need(key)}`;
  }
}

/** Anahtar (slug) istemeyen bölümler. */
const FIXED_KINDS = [
  "blog",
  "reservation_check",
  "search",
  "all_villas",
  "short_stays",
  "booking_request",
  "contact",
  "offer_request",
  "favorites",
] as const satisfies readonly RouteKind[];

/**
 * Panelde elle yazılmış site içi bağlantıyı (menü, vitrin butonları) gösterilen dile çevirir; tek adres, birden çok dil:
 * `/`, `/iletisim`, `/tr/iletisim` veya `kiralik-villalar` → Almanca sitede `/de/`, `/de/kontakt`, `/de/villen`.
 * Yalnız sabit bölümler çevrilir; diğer yollar olduğu gibi kalır (baştaki `/` eksikse eklenir ki bulunulan
 * sayfaya göre çözülmesin). `#` bağlantısız başlıktır: null.
 */
export function localizeHref(locale: string, href: string): string | null {
  if (href === "" || href === "#") return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return href;
  const at = href.search(/[?#]/);
  const path = at < 0 ? href : href.slice(0, at);
  const suffix = at < 0 ? "" : href.slice(at);
  const parts = path.split("/").filter(Boolean);
  if (parts[0] && parts[0] in SEGMENTS) parts.shift();
  if (parts.length === 0) return sitePath(locale, "home") + suffix;
  const [segment] = parts;
  const kind =
    parts.length === 1
      ? FIXED_KINDS.find((k) => Object.values(SEGMENTS).some((s) => s[k] === segment))
      : undefined;
  if (kind) return sitePath(locale, kind) + suffix;
  return href.startsWith("/") ? href : `/${href}`;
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
