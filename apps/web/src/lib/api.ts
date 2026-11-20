import { env } from "./env.ts";

/**
 * API istemcisi (SSR). 404 → null (sayfa yok); diğer hatalar → ApiUnavailable (site 503 gösterir,
 * yanlışlıkla "sayfa yok" demez). Zaman aşımı 5 sn. Ziyaretçi IP'si token uçlarının hız sınırı için iletilir.
 */
export class ApiUnavailable extends Error {
  constructor(
    readonly status: number,
    path: string,
  ) {
    super(`API ${status}: ${path}`);
    this.name = "ApiUnavailable";
  }
}

export async function apiGet<T>(
  path: string,
  opts: { ip?: string | undefined } = {},
): Promise<T | null> {
  let res: Response;
  try {
    res = await fetch(`${env.apiUrl}/public/v1${path}`, {
      headers: { accept: "application/json", ...(opts.ip ? { "x-real-ip": opts.ip } : {}) },
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new ApiUnavailable(0, path);
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new ApiUnavailable(res.status, path);
  return (await res.json()) as T;
}

/* ───────────── API yanıt tipleri (public/content.ts ile eşleşir) ───────────── */

export interface Img {
  src: string;
  width: number;
  height: number;
  srcset: string;
  alt: string | null;
}
export interface Alternate {
  locale: string;
  path: string;
}
export interface MenuItem {
  name: string;
  href: string | null;
  external: boolean;
  children: { name: string; href: string; external: boolean }[];
}
export interface Site {
  defaultLocale: string;
  locales: string[];
  locale: string;
  siteName: string | null;
  contact: { email: string | null; phone: string | null; address: string | null };
  businessHours: string | null;
  footerCopyright: string | null;
  seo: { title: string | null; description: string | null; image: Img | null };
  logo: Img | null;
  footerLogo: Img | null;
  hero: {
    enabled: boolean;
    title: string | null;
    subtitle: string | null;
    badge: string | null;
    primaryCta: { text: string; href: string } | null;
    secondaryCta: { text: string; href: string } | null;
    background: Img | null;
    overlayOpacity: number | null;
  };
  pageHeroBackground: Img | null;
  menu: MenuItem[];
}
export interface VillaCard {
  id: string;
  title: string;
  slug: string;
  path: string;
  badge: string | null;
  regionName: string | null;
  maxGuests: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  image: Img | null;
}
export interface PostCard {
  title: string;
  slug: string;
  path: string;
  excerpt: string | null;
  publishedAt: string | null;
  image: Img | null;
  category: { name: string; path: string } | null;
}
export interface Home {
  villaTypes: { name: string; path: string; image: Img | null }[];
  villas: VillaCard[];
  posts: PostCard[];
}
export interface Page {
  title: string;
  excerpt: string | null;
  body: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  noindex: boolean;
  cover: Img | null;
  updatedAt: string;
  alternates: Alternate[];
}
export interface BlogList {
  category: {
    name: string;
    description: string | null;
    seoTitle: string | null;
    seoDescription: string | null;
    path: string;
    alternates: Alternate[];
  } | null;
  page: number;
  perPage: number;
  total: number;
  items: PostCard[];
}
export interface Post {
  title: string;
  excerpt: string | null;
  body: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  author: string | null;
  publishedAt: string;
  updatedAt: string;
  noindex: boolean;
  cover: Img | null;
  ogImage: Img | null;
  category: { name: string; path: string } | null;
  related: PostCard[];
  alternates: Alternate[];
}
export interface Villa {
  id: string;
  locale: string;
  title: string;
  slug: string;
  description: string | null;
  badge: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  noindex: boolean;
  privateLink: boolean;
  maxGuests: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  bedroomLayout: string | null;
  bathroomLayout: string | null;
  minimumStayNights: number | null;
  location: { lat: number; lng: number } | null;
  tourismDocumentNumber: string | null;
  region: { name: string; path: string }[];
  types: { name: string; path: string }[];
  features: string[];
  rules: string[];
  inclusions: string[];
  pools: {
    kind: string;
    poolType: string | null;
    widthM: string | null;
    lengthM: string | null;
    depthM: string | null;
    sheltered: boolean | null;
  }[];
  distances: { title: string; distance: string }[];
  videos: string[];
  images: Img[];
  alternates: Alternate[];
}
export interface Listing {
  name: string;
  description?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  cover: Img | null;
  breadcrumb?: { name: string; path: string }[];
  children?: { name: string; path: string }[];
  villas: VillaCard[];
  page: number;
  perPage: number;
  total: number;
  alternates: Alternate[];
}
export interface SharedList {
  title: string | null;
  note: string | null;
  expiresAt: string | null;
  villas: VillaCard[];
}
