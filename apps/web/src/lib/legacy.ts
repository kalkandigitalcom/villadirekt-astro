import { parseMonth, parseNights, shortStaysPath } from "./short-stays.ts";
import { sitePath, type RouteKind } from "@villa/domain";

/**
 * ESKİ villadirekt.com (Next.js) ADRESLERİ → yeni adresler. Google'daki kayıtlar ve paylaşılmış bağlantılar kırılmaz.
 *
 * Eski düzen: Almanca ÖNEKSİZ (`/villen`, `/villa/x`), İngilizce `/en/…`, Türkçe `/tr/…`; ayrıca daha eski, Türkçe
 * bölüm adlı DE/EN adresleri (`/kiralik-villa/x`, `/de/iletisim`). Kaynak: eski deponun `lib/i18n/routes.ts` tablosu.
 * Yalnız BÖLÜM adlarını çevirir; slug'ın geçerliliğini ve dile göre değişen slug'ları sayfa/API çözer
 * (`/redirects`). Hedef her zaman `sitePath` ile site içi üretilir (dış adrese yönlendirme olamaz).
 */
type Locale = "de" | "en" | "tr";
const LEGACY_DEFAULT: Locale = "de";
const isLocale = (v: string | undefined): v is Locale => v === "de" || v === "en" || v === "tr";

/** Anahtarsız (`key: false`) rota tam eşleşir; `key: true` tek parça slug/token ister. */
interface Route {
  segments: Record<Locale, string>;
  key: boolean;
  to: RouteKind;
}

// Sıra önemli: uzun (özel) önekler önce.
const ROUTES: readonly Route[] = [
  {
    segments: { tr: "rezervasyon/basarili", de: "buchung/bestaetigt", en: "booking/confirmed" },
    key: false,
    to: "reservation_check",
  },
  {
    segments: { tr: "favoriler/paylas", de: "favoriten/geteilt", en: "favorites/shared" },
    key: true,
    to: "shared_favorites",
  },
  { segments: { tr: "kiralik-villa", de: "villa", en: "villa" }, key: true, to: "villa" },
  {
    segments: { tr: "kiralik-villalar", de: "villen", en: "villas" },
    key: false,
    to: "all_villas",
  },
  {
    segments: { tr: "villa-turleri", de: "villentypen", en: "villa-types" },
    key: true,
    to: "villa_type",
  },
  { segments: { tr: "bolgeler", de: "regionen", en: "regions" }, key: true, to: "region" },
  { segments: { tr: "arama", de: "suche", en: "search" }, key: false, to: "search" },
  { segments: { tr: "iletisim", de: "kontakt", en: "contact" }, key: false, to: "contact" },
  {
    segments: { tr: "teklif-al", de: "angebot-anfragen", en: "request-a-quote" },
    key: false,
    to: "offer_request",
  },
  {
    segments: { tr: "rezervasyon-kontrol", de: "buchungsstatus", en: "booking-status" },
    key: false,
    to: "reservation_check",
  },
  // Eski rezervasyon formu villa slug'ıyla açılırdı: villa sayfasına gider (tarihlerle).
  { segments: { tr: "rezervasyon", de: "buchung", en: "booking" }, key: true, to: "villa" },
  { segments: { tr: "favoriler", de: "favoriten", en: "favorites" }, key: false, to: "favorites" },
  { segments: { tr: "liste", de: "liste", en: "list" }, key: true, to: "shared_list" },
  { segments: { tr: "blog", de: "blog", en: "blog" }, key: false, to: "blog" },
  { segments: { tr: "blog", de: "blog", en: "blog" }, key: true, to: "blog_post" },
  { segments: { tr: "p", de: "p", en: "p" }, key: true, to: "page" },
  { segments: { tr: "v", de: "v", en: "v" }, key: true, to: "private_villa" },
];
/** Kısa süreli tarihler: eski adres (/kurzaufenthalte/<ay>/<gece>) dilin güncel adresine gider. */
const SHORT_STAYS = new Set(["kisa-sureli-tarihler", "kurzaufenthalte", "short-stays"]);

/** Yalnız eski sitede bulunan arama alanları; yeni adreste görülürse eski bağlantıdır. */
const OLD_SEARCH_KEYS = [
  "villa-turleri",
  "categories",
  "bolgeler",
  "regions",
  "start",
  "end",
  "flexible",
  "ozellikler",
];
const SLUG_LIST = /^[a-z0-9]+(-[a-z0-9]+)*(,[a-z0-9]+(-[a-z0-9]+)*)*$/;
const UUID_PART = /[0-9a-f]{8}-[0-9a-f]{4}-/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Tarih ve kişi: eski `start/end/guests` → yeni `checkIn/checkOut/guests`. */
function stay(q: URLSearchParams, out: URLSearchParams) {
  const start = q.get("start") ?? "";
  const end = q.get("end") ?? "";
  if (DATE.test(start) && DATE.test(end)) {
    out.set("checkIn", start);
    out.set("checkOut", end);
  }
  const guests = q.get("guests") ?? "";
  if (/^[1-9]\d?$/.test(guests)) out.set("guests", guests);
}

function searchParams(q: URLSearchParams): URLSearchParams {
  const out = new URLSearchParams();
  stay(q, out);
  // Kimlikle (uuid) verilmiş tip slug'a çevrilemez: o süzgeç atlanır.
  const list = (...keys: string[]) => {
    const v = keys.map((k) => q.get(k)).find((x) => x) ?? "";
    return SLUG_LIST.test(v) && !UUID_PART.test(v) ? v : null;
  };
  const region = list("bolgeler", "regions");
  const type = list("villa-turleri", "categories");
  if (region) out.set("region", region);
  if (type) out.set("type", type);
  if (out.has("checkIn") && Number(q.get("flexible")) > 0) out.set("flex", "1");
  return out;
}

const withQuery = (path: string, q: URLSearchParams) => (q.size ? `${path}?${q}` : path);

/** Eski adresse yeni adresi (site içi yol) döner; yeni düzendeki veya tanınmayan adreste null. */
export function legacyRedirect(url: URL): string | null {
  const parts = url.pathname.split("/").filter(Boolean);
  const [first] = parts;
  const prefixed = isLocale(first);
  const locale = prefixed ? first : LEGACY_DEFAULT;
  const rest = prefixed ? parts.slice(1) : parts;
  if (rest.length === 0) return null;

  if (SHORT_STAYS.has(rest[0] ?? "")) {
    const to = shortStaysPath(
      locale,
      parseMonth(rest[1]) ?? undefined,
      parseNights(rest[2]) ?? undefined,
    );
    return to === `/${parts.join("/")}` ? null : to;
  }

  for (const lang of new Set<Locale>([locale, "tr"])) {
    for (const r of ROUTES) {
      const seg = r.segments[lang].split("/");
      if (rest.length !== seg.length + (r.key ? 1 : 0)) continue;
      if (!seg.every((s, i) => rest[i] === s)) continue;
      let key: string | undefined;
      if (r.key) {
        key = rest.at(-1) ?? "";
        // Yalnız düz slug/token: kodlanmış veya biçimsiz parça yönlendirilmez (404 kalır).
        if (!/^[A-Za-z0-9_-]{1,200}$/.test(key)) return null;
      }
      const path = sitePath(locale, r.to, key);
      const oldSearch = r.to === "search" && OLD_SEARCH_KEYS.some((k) => url.searchParams.has(k));
      if (path === `/${parts.join("/")}` && !oldSearch) return null;
      if (r.to === "search") {
        const q = searchParams(url.searchParams);
        // Süzgeçsiz arama yeni sitede "tüm villalar" sayfasıdır (ikinci yönlendirme olmasın).
        return q.size ? withQuery(path, q) : sitePath(locale, "all_villas");
      }
      if (r.to === "villa") {
        const q = new URLSearchParams();
        stay(url.searchParams, q);
        return withQuery(path, q);
      }
      if (r.to === "all_villas") {
        const page = url.searchParams.get("page") ?? "";
        return withQuery(
          path,
          new URLSearchParams(/^[1-9]\d{0,2}$/.test(page) && page !== "1" ? { page } : {}),
        );
      }
      return path;
    }
  }
  return null;
}
