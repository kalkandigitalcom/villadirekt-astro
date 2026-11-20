import {
  ApiUnavailable,
  apiGet,
  type BlogList,
  type Home,
  type Listing,
  type Page,
  type Post,
  type SharedList,
  type Site,
  type Villa,
} from "./api.ts";
import { redirectKindOf, resolveView, type View } from "./router.ts";

/**
 * Sayfa verisi yükleyici (SSR). Görünüm → API → sonuç. İş mantığı yok: tüm kurallar API/domain'de.
 * - Bulunamayan slug için eski adres yönlendirmesi aranır (301/308); yoksa 404.
 * - Token'lı sayfalar (gizli villa, paylaşım listesi) özel önbellek (no-store) ve noindex.
 * - API erişilemezse 503 (yanlışlıkla 404 verip arama motoruna "sayfa yok" denmez).
 */
export type CachePolicy = "public" | "private" | "none";

export type Loaded =
  | { kind: "redirect"; location: string; status: 301 | 302 | 308 }
  | {
      kind: "render";
      status: number;
      cache: CachePolicy;
      site: Site | null;
      view: View | { kind: "unavailable" };
      data: unknown;
      page?: number;
    };

const LOCALE_RE = /^[a-z]{2}$/;

function pageParam(url: URL): number | null {
  const raw = url.searchParams.get("page");
  if (raw === null) return 1;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 2 && n <= 1000 ? n : null; // "?page=1" ve geçersiz değer kanonik değil
}

async function fallbackSite(): Promise<Site | null> {
  const loc = await apiGet<{ defaultLocale: string }>("/locales");
  return loc ? apiGet<Site>(`/site/${loc.defaultLocale}`) : null;
}

export async function loadPage(
  locale: string,
  path: string | undefined,
  url: URL,
  ip: string | undefined,
): Promise<Loaded> {
  try {
    const notFound = async (site: Site | null, cache: CachePolicy = "none"): Promise<Loaded> => ({
      kind: "render",
      status: 404,
      cache,
      site: site ?? (await fallbackSite()),
      view: { kind: "not_found" },
      data: null,
    });
    if (!LOCALE_RE.test(locale)) return notFound(null);
    const site = await apiGet<Site>(`/site/${locale}`);
    if (!site) return notFound(null); // dil yayında değil
    const view = resolveView(locale, path);
    // "?page=1" ilk sayfanın kopyasıdır: parametresiz kanonik adrese kalıcı yönlendirilir.
    if (url.searchParams.get("page") === "1") {
      const rest = new URLSearchParams(url.searchParams);
      rest.delete("page");
      const q = rest.toString();
      return { kind: "redirect", location: url.pathname + (q ? `?${q}` : ""), status: 301 };
    }
    const page = pageParam(url);
    const listPage = async <T extends { total: number; perPage: number }>(
      data: T | null,
    ): Promise<Loaded> => {
      if (!data || page === null) return notFound(site);
      if (page > 1 && (page - 1) * data.perPage >= data.total) return notFound(site);
      return { kind: "render", status: 200, cache: "public", site, view, data, page };
    };
    const ok = (data: unknown, cache: CachePolicy = "public"): Loaded => ({
      kind: "render",
      status: 200,
      cache,
      site,
      view,
      data,
    });

    let data: unknown = null;
    switch (view.kind) {
      case "home":
        return ok(await apiGet<Home>(`/home/${locale}`));
      case "blog":
        return listPage(await apiGet<BlogList>(`/blog/${locale}?page=${page ?? 1}`));
      case "blog_category":
        data = await apiGet<BlogList>(`/blog/${locale}?page=${page ?? 1}&category=${view.slug}`);
        if (data) return listPage(data as BlogList);
        break;
      case "region":
        data = await apiGet<Listing>(`/regions/${locale}/${view.slug}?page=${page ?? 1}`);
        if (data) return listPage(data as Listing);
        break;
      case "villa_type":
        data = await apiGet<Listing>(`/villa-types/${locale}/${view.slug}?page=${page ?? 1}`);
        if (data) return listPage(data as Listing);
        break;
      case "blog_post":
        data = await apiGet<Post>(`/blog/${locale}/posts/${view.slug}`);
        break;
      case "villa":
        data = await apiGet<Villa>(`/villas/${locale}/${view.slug}`);
        break;
      case "page":
        data = await apiGet<Page>(`/pages/${locale}/${view.slug}`);
        break;
      case "reservation_check":
        // Token URL fragment'ında: sunucu görmez; sayfa tarayıcıda API'ye sorar. Önbelleğe alınmaz.
        return ok(null, "private");
      case "private_villa": {
        const v = await apiGet<Villa>(`/private-villas/${locale}/${view.token}`, { ip });
        return v ? ok(v, "private") : notFound(site, "private");
      }
      case "shared_list": {
        const l = await apiGet<SharedList>(`/shared-lists/${locale}/${view.token}`, { ip });
        return l ? ok(l, "private") : notFound(site, "private");
      }
      case "not_found":
        return notFound(site);
    }
    if (data) return ok(data);

    // Eski slug → güncel adres (kalıcı yönlendirme)
    const kind = redirectKindOf(view);
    if (kind && "slug" in view) {
      const r = await apiGet<{ path: string; statusCode: 301 | 308 }>(
        `/redirects/${locale}/${kind}/${view.slug}`,
      );
      if (r) return { kind: "redirect", location: r.path + url.search, status: r.statusCode };
    }
    return notFound(site);
  } catch (error) {
    if (error instanceof ApiUnavailable) {
      console.error(
        JSON.stringify({
          level: "error",
          msg: "api unavailable",
          status: error.status,
          error: error.message,
        }),
      );
      return {
        kind: "render",
        status: 503,
        cache: "none",
        site: null,
        view: { kind: "unavailable" },
        data: null,
      };
    }
    throw error;
  }
}

export function cacheHeader(policy: CachePolicy): string {
  // CDN 60 sn tutar, 5 dk eskiyi sunarken yeniler (iletişim modeli). Token'lı sayfalar hiç tutulmaz.
  if (policy === "public") return "public, max-age=0, s-maxage=60, stale-while-revalidate=300";
  return "private, no-store";
}
