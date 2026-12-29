import { sitePath } from "@villa/domain";
import {
  ApiUnavailable,
  apiGet,
  apiPost,
  type BlogList,
  type Home,
  type Listing,
  type Page,
  type Post,
  type Quote,
  type BookingRequestData,
  type PaymentMethod,
  type SearchData,
  type SearchFilters,
  type SearchResult,
  type SharedFavorites,
  type ShortStays,
  type ShortStaysData,
  type SharedList,
  type Site,
  type Villa,
} from "./api.ts";
import { redirectKindOf, resolveView, type View } from "./router.ts";
import { apiSearchParams, searchQuery } from "./search.ts";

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
      case "search": {
        // Sorgu dizesi olduğu gibi API'ye gider (API geçersiz filtreyi yok sayar, uygulananı döner).
        const qs = apiSearchParams(url.searchParams);
        qs.delete("page");
        if (page !== null) qs.set("page", String(page));
        const [result, filters] = await Promise.all([
          apiGet<SearchResult>(`/search/${locale}?${qs.toString()}`, { ip }),
          apiGet<SearchFilters>(`/search/${locale}/filters`),
        ]);
        if (!result || !filters || page === null) return notFound(site);
        // Kanonik adres (boş/geçersiz alanlar atılmış). Tarih hatası varsa yönlendirilmez: kullanıcı mesajı görür.
        if (!result.dateError) {
          const canonical = searchQuery(result.applied, page);
          // Hiç süzgeç yoksa (yalnız sıralama/sayfa) bu liste "Kiralık villalar" sayfasıdır: oraya gider.
          if (searchQuery({ ...result.applied, sort: "recommended", pageSize: 12 }, 1) === "")
            return {
              kind: "redirect",
              location: sitePath(locale, "all_villas") + (canonical ? `?${canonical}` : ""),
              status: 301,
            };
          if (canonical !== url.search.replace(/^\?/, ""))
            return {
              kind: "redirect",
              location: url.pathname + (canonical ? `?${canonical}` : ""),
              status: 302,
            };
        }
        if (page > 1 && (page - 1) * result.perPage >= result.total) return notFound(site);
        // Tarihli arama anlık dolulukla değişir: önbelleğe alınmaz. Tarihsiz arama 60 sn CDN önbelleğinde.
        const dated = result.applied.checkIn !== null;
        return {
          kind: "render",
          status: 200,
          cache: dated ? "none" : "public",
          site,
          view,
          data: { result, filters } satisfies SearchData,
          page,
        };
      }
      case "all_villas": {
        // Tüm villalar: yalnız sıralama ve sayfa boyutu/sayfa. Süzgeçli adres arama sayfasına aittir.
        const KEEP = ["sort", "pageSize", "page"];
        if ([...url.searchParams.keys()].some((k) => !KEEP.includes(k)))
          return {
            kind: "redirect",
            location: sitePath(locale, "search") + url.search,
            status: 302,
          };
        const qs = new URLSearchParams();
        for (const k of ["sort", "pageSize"]) {
          const v = url.searchParams.get(k);
          if (v) qs.set(k, v);
        }
        if (page !== null) qs.set("page", String(page));
        const [result, filters] = await Promise.all([
          apiGet<SearchResult>(`/search/${locale}?${qs.toString()}`, { ip }),
          apiGet<SearchFilters>(`/search/${locale}/filters`),
        ]);
        if (!result || !filters || page === null) return notFound(site);
        const canonical = searchQuery(result.applied, page);
        if (canonical !== url.search.replace(/^\?/, ""))
          return {
            kind: "redirect",
            location: url.pathname + (canonical ? `?${canonical}` : ""),
            status: 302,
          };
        if (page > 1 && (page - 1) * result.perPage >= result.total) return notFound(site);
        return {
          kind: "render",
          status: 200,
          cache: "public",
          site,
          view,
          data: { result, filters } satisfies SearchData,
          page,
        };
      }
      case "short_stays": {
        // Süzgeçler (bölge, tip, kişi) sorguda; ay ve gece adreste. Geçersiz değeri API yok sayar.
        const qs = new URLSearchParams();
        for (const k of ["region", "type", "guests"]) {
          const v = url.searchParams.get(k);
          if (v) qs.set(k, v);
        }
        if (view.month) qs.set("month", String(view.month));
        if (view.nights) qs.set("nights", String(view.nights));
        if (page !== null) qs.set("page", String(page));
        const [result, filters] = await Promise.all([
          apiGet<ShortStays>(`/short-stays/${locale}?${qs.toString()}`, { ip }),
          apiGet<SearchFilters>(`/search/${locale}/filters`),
        ]);
        if (!result || !filters || page === null) return notFound(site);
        if (page > 1 && (page - 1) * result.perPage >= result.total) return notFound(site);
        return {
          kind: "render",
          status: 200,
          cache: "public",
          site,
          view,
          data: { result, filters } satisfies ShortStaysData,
          page,
        };
      }
      case "booking_request": {
        // 8.3: seçilen villa, tarih ve SUNUCU teklifi (form 8.4'te). Kişiye özel; önbelleğe alınmaz, dizinlenmez.
        const slug = url.searchParams.get("villa") ?? "";
        if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return notFound(site);
        const villa = await apiGet<Villa>(`/villas/${locale}/${slug}`);
        if (!villa || !villa.bookable) return notFound(site);
        const sel = initialStay(url);
        let quote: Quote | null = null;
        if (sel.checkIn && sel.checkOut) {
          const r = await apiPost<Quote>(
            "/quote",
            {
              villaId: villa.id,
              checkIn: sel.checkIn,
              checkOut: sel.checkOut,
              poolHeating: sel.poolHeating,
              ...(sel.guests ? { guests: sel.guests } : {}),
            },
            { ip },
          );
          quote = r.data;
        }
        const paymentMethods =
          (await apiGet<PaymentMethod[]>(`/payment-methods/${locale}`).catch(() => null)) ?? [];
        const data: BookingRequestData = {
          villa,
          stay:
            sel.checkIn && sel.checkOut
              ? {
                  checkIn: sel.checkIn,
                  checkOut: sel.checkOut,
                  guests: sel.guests,
                  poolHeating: sel.poolHeating,
                }
              : null,
          quote,
          paymentMethods,
        };
        return { kind: "render", status: 200, cache: "private", site, view, data };
      }
      case "contact":
        // Faz 8.5: içerik site ayarlarından (iletişim bilgisi + KVKK sayfası); form adada. Önbelleklenebilir.
        return ok(null, "public");
      case "offer_request": {
        // Faz 8.5: tercih seçenekleri sitedeki arama süzgeçlerinden (aynı önbellekli uç).
        const filters = await apiGet<SearchFilters>(`/search/${locale}/filters`);
        return ok({ filters: filters ?? { regions: [], types: [], features: [] } }, "public");
      }
      case "reservation_check":
        // Token URL fragment'ında: sunucu görmez; sayfa tarayıcıda API'ye sorar. Önbelleğe alınmaz.
        return ok(null, "private");
      case "private_villa": {
        const v = await apiGet<Villa>(
          view.villaId
            ? `/shared-lists/${locale}/${view.token}/villas/${view.villaId}`
            : `/private-villas/${locale}/${view.token}`,
          { ip },
        );
        return v ? ok(v, "private") : notFound(site, "private");
      }
      case "shared_list": {
        const l = await apiGet<SharedList>(`/shared-lists/${locale}/${view.token}`, { ip });
        return l ? ok(l, "private") : notFound(site, "private");
      }
      case "favorites":
        // Liste tarayıcıda: sayfa iskeleti herkese aynı; kartları tarayıcı yükler. Dizine girmez.
        return ok(null, "private");
      case "shared_favorites": {
        const f = await apiGet<SharedFavorites>(`/favorite-lists/${locale}/${view.token}`, { ip });
        return f ? ok(f, "private") : notFound(site, "private");
      }
      case "not_found":
        return notFound(site);
    }
    if (data) return ok(data);

    // Eski slug → güncel adres (kalıcı yönlendirme)
    const kind = redirectKindOf(view);
    if (kind && "slug" in view) {
      const r = await apiGet<{ path: string; statusCode: 301 | 302 | 308 }>(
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

/** Adresteki seçim (villa sayfası ve talep sayfası): biçimsiz değer yok sayılır; kurallar sunucuda. */
export function initialStay(url: URL): {
  checkIn: string | null;
  checkOut: string | null;
  guests: number | null;
  poolHeating: boolean;
} {
  const date = (k: string) => {
    const v = url.searchParams.get(k);
    return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
  };
  const g = Number(url.searchParams.get("guests"));
  return {
    checkIn: date("checkIn"),
    checkOut: date("checkOut"),
    guests: Number.isInteger(g) && g >= 1 && g <= 100 ? g : null,
    poolHeating: url.searchParams.get("poolHeating") === "1",
  };
}
