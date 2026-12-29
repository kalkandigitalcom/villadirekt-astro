import { localizeHref, sitePath, type RouteKind } from "@villa/domain";
import {
  blogCategories,
  blogCategoryTranslations,
  blogPostTranslations,
  blogPosts,
  featureTranslations,
  features as featuresTable,
  houseRules as houseRulesTable,
  priceInclusions as priceInclusionsTable,
  houseRuleTranslations,
  locales,
  mediaAssets,
  menuItemTranslations,
  menuItems,
  pageTranslations,
  pages,
  priceInclusionTranslations,
  regionTranslations,
  reservations,
  regions,
  sharedVillaLists,
  siteSettings,
  siteSettingsTranslations,
  urlRedirects,
  villaDistances,
  villaFeatureLinks,
  villaImageTranslations,
  villaImages,
  villaInclusionLinks,
  villaPools,
  villaRuleLinks,
  villaTranslations,
  villaTypeLinks,
  villaTypeTranslations,
  villaTypes,
  villaVideos,
  villas,
  faqs,
  faqTranslations,
  villaReviews,
  discountCollections,
  homepageCollections,
} from "@villa/db/schema";
import { and, asc, desc, eq, gt, inArray, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import type { Hono, Context } from "hono";
import { z } from "zod";
import { consume, type Limit } from "../auth/rate-limit.ts";
import {
  CATALOG_ICON_FALLBACK,
  DEFAULT_FEATURE_ICON_STYLE,
  featureIconFor,
  storedBathrooms,
  storedBedrooms,
  cleanTracking,
  GTM_ID,
  HOMEPAGE_DEALS_MAX,
  SOCIAL_KEYS,
  SOCIAL_PLATFORMS,
} from "@villa/contracts";
import { plainExcerpt, richTextFromStored } from "../content/html.ts";
import { cachedJson } from "../http/cache.ts";
import type { AdminServices, AppEnv } from "../http/context.ts";
import { single } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { parseQuery, uuidParam } from "../http/validate.ts";
import { sha256Hex } from "../security/crypto.ts";
import {
  searchContext,
  fromNightlyPrices,
  publicRates,
  upcomingDiscounts,
  villaFees,
  villaPricePeriods,
  type UpcomingDiscount,
} from "./prices.ts";
import { matchColumns, matchVillas, resolveStay } from "./search.ts";

/**
 * PUBLIC OKUMA UÇLARI (Faz 8, ADR 0016) — site sunucusu (Astro SSR) iç ağdan çağırır.
 * - Yalnız yayındaki içerik: aktif + (blogda) yayın tarihi gelmiş + istenen dilde çevirisi olan.
 *   Bölge "etkin aktif" olmalı (tüm üstleri aktif). Silinmiş villa hiçbir uçta görünmez.
 * - Kişisel veri, iç not, mülk sahibi, komisyon, iç başlık (realTitle) dönmez.
 * - Yanıtlar sürüm etiketli önbellektedir (admin değişikliği anında geçersiz kılar; planlı blog yazısı için
 *   en geç TTL kadar gecikme olur).
 * - Gizli villa ve paylaşım listesi token'ları hash ile aranır, IP başına hız sınırlıdır; geçersiz/iptal/süresi
 *   dolmuş ayrımı yapılmaz (404).
 */
type Services = AdminServices;
export const LOCALE = z.string().regex(/^[a-z]{2}$/);
export const SLUG = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .max(160);
const TOKEN = z
  .string()
  .min(20)
  .max(200)
  .regex(/^[A-Za-z0-9_-]+$/);

const tokenLookupPerIp = (ip: string): Limit => ({
  key: `pub:token:${ip}`,
  max: 60,
  windowSeconds: 60,
});

const notFound = () => new AppError("NOT_FOUND", "Bulunamadı.");

export function param<T>(schema: z.ZodType<T>, value: string | undefined): T {
  const r = schema.safeParse(value);
  if (!r.success) throw notFound(); // biçimsiz adres = yok (bilgi sızdırmaz)
  return r.data;
}

interface Variant {
  width: number;
  height: number;
  key: string;
}
export interface PublicImage {
  src: string;
  width: number;
  height: number;
  srcset: string;
  alt: string | null;
}

export function toImage(
  storage: Services["storage"],
  variants: unknown,
  alt: string | null,
): PublicImage | null {
  const list = ((variants as Variant[] | null) ?? []).slice().sort((a, b) => b.width - a.width);
  const largest = list[0];
  if (!largest) return null;
  return {
    src: storage.publicUrl(largest.key),
    width: largest.width,
    height: largest.height,
    srcset: list.map((v) => `${storage.publicUrl(v.key)} ${v.width}w`).join(", "),
    alt,
  };
}

/** Kare simge boyutları (favicon): yalnız hazır görsel; küçükten büyüğe. */
async function faviconSizes(services: Services, id: string | null) {
  if (!id) return null;
  const [row] = await services.db
    .select({ variants: mediaAssets.variants, status: mediaAssets.status })
    .from(mediaAssets)
    .where(eq(mediaAssets.id, id));
  const list = row?.status === "ready" ? ((row.variants as Variant[] | null) ?? []) : [];
  if (!list.length) return null;
  return list
    .map((v) => ({ size: v.width, url: services.storage.publicUrl(v.key) }))
    .sort((a, b) => a.size - b.size);
}

async function assetImages(
  services: Services,
  ids: (string | null)[],
): Promise<Map<string, PublicImage>> {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  if (!wanted.length) return new Map();
  const rows = await services.db
    .select({ id: mediaAssets.id, variants: mediaAssets.variants, alt: mediaAssets.alt })
    .from(mediaAssets)
    .where(and(inArray(mediaAssets.id, wanted), eq(mediaAssets.status, "ready")));
  const out = new Map<string, PublicImage>();
  for (const r of rows) {
    const img = toImage(services.storage, r.variants, r.alt);
    if (img) out.set(r.id, img);
  }
  return out;
}

export async function siteLocales(db: Services["db"]) {
  const [s] = await db
    .select({ d: siteSettings.defaultLocale, m: siteSettings.multilingualEnabled })
    .from(siteSettings);
  const enabled = await db
    .select({ code: locales.code })
    .from(locales)
    .where(eq(locales.isEnabled, true))
    .orderBy(asc(locales.sortOrder));
  const defaultLocale = s?.d ?? "tr";
  // Çok dillilik kapalıysa site yalnız varsayılan dilde yayınlanır.
  const list = s?.m ? enabled.map((l) => l.code) : [defaultLocale];
  return { defaultLocale, locales: list };
}

export async function assertLocale(db: Services["db"], locale: string) {
  const { locales: list } = await siteLocales(db);
  if (!list.includes(locale)) throw notFound();
}

/** Bölgenin etkin aktifliği (kendisi ve tüm üstleri aktif). */
export const regionEffectivelyActive = (regionIdCol: SQL | typeof villas.regionId) =>
  sql`NOT EXISTS (SELECT 1 FROM regions r JOIN regions a ON a.id = ANY (r.path) WHERE r.id = ${regionIdCol} AND NOT a.is_active)`;

/** Sitede görünen villa: aktif, silinmemiş, (varsa) bölgesi etkin aktif. */
export const villaVisible = and(
  eq(villas.isActive, true),
  isNull(villas.deletedAt),
  or(isNull(villas.regionId), regionEffectivelyActive(villas.regionId)),
);

/**
 * Yasal metin sayfaları (Faz 8.4): ayarlarda seçili, yayında ve istenen dilde çevirisi olan KVKK aydınlatma ve
 * kiralama koşulları sayfaları. Biri eksikse public rezervasyon talebi alınmaz.
 */
export async function legalPages(db: Services["db"], locale: string) {
  const [s] = await db
    .select({
      privacy: siteSettings.privacyPageId,
      terms: siteSettings.termsPageId,
      cookies: siteSettings.cookiePageId,
    })
    .from(siteSettings);
  const one = async (id: string | null | undefined) => {
    if (!id) return null;
    const [p] = await db
      .select({ title: pageTranslations.title, slug: pageTranslations.slug })
      .from(pages)
      .innerJoin(
        pageTranslations,
        and(eq(pageTranslations.pageId, pages.id), eq(pageTranslations.locale, locale)),
      )
      .where(and(eq(pages.id, id), eq(pages.isActive, true)));
    return p ? { title: p.title, path: sitePath(locale, "page", p.slug) } : null;
  };
  const privacy = await one(s?.privacy);
  // Çerez politikası: seçili sayfa; yoksa KVKK aydınlatma metni.
  const cookies = (await one(s?.cookies)) ?? privacy;
  return { privacy, terms: await one(s?.terms), cookies };
}

/* ───────────── Villa kartı (liste/öneri) ───────────── */

export interface VillaCard {
  id: string;
  title: string;
  slug: string;
  path: string;
  badge: string | null;
  regionName: string | null;
  /** Bir üst bölgenin adı ("Kalkan / Çayköy"); üst bölge yoksa null. */
  parentRegionName: string | null;
  maxGuests: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  image: PublicImage | null;
  /** "…'den başlayan" gecelik fiyat, TRY kuruş (bugünden sonra geçerli en düşük); fiyat yoksa null. */
  fromNightlyMinor: number | null;
  /** En yakın indirim dönemi (bugün/sonrası, boş gecesi olan); yoksa null. */
  discount: UpcomingDiscount | null;
  /** Onaylı misafir yorumlarının ortalaması (1 ondalık) ve sayısı; yorum yoksa null. */
  rating: { average: number; count: number } | null;
  /** Yalnız kişiye özel listede: villa sitede yayında değil, `path` listenin içinden açılır. */
  hidden?: true;
}

export async function villaCards(
  services: Services,
  locale: string,
  where: SQL | undefined,
  opts: {
    limit: number;
    offset?: number;
    order?: SQL[];
    /** Yayında olmayan (silinmemiş) villalar da gelir; adresleri bu işlevden alınır. */
    hiddenPath?: (id: string) => string;
  },
) {
  const { hiddenPath } = opts;
  const rows = await services.db
    .select({
      id: villas.id,
      title: villaTranslations.title,
      slug: villaTranslations.slug,
      badge: villaTranslations.badge,
      visible: sql<boolean>`${villaVisible}`,
      maxGuests: villas.maxGuests,
      bedrooms: villas.bedrooms,
      bathrooms: villas.bathrooms,
      regionName: sql<
        string | null
      >`(SELECT t.name FROM region_translations t WHERE t.region_id = ${villas.regionId} AND t.locale = ${locale})`,
      parentRegionName: sql<
        string | null
      >`(SELECT t.name FROM regions r JOIN region_translations t ON t.region_id = r.parent_id AND t.locale = ${locale} WHERE r.id = ${villas.regionId})`,
      cover: sql<unknown>`(SELECT i.variants FROM villa_images i WHERE i.villa_id = ${villas.id} AND i.is_cover AND i.status = 'ready')`,
      coverAlt: sql<
        string | null
      >`(SELECT t.alt FROM villa_images i JOIN villa_image_translations t ON t.image_id = i.id AND t.locale = ${locale} WHERE i.villa_id = ${villas.id} AND i.is_cover)`,
      reviewCount: sql<number>`(SELECT count(*)::int FROM villa_reviews r WHERE r.villa_id = ${villas.id} AND r.is_approved)`,
      reviewAverage: sql<
        number | null
      >`(SELECT round(avg(r.rating), 1)::float FROM villa_reviews r WHERE r.villa_id = ${villas.id} AND r.is_approved)`,
    })
    .from(villas)
    .innerJoin(
      villaTranslations,
      and(eq(villaTranslations.villaId, villas.id), eq(villaTranslations.locale, locale)),
    )
    .where(and(hiddenPath ? isNull(villas.deletedAt) : villaVisible, where))
    .orderBy(...(opts.order ?? [asc(villas.sortOrder), asc(villas.id)]))
    .limit(opts.limit)
    .offset(opts.offset ?? 0);
  const ids = rows.map((r) => r.id);
  const [prices, discounts] = await Promise.all([
    fromNightlyPrices(services, ids),
    upcomingDiscounts(services, ids),
  ]);
  return rows.map((r): VillaCard => ({
    id: r.id,
    title: r.title,
    slug: r.slug,
    path: r.visible || !hiddenPath ? sitePath(locale, "villa", r.slug) : hiddenPath(r.id),
    ...(r.visible ? {} : { hidden: true as const }),
    badge: r.badge,
    regionName: r.regionName,
    parentRegionName: r.parentRegionName,
    maxGuests: r.maxGuests,
    bedrooms: r.bedrooms,
    bathrooms: r.bathrooms,
    image: toImage(services.storage, r.cover, r.coverAlt ?? r.title),
    fromNightlyMinor: prices.get(r.id) ?? null,
    discount: discounts.get(r.id) ?? null,
    rating: r.reviewCount > 0 ? { average: r.reviewAverage ?? 0, count: r.reviewCount } : null,
  }));
}

/**
 * Rezervasyon kontrol sayfasındaki villa: kapak, bölge, giriş/çıkış saati. Bağlantı yalnız yayındaki villada (gizli
 * veya kaldırılmış villanın adresi verilmez); başlık bu dilde yoksa null (rezervasyondaki ad kullanılır).
 */
export async function reservedVilla(services: Services, reservationId: string, locale: string) {
  const [r] = await services.db
    .select({
      title: villaTranslations.title,
      slug: villaTranslations.slug,
      visible: sql<boolean>`${villaVisible}`,
      checkInTime: villas.checkInTime,
      checkOutTime: villas.checkOutTime,
      regionName: sql<
        string | null
      >`(SELECT t.name FROM region_translations t WHERE t.region_id = ${villas.regionId} AND t.locale = ${locale})`,
      cover: sql<unknown>`(SELECT i.variants FROM villa_images i WHERE i.villa_id = ${villas.id} AND i.is_cover AND i.status = 'ready')`,
    })
    .from(reservations)
    .innerJoin(villas, eq(villas.id, reservations.villaId))
    .leftJoin(
      villaTranslations,
      and(eq(villaTranslations.villaId, villas.id), eq(villaTranslations.locale, locale)),
    )
    .where(eq(reservations.id, reservationId));
  if (!r) return null;
  return {
    title: r.title,
    path: r.visible && r.slug ? sitePath(locale, "villa", r.slug) : null,
    regionName: r.regionName,
    checkInTime: r.checkInTime,
    checkOutTime: r.checkOutTime,
    image: toImage(services.storage, r.cover, null),
  };
}

/**
 * Anasayfadaki "Villalar": panelde elle seçim açıksa yalnız seçilenler, seçildiği sırayla (yayında olmayan veya bu
 * dilde başlığı bulunmayan villa yine gösterilmez); kapalıysa sıra numarasına göre ilk 12.
 */
async function homepageVillas(services: Services, locale: string): Promise<VillaCard[]> {
  const [settings] = await services.db
    .select({ manual: siteSettings.homepageVillasManual })
    .from(siteSettings);
  if (!settings?.manual) return villaCards(services, locale, undefined, { limit: 12 });
  const chosen = await services.db
    .select({ id: homepageCollections.villaId })
    .from(homepageCollections)
    .where(eq(homepageCollections.isActive, true))
    .orderBy(asc(homepageCollections.sortOrder), asc(homepageCollections.villaId));
  if (chosen.length === 0) return [];
  const ids = chosen.map((c) => c.id);
  const cards = await villaCards(services, locale, inArray(villas.id, ids), { limit: ids.length });
  return cards.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
}

/**
 * Anasayfadaki "İndirimli villalar" (en çok 12): panelde elle seçim açıksa seçilenlerden yaklaşan indirimi olanlar,
 * seçildiği sırayla; kapalıysa yaklaşan indirimi olan villalar, tarihi en yakın olan önce.
 */
async function discountedVillas(services: Services, locale: string): Promise<VillaCard[]> {
  const [settings] = await services.db
    .select({ manual: siteSettings.homepageDealsManual })
    .from(siteSettings);
  if (settings?.manual) {
    const chosen = await services.db
      .select({ id: discountCollections.villaId })
      .from(discountCollections)
      .where(eq(discountCollections.isActive, true))
      .orderBy(asc(discountCollections.sortOrder), asc(discountCollections.villaId));
    if (chosen.length === 0) return [];
    const ids = chosen.map((c) => c.id);
    const cards = await villaCards(services, locale, inArray(villas.id, ids), {
      limit: ids.length,
    });
    return cards
      .filter((v) => v.discount)
      .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
      .slice(0, HOMEPAGE_DEALS_MAX);
  }
  const discounts = await upcomingDiscounts(services);
  if (discounts.size === 0) return [];
  const cards = await villaCards(services, locale, inArray(villas.id, [...discounts.keys()]), {
    limit: discounts.size,
  });
  const start = (v: VillaCard) => v.discount?.firstNight ?? "9999";
  return cards
    .filter((v) => v.discount)
    .sort((a, b) => start(a).localeCompare(start(b)))
    .slice(0, HOMEPAGE_DEALS_MAX);
}

/**
 * Villa sayfasındaki "Benzer villalar": aynı bölge → kardeş bölge (aynı üst bölge) → ortak villa tipi; en çok 3 (tek satır).
 * Kapak fotoğrafı ve güncel fiyatı olanlar öne alınır (fotoğrafsız, fiyatsız kart öneri olarak işe yaramaz); eşitlikte
 * kişi sayısı yakın olan önce gelir. Yayında olmayan villalar zaten `villaCards` görünürlük koşuluyla elenir.
 */
export async function similarVillas(
  services: Services,
  locale: string,
  villa: { id: string; regionId: string | null },
) {
  const sameRegion = villa.regionId ? sql`${villas.regionId} = ${villa.regionId}` : sql`false`;
  const siblingRegion = villa.regionId
    ? sql`${villas.regionId} IN (SELECT r.id FROM regions r WHERE r.parent_id IS NOT NULL AND r.parent_id = (SELECT p.parent_id FROM regions p WHERE p.id = ${villa.regionId}))`
    : sql`false`;
  const sharedTypes = sql`(SELECT count(*) FROM villa_type_links a JOIN villa_type_links b ON a.type_id = b.type_id WHERE a.villa_id = ${villas.id} AND b.villa_id = ${villa.id})`;
  return villaCards(
    services,
    locale,
    and(
      sql`${villas.id} <> ${villa.id}`,
      sql`(${sameRegion} OR ${siblingRegion} OR ${sharedTypes} > 0)`,
    ),
    {
      limit: 3,
      order: [
        sql`EXISTS (SELECT 1 FROM villa_images i WHERE i.villa_id = ${villas.id} AND i.is_cover AND i.status = 'ready') DESC`,
        sql`EXISTS (SELECT 1 FROM villa_prices p WHERE p.villa_id = ${villas.id} AND upper(p.period) > current_date) DESC`,
        sql`CASE WHEN ${sameRegion} THEN 0 WHEN ${siblingRegion} THEN 1 ELSE 2 END`,
        sql`${sharedTypes} DESC`,
        sql`abs(${villas.maxGuests} - (SELECT x.max_guests FROM villas x WHERE x.id = ${villa.id})) ASC NULLS LAST`,
        asc(villas.sortOrder),
        asc(villas.id),
      ],
    },
  );
}

/* ───────────── Misafir yorumları ───────────── */

export const REVIEWS_ON_PAGE = 50;

async function villaReviewsFor(services: Services, villaId: string) {
  const approved = and(eq(villaReviews.villaId, villaId), eq(villaReviews.isApproved, true));
  const [stats] = await services.db
    .select({
      count: sql<number>`count(*)::int`,
      average: sql<number | null>`round(avg(${villaReviews.rating}), 1)::float`,
    })
    .from(villaReviews)
    .where(approved);
  const items = await services.db
    .select({
      id: villaReviews.id,
      guestName: villaReviews.guestName,
      rating: villaReviews.rating,
      comment: villaReviews.comment,
      stayDate: villaReviews.stayDate,
      featured: villaReviews.isFeatured,
      createdAt: villaReviews.createdAt,
    })
    .from(villaReviews)
    .where(approved)
    .orderBy(desc(villaReviews.isFeatured), desc(villaReviews.createdAt), desc(villaReviews.id))
    .limit(REVIEWS_ON_PAGE);
  return { count: stats?.count ?? 0, average: stats?.average ?? null, items };
}

/** Yorum özeti: boşluklar sadeleşir, uzun yorum sözcük sınırında kesilir (tamamı villa sayfasındadır). */
function shortComment(text: string, max = 320): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max).replace(/\s+\S*$/, "")}…`;
}

export const REVIEWS_ON_HOME = 9;

/**
 * Anasayfadaki misafir yorumları: sitede görünen villaların onaylı yorumları; önce öne çıkanlar, sonra en yeniler.
 * Puana göre eleme yapılmaz; ortalama ve sayı bütün onaylı yorumlardandır. Villa bu dilde yayında değilse adı
 * başka bir dildeki başlıkla, bağlantısız yazılır.
 */
async function homepageReviews(services: Services, locale: string) {
  const { db } = services;
  const approved = and(villaVisible, eq(villaReviews.isApproved, true));
  const [stats] = await db
    .select({
      count: sql<number>`count(*)::int`,
      average: sql<number | null>`round(avg(${villaReviews.rating}), 1)::float`,
    })
    .from(villaReviews)
    .innerJoin(villas, eq(villas.id, villaReviews.villaId))
    .where(approved);
  const rows = await db
    .select({
      id: villaReviews.id,
      guestName: villaReviews.guestName,
      rating: villaReviews.rating,
      comment: villaReviews.comment,
      stayDate: villaReviews.stayDate,
      createdAt: villaReviews.createdAt,
      title: villaTranslations.title,
      slug: villaTranslations.slug,
      otherTitle: sql<
        string | null
      >`(SELECT t.title FROM villa_translations t WHERE t.villa_id = ${villas.id} ORDER BY (t.locale = (SELECT s.default_locale FROM site_settings s LIMIT 1)) DESC, t.locale LIMIT 1)`,
      cover: sql<unknown>`(SELECT i.variants FROM villa_images i WHERE i.villa_id = ${villas.id} AND i.is_cover AND i.status = 'ready')`,
    })
    .from(villaReviews)
    .innerJoin(villas, eq(villas.id, villaReviews.villaId))
    .leftJoin(
      villaTranslations,
      and(eq(villaTranslations.villaId, villas.id), eq(villaTranslations.locale, locale)),
    )
    .where(approved)
    .orderBy(desc(villaReviews.isFeatured), desc(villaReviews.createdAt), desc(villaReviews.id))
    .limit(REVIEWS_ON_HOME);
  return {
    count: stats?.count ?? 0,
    average: stats?.average ?? null,
    items: rows.map((r) => {
      const villa = r.title ?? r.otherTitle ?? "";
      return {
        id: r.id,
        guestName: r.guestName,
        rating: r.rating,
        comment: shortComment(r.comment),
        stayDate: r.stayDate,
        createdAt: r.createdAt,
        villa: {
          title: villa,
          path: r.slug ? sitePath(locale, "villa", r.slug) : null,
          image: toImage(services.storage, r.cover, villa),
        },
      };
    }),
  };
}

/* ───────────── Menü ───────────── */

/** Sitede gerçekten görünen menü. `id` yalnız panel içindir (hangi öğe neden görünmüyor); siteye gitmez. */
export async function resolveMenu(services: Pick<Services, "db">, locale: string) {
  const { db } = services;
  const rows = await db
    .select({
      id: menuItems.id,
      parentId: menuItems.parentId,
      sourceType: menuItems.sourceType,
      sourceId: menuItems.sourceId,
      href: menuItems.href,
      name: menuItemTranslations.name,
    })
    .from(menuItems)
    .innerJoin(
      menuItemTranslations,
      and(
        eq(menuItemTranslations.menuItemId, menuItems.id),
        eq(menuItemTranslations.locale, locale),
      ),
    )
    .where(eq(menuItems.isActive, true))
    .orderBy(asc(menuItems.sortOrder), asc(menuItems.createdAt));

  const idsOf = (type: string) =>
    rows.filter((r) => r.sourceType === type && r.sourceId).map((r) => r.sourceId as string);
  const slugMap = async (q: Promise<{ id: string; slug: string }[]>) =>
    new Map((await q).map((x) => [x.id, x.slug]));
  const pageIds = idsOf("page");
  const regionIds = idsOf("region");
  const typeIds = idsOf("villa_type");
  const catIds = idsOf("blog_category");
  const [pageSlugs, regionSlugs, typeSlugs, catSlugs] = await Promise.all([
    pageIds.length
      ? slugMap(
          db
            .select({ id: pages.id, slug: pageTranslations.slug })
            .from(pages)
            .innerJoin(
              pageTranslations,
              and(eq(pageTranslations.pageId, pages.id), eq(pageTranslations.locale, locale)),
            )
            .where(and(inArray(pages.id, pageIds), eq(pages.isActive, true))),
        )
      : new Map<string, string>(),
    regionIds.length
      ? slugMap(
          db
            .select({ id: regions.id, slug: regionTranslations.slug })
            .from(regions)
            .innerJoin(
              regionTranslations,
              and(
                eq(regionTranslations.regionId, regions.id),
                eq(regionTranslations.locale, locale),
              ),
            )
            .where(
              and(inArray(regions.id, regionIds), regionEffectivelyActive(sql`${regions.id}`)),
            ),
        )
      : new Map<string, string>(),
    typeIds.length
      ? slugMap(
          db
            .select({ id: villaTypes.id, slug: villaTypeTranslations.slug })
            .from(villaTypes)
            .innerJoin(
              villaTypeTranslations,
              and(
                eq(villaTypeTranslations.typeId, villaTypes.id),
                eq(villaTypeTranslations.locale, locale),
              ),
            )
            .where(inArray(villaTypes.id, typeIds)),
        )
      : new Map<string, string>(),
    catIds.length
      ? slugMap(
          db
            .select({ id: blogCategories.id, slug: blogCategoryTranslations.slug })
            .from(blogCategories)
            .innerJoin(
              blogCategoryTranslations,
              and(
                eq(blogCategoryTranslations.categoryId, blogCategories.id),
                eq(blogCategoryTranslations.locale, locale),
              ),
            )
            .where(and(inArray(blogCategories.id, catIds), eq(blogCategories.isActive, true))),
        )
      : new Map<string, string>(),
  ]);
  const target = (r: (typeof rows)[number]): { href: string; external: boolean } | null => {
    const via = (kind: RouteKind, map: Map<string, string>) => {
      const slug = r.sourceId ? map.get(r.sourceId) : undefined;
      return slug ? { href: sitePath(locale, kind, slug), external: false } : null;
    };
    switch (r.sourceType) {
      case "custom": {
        const href = r.href ? localizeHref(locale, r.href) : null;
        return href ? { href, external: href.startsWith("https://") } : null;
      }
      case "blog":
        return { href: sitePath(locale, "blog"), external: false };
      case "page":
        return via("page", pageSlugs);
      case "region":
        return via("region", regionSlugs);
      case "villa_type":
        return via("villa_type", typeSlugs);
      case "blog_category":
        return via("blog_category", catSlugs);
    }
  };
  // Hedefi yayında olmayan öğe gösterilmez; üst öğe hedefsizse ve alt öğesi de yoksa gösterilmez.
  const resolved = rows.map((r) => ({ ...r, target: target(r) }));
  return resolved
    .filter((r) => r.parentId === null)
    .map((root) => ({
      id: root.id,
      name: root.name,
      href: root.target?.href ?? null,
      external: root.target?.external ?? false,
      children: resolved
        .filter((ch) => ch.parentId === root.id && ch.target)
        .map((ch) => ({
          id: ch.id,
          name: ch.name,
          href: ch.target?.href ?? "",
          external: ch.target?.external ?? false,
        })),
    }))
    .filter((r) => r.href !== null || r.children.length > 0);
}

/** Vitrin butonu: metin ve adres varsa; site içi adres gösterilen dilin sayfasına gider. */
function heroCta(locale: string, text: string | null | undefined, rawHref: string | null) {
  const href = rawHref ? localizeHref(locale, rawHref) : null;
  return text && href ? { text, href } : null;
}

/* ───────────── Rotalar ───────────── */

export function registerPublicContent(app: Hono<AppEnv>) {
  const ipOf = (c: Context<AppEnv>) => c.get("ip") ?? "unknown";

  /** Yayındaki diller ve varsayılan dil (kök adres yönlendirmesi). */
  app.get("/locales", async (c) => {
    const services = c.get("services");
    return c.json(
      await cachedJson(
        services.redis,
        { name: "locales", tags: ["settings"], ttlSeconds: 300 },
        () => siteLocales(services.db),
      ),
    );
  });

  /** Site genel bilgileri + menü (her sayfada). */
  app.get("/site/:locale", async (c) => {
    const services = c.get("services");
    const locale = param(LOCALE, c.req.param("locale"));
    await assertLocale(services.db, locale);
    return c.json(
      await cachedJson(
        services.redis,
        { name: "site", tags: ["settings", "content", "regions", "catalog"], params: locale },
        async () => {
          const s = single(await services.db.select().from(siteSettings));
          const [t] = await services.db
            .select()
            .from(siteSettingsTranslations)
            .where(eq(siteSettingsTranslations.locale, locale));
          const imgs = await assetImages(services, [
            s.siteLogoAssetId,
            s.footerLogoAssetId,
            s.adminLogoAssetId,
            s.defaultOgImageAssetId,
            s.heroBackgroundAssetId,
            s.pageHeroBackgroundAssetId,
          ]);
          const img = (id: string | null) => (id ? (imgs.get(id) ?? null) : null);
          return {
            ...(await siteLocales(services.db)),
            locale,
            siteName: s.siteName,
            contact: { email: s.contactEmail, phone: s.contactPhone, address: s.contactAddress },
            /** Instagram kullanıcı adı (@ olmadan) ya da null. */
            instagram: s.instagramUsername,
            /** Diğer sosyal medya hesapları (yalnız dolu olanlar, sabit sırayla). */
            social: SOCIAL_KEYS.flatMap((k) => {
              const url = s.socialLinks[k];
              return url ? [{ name: SOCIAL_PLATFORMS[k].name, url }] : [];
            }),
            businessHours: t?.businessHours ?? null,
            footerCopyright: t?.footerCopyright ?? null,
            seo: {
              title: t?.defaultMetaTitle ?? null,
              description: t?.defaultMetaDescription ?? null,
              image: img(s.defaultOgImageAssetId),
            },
            logo: img(s.siteLogoAssetId),
            // Sekme simgesi (kare): boyut → adres. Yüklenmemişse site varsayılan simgeyi kullanır.
            favicon: await faviconSizes(services, s.faviconAssetId),
            footerLogo: img(s.footerLogoAssetId),
            // Alt bilgideki "Web geliştirici" imzası: panelin beyaz (koyu tema) logosu.
            developerLogo: img(s.adminLogoAssetId),
            hero: {
              enabled: s.heroEnabled,
              title: t?.heroTitle ?? null,
              subtitle: t?.heroSubtitle ?? null,
              badge: t?.heroBadgeText ?? null,
              primaryCta: heroCta(locale, t?.heroPrimaryCtaText, s.heroPrimaryCtaHref),
              secondaryCta: heroCta(locale, t?.heroSecondaryCtaText, s.heroSecondaryCtaHref),
              background: img(s.heroBackgroundAssetId),
              overlayOpacity: s.heroOverlayOpacity === null ? null : Number(s.heroOverlayOpacity),
            },
            pageHeroBackground: img(s.pageHeroBackgroundAssetId),
            // "Kiralık villalar" (tüm villalar) sayfası metinleri; boşsa site kendi varsayılanını kullanır.
            allVillas: {
              title: t?.allVillasTitle ?? null,
              intro: t?.allVillasIntro ?? null,
              metaTitle: t?.allVillasMetaTitle ?? null,
              metaDescription: t?.allVillasMetaDescription ?? null,
            },
            legal: await legalPages(services.db, locale),
            // İzleme ve doğrulama kodları: yalnız geçerli biçimde olanlar; izleme ziyaretçi izni olmadan yüklenmez.
            analytics: {
              gtmId: s.gtmContainerId && GTM_ID.test(s.gtmContainerId) ? s.gtmContainerId : null,
              ...cleanTracking(s.tracking),
            },
            menu: (await resolveMenu(services, locale)).map(({ id: _, children, ...m }) => ({
              ...m,
              children: children.map(({ id: _id, ...ch }) => ch),
            })),
            // Görüntüleme para birimi seçici (TL'den çeviri; 1 birim = kaç TL). Önbellek süresi kadar gecikebilir.
            rates: await publicRates(services),
            /** Ana görüntüleme para birimi (sayfalar bunda açılır; kuru yoksa site TL gösterir). */
            defaultCurrency: s.defaultCurrency,
          };
        },
      ),
    );
  });

  /** Anasayfa: öne çıkan villa tipleri, villalar ve son yazılar. */
  app.get("/home/:locale", async (c) => {
    const services = c.get("services");
    const locale = param(LOCALE, c.req.param("locale"));
    await assertLocale(services.db, locale);
    return c.json(
      await cachedJson(
        services.redis,
        {
          name: "home",
          tags: ["villas", "catalog", "content", "regions"],
          params: locale,
          ttlSeconds: 120,
        },
        async () => {
          const types = await services.db
            .select({
              id: villaTypes.id,
              name: villaTypeTranslations.name,
              slug: villaTypeTranslations.slug,
              coverAssetId: villaTypes.coverAssetId,
            })
            .from(villaTypes)
            .innerJoin(
              villaTypeTranslations,
              and(
                eq(villaTypeTranslations.typeId, villaTypes.id),
                eq(villaTypeTranslations.locale, locale),
              ),
            )
            .where(eq(villaTypes.showOnHomepage, true))
            .orderBy(asc(villaTypes.sortOrder));
          const covers = await assetImages(
            services,
            types.map((t) => t.coverAssetId),
          );
          // Tipteki sitede görünen villa sayısı (liste sayfasıyla aynı ölçüt: görünür + bu dilde çevirisi var).
          const counts = types.length
            ? await services.db
                .select({ typeId: villaTypeLinks.typeId, n: sql<number>`count(*)::int` })
                .from(villaTypeLinks)
                .innerJoin(villas, eq(villas.id, villaTypeLinks.villaId))
                .innerJoin(
                  villaTranslations,
                  and(
                    eq(villaTranslations.villaId, villas.id),
                    eq(villaTranslations.locale, locale),
                  ),
                )
                .where(
                  and(
                    villaVisible,
                    inArray(
                      villaTypeLinks.typeId,
                      types.map((t) => t.id),
                    ),
                  ),
                )
                .groupBy(villaTypeLinks.typeId)
            : [];
          const countOf = new Map(counts.map((r) => [r.typeId, r.n]));

          // Öne çıkan bölgeler: etkin aktif ve sitede görünen villası bulunan (alt bölgelerdeki villalar dahil) en
          // çok 6 bölge. Önce kapak görseli yüklenenler, sonra en çok villası olanlar seçilir; kapağı olmayan bölge
          // içindeki bir villanın fotoğrafıyla gösterilir. İl gibi en üst bölgeler yalnız kapağı varsa çıkar.
          const regionRows = (await services.db.execute(sql`
            SELECT r.id, r.cover_asset_id AS "coverAssetId", t.name, t.slug,
                   coalesce(t.seo_description, t.description) AS "about",
                   array_agg(DISTINCT v.id)::text[] AS "villaIds",
                   (SELECT coalesce(json_agg(c.variants), '[]'::json) FROM (
                      SELECT i.variants FROM villa_images i
                      JOIN villas cv ON cv.id = i.villa_id
                      WHERE i.is_cover AND i.status = 'ready' AND cv.id = ANY (array_agg(v.id))
                      ORDER BY cv.sort_order, cv.id LIMIT 6
                   ) c) AS "villaCovers"
            FROM regions r
            JOIN region_translations t ON t.region_id = r.id AND t.locale = ${locale}
            JOIN regions vr ON r.id = ANY (vr.path)
            JOIN villas v ON v.region_id = vr.id
            JOIN villa_translations vt ON vt.villa_id = v.id AND vt.locale = ${locale}
            WHERE (r.cover_asset_id IS NOT NULL OR r.depth > 0)
              AND ${regionEffectivelyActive(sql`r.id`)}
              AND v.is_active AND v.deleted_at IS NULL
              AND ${regionEffectivelyActive(sql`v.region_id`)}
            GROUP BY r.id, t.name, t.slug, t.seo_description, t.description
            HAVING r.cover_asset_id IS NOT NULL OR EXISTS (
              SELECT 1 FROM villa_images i
              WHERE i.is_cover AND i.status = 'ready' AND i.villa_id = ANY (array_agg(v.id)))
            ORDER BY (r.cover_asset_id IS NOT NULL) DESC, count(DISTINCT v.id) DESC, r.sort_order, t.name
            LIMIT 6
          `)) as unknown as {
            id: string;
            coverAssetId: string | null;
            name: string;
            slug: string;
            about: string | null;
            villaIds: string[];
            villaCovers: unknown[];
          }[];
          regionRows.sort((a, b) => b.villaIds.length - a.villaIds.length);
          const [regionCovers, regionPrices] = await Promise.all([
            assetImages(
              services,
              regionRows.map((r) => r.coverAssetId),
            ),
            fromNightlyPrices(services, [...new Set(regionRows.flatMap((r) => r.villaIds))]),
          ]);
          const minPrice = (ids: string[]) => {
            const ps = ids
              .map((id) => regionPrices.get(id))
              .filter((p): p is number => typeof p === "number");
            return ps.length ? Math.min(...ps) : null;
          };
          // İç içe bölgelerde (Kaş, Üzümlü) aynı villa fotoğrafı mümkünse iki kez kullanılmaz.
          const usedCovers = new Set<string>();
          const regionImage = (r: (typeof regionRows)[number]) => {
            const own = r.coverAssetId ? regionCovers.get(r.coverAssetId) : null;
            if (own) return own;
            const images = r.villaCovers.flatMap((v) => toImage(services.storage, v, r.name) ?? []);
            const pick = images.find((i) => !usedCovers.has(i.src)) ?? images[0] ?? null;
            if (pick) usedCovers.add(pick.src);
            return pick;
          };
          return {
            villaTypes: types.map((t) => ({
              name: t.name,
              path: sitePath(locale, "villa_type", t.slug),
              image: t.coverAssetId ? (covers.get(t.coverAssetId) ?? null) : null,
              villaCount: countOf.get(t.id) ?? 0,
            })),
            regions: regionRows.map((r) => ({
              name: r.name,
              path: sitePath(locale, "region", r.slug),
              about: plainExcerpt(r.about, 90),
              image: regionImage(r),
              villaCount: r.villaIds.length,
              fromNightlyMinor: minPrice(r.villaIds),
            })),
            villas: await homepageVillas(services, locale),
            deals: await discountedVillas(services, locale),
            posts: (await blogList(services, locale, { page: 1, perPage: 3 })).items,
            reviews: await homepageReviews(services, locale),
            // Sık sorulan sorular: yayındaki ve bu dilde çevirisi olanlar, admin sırasıyla.
            faqs: await services.db
              .select({ question: faqTranslations.question, answer: faqTranslations.answer })
              .from(faqs)
              .innerJoin(
                faqTranslations,
                and(eq(faqTranslations.faqId, faqs.id), eq(faqTranslations.locale, locale)),
              )
              .where(eq(faqs.isActive, true))
              .orderBy(asc(faqs.sortOrder), asc(faqs.createdAt)),
          };
        },
      ),
    );
  });

  /** CMS sayfası. */
  app.get("/pages/:locale/:slug", async (c) => {
    const services = c.get("services");
    const locale = param(LOCALE, c.req.param("locale"));
    const slug = param(SLUG, c.req.param("slug"));
    await assertLocale(services.db, locale);
    const data = await cachedJson(
      services.redis,
      { name: "page", tags: ["content"], params: `${locale}:${slug}` },
      async () => {
        const [row] = await services.db
          .select({ page: pages, t: pageTranslations })
          .from(pageTranslations)
          .innerJoin(pages, eq(pages.id, pageTranslations.pageId))
          .where(
            and(
              eq(pageTranslations.locale, locale),
              eq(pageTranslations.slug, slug),
              eq(pages.isActive, true),
            ),
          );
        if (!row) return null;
        const alternates = await services.db
          .select({ locale: pageTranslations.locale, slug: pageTranslations.slug })
          .from(pageTranslations)
          .where(eq(pageTranslations.pageId, row.page.id));
        const imgs = await assetImages(services, [row.page.coverAssetId]);
        return {
          id: row.page.id,
          title: row.t.title,
          excerpt: row.t.excerpt,
          body: row.t.body,
          seoTitle: row.t.seoTitle,
          seoDescription: row.t.seoDescription,
          noindex: row.page.noindex,
          cover: row.page.coverAssetId ? (imgs.get(row.page.coverAssetId) ?? null) : null,
          updatedAt: row.page.updatedAt,
          alternates: await publishedAlternates(
            services,
            alternates.map((a) => ({ locale: a.locale, path: sitePath(a.locale, "page", a.slug) })),
          ),
        };
      },
    );
    if (!data) throw notFound();
    return c.json(data);
  });

  /** Blog listesi (isteğe bağlı kategori), sayfalı. */
  app.get("/blog/:locale", async (c) => {
    const services = c.get("services");
    const locale = param(LOCALE, c.req.param("locale"));
    await assertLocale(services.db, locale);
    const q = parseQuery(
      c,
      z.object({
        page: z.coerce.number().int().min(1).max(1000).default(1),
        category: SLUG.optional(),
      }),
    );
    const data = await cachedJson(
      services.redis,
      {
        name: "blog",
        tags: ["content"],
        params: `${locale}:${q.page}:${q.category ?? ""}`,
        ttlSeconds: 120,
      },
      async () => {
        let category: Awaited<ReturnType<typeof categoryBySlug>> = null;
        if (q.category) {
          category = await categoryBySlug(services, locale, q.category);
          if (!category) return null;
        }
        return {
          category,
          ...(await blogList(services, locale, {
            page: q.page,
            perPage: 12,
            ...(category ? { categoryId: category.id } : {}),
          })),
        };
      },
    );
    if (!data) throw notFound();
    return c.json(data);
  });

  app.get("/blog/:locale/categories", async (c) => {
    const services = c.get("services");
    const locale = param(LOCALE, c.req.param("locale"));
    await assertLocale(services.db, locale);
    return c.json(
      await cachedJson(
        services.redis,
        { name: "blog-cats", tags: ["content"], params: locale, ttlSeconds: 120 },
        async () => {
          const rows = await services.db
            .select({
              name: blogCategoryTranslations.name,
              slug: blogCategoryTranslations.slug,
              posts: sql<number>`(SELECT count(*)::int FROM blog_posts p JOIN blog_post_translations pt ON pt.post_id = p.id AND pt.locale = ${locale}
              WHERE p.category_id = ${blogCategories.id} AND p.is_active AND p.published_at <= ${services.now().toISOString()}::timestamptz)`,
            })
            .from(blogCategories)
            .innerJoin(
              blogCategoryTranslations,
              and(
                eq(blogCategoryTranslations.categoryId, blogCategories.id),
                eq(blogCategoryTranslations.locale, locale),
              ),
            )
            .where(eq(blogCategories.isActive, true))
            .orderBy(asc(blogCategories.sortOrder));
          return {
            items: rows
              .filter((r) => r.posts > 0)
              .map((r) => ({ ...r, path: sitePath(locale, "blog_category", r.slug) })),
          };
        },
      ),
    );
  });

  app.get("/blog/:locale/posts/:slug", async (c) => {
    const services = c.get("services");
    const locale = param(LOCALE, c.req.param("locale"));
    const slug = param(SLUG, c.req.param("slug"));
    await assertLocale(services.db, locale);
    const data = await cachedJson(
      services.redis,
      { name: "post", tags: ["content"], params: `${locale}:${slug}`, ttlSeconds: 120 },
      async () => {
        const [row] = await services.db
          .select({ post: blogPosts, t: blogPostTranslations })
          .from(blogPostTranslations)
          .innerJoin(blogPosts, eq(blogPosts.id, blogPostTranslations.postId))
          .where(
            and(
              eq(blogPostTranslations.locale, locale),
              eq(blogPostTranslations.slug, slug),
              postPublished(services.now()),
            ),
          );
        if (!row) return null;
        const alternates = await services.db
          .select({ locale: blogPostTranslations.locale, slug: blogPostTranslations.slug })
          .from(blogPostTranslations)
          .where(eq(blogPostTranslations.postId, row.post.id));
        const imgs = await assetImages(services, [row.post.coverAssetId, row.post.ogImageAssetId]);
        const category = row.post.categoryId
          ? await categoryById(services, locale, row.post.categoryId)
          : null;
        // Aynı kategorideki yazılar önce; üçe tamamlanmıyorsa en yeni diğer yazılar eklenir.
        const near = category
          ? (await blogList(services, locale, { page: 1, perPage: 4, categoryId: category.id }))
              .items
          : [];
        const latest = (await blogList(services, locale, { page: 1, perPage: 7 })).items;
        const related = [...new Map([...near, ...latest].map((p) => [p.slug, p])).values()]
          .filter((p) => p.slug !== slug)
          .slice(0, 3);
        return {
          id: row.post.id,
          title: row.t.title,
          excerpt: row.t.excerpt,
          body: row.t.body,
          seoTitle: row.t.seoTitle,
          seoDescription: row.t.seoDescription,
          author: row.post.author,
          publishedAt: row.post.publishedAt,
          updatedAt: row.post.updatedAt,
          noindex: row.post.noindex,
          cover: row.post.coverAssetId ? (imgs.get(row.post.coverAssetId) ?? null) : null,
          ogImage: row.post.ogImageAssetId ? (imgs.get(row.post.ogImageAssetId) ?? null) : null,
          category,
          related,
          alternates: await publishedAlternates(
            services,
            alternates.map((a) => ({
              locale: a.locale,
              path: sitePath(a.locale, "blog_post", a.slug),
            })),
          ),
        };
      },
    );
    if (!data) throw notFound();
    return c.json(data);
  });

  /** Villa detayı (yayındaki). */
  app.get("/villas/:locale/:slug", async (c) => {
    const services = c.get("services");
    const locale = param(LOCALE, c.req.param("locale"));
    const slug = param(SLUG, c.req.param("slug"));
    await assertLocale(services.db, locale);
    const [hit] = await services.db
      .select({ id: villas.id })
      .from(villaTranslations)
      .innerJoin(villas, eq(villas.id, villaTranslations.villaId))
      .where(
        and(eq(villaTranslations.locale, locale), eq(villaTranslations.slug, slug), villaVisible),
      );
    if (!hit) throw notFound();
    return c.json(
      await cachedJson(
        services.redis,
        {
          name: "villa",
          tags: ["villas", `villa:${hit.id}`, "regions", "catalog"],
          params: `${locale}:${hit.id}`,
        },
        () => villaPublicDetail(services, hit.id, locale, false),
      ),
    );
  });

  /**
   * Gizli villa sayfası: token ile (yayında olmayan villa da açılır). Her zaman noindex; önbelleğe alınmaz.
   * Token geçersizse 404 (ayrıntı verilmez). IP başına hız sınırı.
   */
  app.get("/private-villas/:locale/:token", async (c) => {
    const services = c.get("services");
    await consume(services.redis, tokenLookupPerIp(ipOf(c)));
    const locale = param(LOCALE, c.req.param("locale"));
    const token = param(TOKEN, c.req.param("token"));
    await assertLocale(services.db, locale);
    const [hit] = await services.db
      .select({ id: villas.id })
      .from(villas)
      .where(and(eq(villas.privateAccessTokenHash, sha256Hex(token)), isNull(villas.deletedAt)));
    if (!hit) throw notFound();
    const detail = await villaPublicDetail(services, hit.id, locale, true);
    c.header("Cache-Control", "private, no-store");
    return c.json(detail);
  });

  const liveSharedList = async (services: Services, token: string) => {
    const [list] = await services.db
      .select()
      .from(sharedVillaLists)
      .where(
        and(
          eq(sharedVillaLists.tokenHash, sha256Hex(token)),
          isNull(sharedVillaLists.revokedAt),
          or(isNull(sharedVillaLists.expiresAt), gt(sharedVillaLists.expiresAt, services.now())),
        ),
      );
    if (!list) throw notFound();
    return { list, params: SharedListParams.catch(null).parse(list.searchParams) };
  };

  /**
   * Admin'in müşteriye seçtiği villalar. Tarih seçildiyse kartlar o tarihlerin toplam fiyatını taşır; doluluk açıldığı
   * anda yeniden bakılır (liste gönderildikten sonra dolan villa öyle gösterilir). Yayında olmayan villa yalnız bu
   * listenin içinden açılır; liste bitince o da kapanır. Eski kayıtlarda (parametresiz) yalnız yayındakiler görünür.
   */
  app.get("/shared-lists/:locale/:token", async (c) => {
    const services = c.get("services");
    await consume(services.redis, tokenLookupPerIp(ipOf(c)));
    const locale = param(LOCALE, c.req.param("locale"));
    const token = param(TOKEN, c.req.param("token"));
    await assertLocale(services.db, locale);
    const { list, params } = await liveSharedList(services, token);
    const base = sitePath(locale, "shared_list", token);
    const cards = await villaCards(services, locale, inArray(villas.id, list.villaIds), {
      limit: 200,
      ...(params ? { hiddenPath: (id: string) => `${base}/${id}` } : {}),
    });
    // Admin'in seçtiği sıra korunur.
    const order = new Map(list.villaIds.map((id, i) => [id, i]));
    cards.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    const stay = params ? await sharedListStay(services, list.villaIds, params) : null;
    c.header("Cache-Control", "private, no-store");
    return c.json({
      title: list.title,
      note: list.note,
      expiresAt: list.expiresAt,
      checkIn: stay?.checkIn ?? null,
      checkOut: stay?.checkOut ?? null,
      guests: params?.guests ?? null,
      villas: cards.map((v) =>
        stay
          ? {
              ...v,
              stay: stay.prices.get(v.id) ?? null,
              availability: stay.prices.has(v.id)
                ? "free"
                : stay.flexible.has(v.id)
                  ? "nearby"
                  : "taken",
            }
          : v,
      ),
    });
  });

  /** Listedeki yayında olmayan villanın sayfası: liste geçerliyken ve villa listedeyken açılır. */
  app.get("/shared-lists/:locale/:token/villas/:id", async (c) => {
    const services = c.get("services");
    await consume(services.redis, tokenLookupPerIp(ipOf(c)));
    const locale = param(LOCALE, c.req.param("locale"));
    const token = param(TOKEN, c.req.param("token"));
    const id = uuidParam(c, "id");
    await assertLocale(services.db, locale);
    const { list, params } = await liveSharedList(services, token);
    if (!params || !list.villaIds.includes(id)) throw notFound();
    const [hit] = await services.db
      .select({ id: villas.id })
      .from(villas)
      .where(and(eq(villas.id, id), isNull(villas.deletedAt)));
    if (!hit) throw notFound();
    c.header("Cache-Control", "private, no-store");
    return c.json(await villaPublicDetail(services, id, locale, true));
  });

  /** Bölge sayfası: bölge bilgisi, alt bölgeler ve (alt bölgeler dahil) villalar. */
  app.get("/regions/:locale/:slug", async (c) => {
    const services = c.get("services");
    const locale = param(LOCALE, c.req.param("locale"));
    const slug = param(SLUG, c.req.param("slug"));
    await assertLocale(services.db, locale);
    const q = parseQuery(c, z.object({ page: z.coerce.number().int().min(1).max(500).default(1) }));
    const data = await cachedJson(
      services.redis,
      {
        name: "region",
        tags: ["regions", "villas", "catalog"],
        params: `${locale}:${slug}:${q.page}`,
      },
      async () => {
        const [r] = await services.db
          .select({ region: regions, t: regionTranslations })
          .from(regionTranslations)
          .innerJoin(regions, eq(regions.id, regionTranslations.regionId))
          .where(
            and(
              eq(regionTranslations.locale, locale),
              eq(regionTranslations.slug, slug),
              regionEffectivelyActive(sql`${regions.id}`),
            ),
          );
        if (!r) return null;
        const children = await services.db
          .select({ name: regionTranslations.name, slug: regionTranslations.slug })
          .from(regions)
          .innerJoin(
            regionTranslations,
            and(eq(regionTranslations.regionId, regions.id), eq(regionTranslations.locale, locale)),
          )
          .where(and(eq(regions.parentId, r.region.id), eq(regions.isActive, true)))
          .orderBy(asc(regions.sortOrder));
        const breadcrumb = await services.db
          .select({
            name: regionTranslations.name,
            slug: regionTranslations.slug,
            depth: regions.depth,
          })
          .from(regions)
          .innerJoin(
            regionTranslations,
            and(eq(regionTranslations.regionId, regions.id), eq(regionTranslations.locale, locale)),
          )
          .where(inArray(regions.id, r.region.path))
          .orderBy(asc(regions.depth));
        const inRegion = sql`${villas.regionId} IN (SELECT id FROM regions WHERE path @> ARRAY[${r.region.id}::uuid])`;
        const perPage = 24;
        const [total] = await services.db
          .select({ n: sql<number>`count(*)::int` })
          .from(villas)
          .innerJoin(
            villaTranslations,
            and(eq(villaTranslations.villaId, villas.id), eq(villaTranslations.locale, locale)),
          )
          .where(and(villaVisible, inRegion));
        const alternates = await services.db
          .select({ locale: regionTranslations.locale, slug: regionTranslations.slug })
          .from(regionTranslations)
          .where(eq(regionTranslations.regionId, r.region.id));
        const imgs = await assetImages(services, [r.region.coverAssetId]);
        return {
          name: r.t.name,
          description: r.t.description,
          seoTitle: r.t.seoTitle,
          seoDescription: r.t.seoDescription,
          cover: r.region.coverAssetId ? (imgs.get(r.region.coverAssetId) ?? null) : null,
          breadcrumb: breadcrumb.map((b) => ({
            name: b.name,
            path: sitePath(locale, "region", b.slug),
          })),
          children: children.map((ch) => ({
            name: ch.name,
            path: sitePath(locale, "region", ch.slug),
          })),
          villas: await villaCards(services, locale, inRegion, {
            limit: perPage,
            offset: (q.page - 1) * perPage,
          }),
          page: q.page,
          perPage,
          total: total?.n ?? 0,
          alternates: await publishedAlternates(
            services,
            alternates.map((a) => ({
              locale: a.locale,
              path: sitePath(a.locale, "region", a.slug),
            })),
          ),
        };
      },
    );
    if (!data) throw notFound();
    return c.json(data);
  });

  /** Villa tipi sayfası. */
  app.get("/villa-types/:locale/:slug", async (c) => {
    const services = c.get("services");
    const locale = param(LOCALE, c.req.param("locale"));
    const slug = param(SLUG, c.req.param("slug"));
    await assertLocale(services.db, locale);
    const q = parseQuery(c, z.object({ page: z.coerce.number().int().min(1).max(500).default(1) }));
    const data = await cachedJson(
      services.redis,
      {
        name: "vtype",
        tags: ["catalog", "villas", "regions"],
        params: `${locale}:${slug}:${q.page}`,
      },
      async () => {
        const [t] = await services.db
          .select({ type: villaTypes, t: villaTypeTranslations })
          .from(villaTypeTranslations)
          .innerJoin(villaTypes, eq(villaTypes.id, villaTypeTranslations.typeId))
          .where(
            and(eq(villaTypeTranslations.locale, locale), eq(villaTypeTranslations.slug, slug)),
          );
        if (!t) return null;
        const ofType = sql`EXISTS (SELECT 1 FROM villa_type_links l WHERE l.villa_id = ${villas.id} AND l.type_id = ${t.type.id})`;
        const perPage = 24;
        const [total] = await services.db
          .select({ n: sql<number>`count(*)::int` })
          .from(villas)
          .innerJoin(
            villaTranslations,
            and(eq(villaTranslations.villaId, villas.id), eq(villaTranslations.locale, locale)),
          )
          .where(and(villaVisible, ofType));
        const alternates = await services.db
          .select({ locale: villaTypeTranslations.locale, slug: villaTypeTranslations.slug })
          .from(villaTypeTranslations)
          .where(eq(villaTypeTranslations.typeId, t.type.id));
        const imgs = await assetImages(services, [t.type.coverAssetId]);
        return {
          name: t.t.name,
          cover: t.type.coverAssetId ? (imgs.get(t.type.coverAssetId) ?? null) : null,
          villas: await villaCards(services, locale, ofType, {
            limit: perPage,
            offset: (q.page - 1) * perPage,
          }),
          page: q.page,
          perPage,
          total: total?.n ?? 0,
          alternates: await publishedAlternates(
            services,
            alternates.map((a) => ({
              locale: a.locale,
              path: sitePath(a.locale, "villa_type", a.slug),
            })),
          ),
        };
      },
    );
    if (!data) throw notFound();
    return c.json(data);
  });

  /**
   * Eski slug → güncel adres (301). Hedef yayında değilse 404 (yönlendirme ölü sayfaya götürmez).
   * kind: villa | region | villa_type | page | blog_post | blog_category
   */
  app.get("/redirects/:locale/:kind/:slug", async (c) => {
    const services = c.get("services");
    const locale = param(LOCALE, c.req.param("locale"));
    const kind = param(
      z.enum(["villa", "region", "villa_type", "page", "blog_post", "blog_category"]),
      c.req.param("kind"),
    );
    const slug = param(SLUG, c.req.param("slug"));
    const data = await cachedJson(
      services.redis,
      {
        name: "redirect",
        tags: ["redirects", "content", "villas", "regions", "catalog"],
        params: `${locale}:${kind}:${slug}`,
      },
      async () => {
        const [r] = await services.db
          .select({ entityId: urlRedirects.entityId, statusCode: urlRedirects.statusCode })
          .from(urlRedirects)
          .where(
            and(
              eq(urlRedirects.entityKind, kind),
              eq(urlRedirects.locale, locale),
              eq(urlRedirects.oldSlug, slug),
            ),
          );
        // Kayıtlı eski slug yoksa: aynı slug başka dilde kullanılıyor olabilir (eski site bağlantıları).
        const entityId = r?.entityId ?? (await entityBySlugAnyLocale(services.db, kind, slug));
        if (!entityId) return null;
        const current = await currentPublicSlug(services, kind, entityId, locale);
        // Aynı adres dönerse sayfa zaten açılamamıştır (ör. pasif kayıt): döngü yerine 404.
        if (current && current !== slug)
          return { path: sitePath(locale, kind, current), statusCode: r?.statusCode ?? 301 };
        if (current) return null;
        // Bu dilde çevirisi yok: varsayılan dildeki sayfaya GEÇİCİ gider (çeviri sonra eklenebilir).
        const { defaultLocale } = await siteLocales(services.db);
        if (defaultLocale === locale) return null;
        const fallback = await currentPublicSlug(services, kind, entityId, defaultLocale);
        return fallback ? { path: sitePath(defaultLocale, kind, fallback), statusCode: 302 } : null;
      },
    );
    if (!data) throw notFound();
    return c.json(data);
  });

  /** Sitemap verisi: yayındaki ve indekslenebilir tüm adresler (dil alternatifleriyle). */
  app.get("/sitemap", async (c) => {
    const services = c.get("services");
    return c.json(
      await cachedJson(
        services.redis,
        {
          name: "sitemap",
          tags: ["content", "villas", "regions", "catalog", "settings"],
          ttlSeconds: 900,
        },
        () => sitemapEntries(services),
      ),
    );
  });
}

/* ───────────── Yardımcılar ───────────── */

/** Yayında: aktif ve yayın tarihi gelmiş (uygulama saatiyle; planlı yazı o ana kadar görünmez). */
function postPublished(now: Date): SQL {
  return and(eq(blogPosts.isActive, true), lte(blogPosts.publishedAt, now)) as SQL;
}

/** Yalnız sitede yayında olan dillerin alternatifleri. */
async function publishedAlternates(services: Services, list: { locale: string; path: string }[]) {
  const { locales: live } = await siteLocales(services.db);
  return list.filter((a) => live.includes(a.locale));
}

async function categoryBySlug(services: Services, locale: string, slug: string) {
  const [row] = await services.db
    .select({
      id: blogCategories.id,
      name: blogCategoryTranslations.name,
      slug: blogCategoryTranslations.slug,
      description: blogCategoryTranslations.description,
      seoTitle: blogCategoryTranslations.seoTitle,
      seoDescription: blogCategoryTranslations.seoDescription,
    })
    .from(blogCategoryTranslations)
    .innerJoin(blogCategories, eq(blogCategories.id, blogCategoryTranslations.categoryId))
    .where(
      and(
        eq(blogCategoryTranslations.locale, locale),
        eq(blogCategoryTranslations.slug, slug),
        eq(blogCategories.isActive, true),
      ),
    );
  if (!row) return null;
  const alternates = await services.db
    .select({ locale: blogCategoryTranslations.locale, slug: blogCategoryTranslations.slug })
    .from(blogCategoryTranslations)
    .where(eq(blogCategoryTranslations.categoryId, row.id));
  return {
    ...row,
    path: sitePath(locale, "blog_category", row.slug),
    alternates: await publishedAlternates(
      services,
      alternates.map((a) => ({
        locale: a.locale,
        path: sitePath(a.locale, "blog_category", a.slug),
      })),
    ),
  };
}

async function categoryById(services: Services, locale: string, id: string) {
  const [row] = await services.db
    .select({
      id: blogCategories.id,
      name: blogCategoryTranslations.name,
      slug: blogCategoryTranslations.slug,
    })
    .from(blogCategoryTranslations)
    .innerJoin(blogCategories, eq(blogCategories.id, blogCategoryTranslations.categoryId))
    .where(
      and(
        eq(blogCategoryTranslations.categoryId, id),
        eq(blogCategoryTranslations.locale, locale),
        eq(blogCategories.isActive, true),
      ),
    );
  return row ? { ...row, path: sitePath(locale, "blog_category", row.slug) } : null;
}

async function blogList(
  services: Services,
  locale: string,
  opts: { page: number; perPage: number; categoryId?: string },
) {
  const where = and(
    postPublished(services.now()),
    opts.categoryId ? eq(blogPosts.categoryId, opts.categoryId) : undefined,
  );
  const rows = await services.db
    .select({
      title: blogPostTranslations.title,
      slug: blogPostTranslations.slug,
      excerpt: blogPostTranslations.excerpt,
      publishedAt: blogPosts.publishedAt,
      coverAssetId: blogPosts.coverAssetId,
      categoryName: sql<
        string | null
      >`(SELECT t.name FROM blog_category_translations t JOIN blog_categories bc ON bc.id = t.category_id AND bc.is_active WHERE t.category_id = ${blogPosts.categoryId} AND t.locale = ${locale})`,
      categorySlug: sql<
        string | null
      >`(SELECT t.slug FROM blog_category_translations t JOIN blog_categories bc ON bc.id = t.category_id AND bc.is_active WHERE t.category_id = ${blogPosts.categoryId} AND t.locale = ${locale})`,
    })
    .from(blogPosts)
    .innerJoin(
      blogPostTranslations,
      and(eq(blogPostTranslations.postId, blogPosts.id), eq(blogPostTranslations.locale, locale)),
    )
    .where(where)
    .orderBy(desc(blogPosts.publishedAt), asc(blogPosts.id))
    .limit(opts.perPage)
    .offset((opts.page - 1) * opts.perPage);
  const [total] = await services.db
    .select({ n: sql<number>`count(*)::int` })
    .from(blogPosts)
    .innerJoin(
      blogPostTranslations,
      and(eq(blogPostTranslations.postId, blogPosts.id), eq(blogPostTranslations.locale, locale)),
    )
    .where(where);
  const imgs = await assetImages(
    services,
    rows.map((r) => r.coverAssetId),
  );
  return {
    page: opts.page,
    perPage: opts.perPage,
    total: total?.n ?? 0,
    items: rows.map((r) => ({
      title: r.title,
      slug: r.slug,
      path: sitePath(locale, "blog_post", r.slug),
      excerpt: r.excerpt,
      publishedAt: r.publishedAt,
      image: r.coverAssetId ? (imgs.get(r.coverAssetId) ?? null) : null,
      category:
        r.categoryName && r.categorySlug
          ? { name: r.categoryName, path: sitePath(locale, "blog_category", r.categorySlug) }
          : null,
    })),
  };
}

/** `shared_villa_lists.search_params`: yeni listelerde her zaman dolu; eski kayıtlarda null. */
const SharedListParams = z
  .object({
    checkIn: z.string().nullable(),
    checkOut: z.string().nullable(),
    guests: z.number().nullable(),
  })
  .nullable();

/** Listenin tarihlerinde her villanın fiyatı; tarih yoksa ya da geçmişse null (kartta başlangıç fiyatı). */
async function sharedListStay(
  services: Services,
  villaIds: string[],
  params: { checkIn: string | null; checkOut: string | null },
) {
  const ctx = await searchContext(services);
  const { stay } = resolveStay(params, ctx);
  if (!stay) return null;
  const rows = await services.db
    .select(matchColumns)
    .from(villas)
    .where(and(inArray(villas.id, villaIds), isNull(villas.deletedAt)));
  const { matches, flexibleIds } = await matchVillas(
    services.db,
    rows,
    { stay, guests: null, bedrooms: null, priceMin: null, priceMax: null },
    ctx,
    { flex: true, sort: "recommended" },
  );
  return {
    checkIn: stay.start,
    checkOut: stay.end,
    prices: new Map(matches.map((m) => [m.id, m.stay])),
    flexible: new Set(flexibleIds.map((f) => f.id)),
  };
}

async function villaPublicDetail(
  services: Services,
  id: string,
  locale: string,
  privateLink: boolean,
) {
  const { db, storage } = services;
  const [v] = await db.select().from(villas).where(eq(villas.id, id));
  if (!v) throw notFound();
  const translations = await db
    .select({
      locale: villaTranslations.locale,
      title: villaTranslations.title,
      slug: villaTranslations.slug,
      description: villaTranslations.description,
      badge: villaTranslations.badge,
      seoTitle: villaTranslations.seoTitle,
      seoDescription: villaTranslations.seoDescription,
    })
    .from(villaTranslations)
    .where(eq(villaTranslations.villaId, id));
  // İstenen dilde çeviri yoksa: genel sayfada 404; gizli bağlantıda varsayılan dile düşülür (bağlantı paylaşılmıştır).
  const { defaultLocale } = await siteLocales(db);
  const t =
    translations.find((x) => x.locale === locale) ??
    (privateLink ? translations.find((x) => x.locale === defaultLocale) : undefined);
  if (!t) throw notFound();
  const names = <T extends { name: string }>(rows: T[]) => rows.map((r) => r.name);
  const [types, features, rules, inclusions, images, pools, distances, videos] = await Promise.all([
    db
      .select({ name: villaTypeTranslations.name, slug: villaTypeTranslations.slug })
      .from(villaTypeLinks)
      .innerJoin(
        villaTypeTranslations,
        and(
          eq(villaTypeTranslations.typeId, villaTypeLinks.typeId),
          eq(villaTypeTranslations.locale, locale),
        ),
      )
      .where(eq(villaTypeLinks.villaId, id)),
    db
      .select({ name: featureTranslations.name, icon: featuresTable.icon })
      .from(villaFeatureLinks)
      .innerJoin(
        featureTranslations,
        and(
          eq(featureTranslations.featureId, villaFeatureLinks.featureId),
          eq(featureTranslations.locale, locale),
        ),
      )
      .innerJoin(featuresTable, eq(featuresTable.id, villaFeatureLinks.featureId))
      .where(eq(villaFeatureLinks.villaId, id))
      .orderBy(asc(featuresTable.sortOrder), asc(featuresTable.id)),
    db
      .select({ name: houseRuleTranslations.title, icon: houseRulesTable.icon })
      .from(villaRuleLinks)
      .innerJoin(
        houseRuleTranslations,
        and(
          eq(houseRuleTranslations.ruleId, villaRuleLinks.ruleId),
          eq(houseRuleTranslations.locale, locale),
        ),
      )
      .innerJoin(houseRulesTable, eq(houseRulesTable.id, villaRuleLinks.ruleId))
      .where(eq(villaRuleLinks.villaId, id))
      .orderBy(asc(houseRulesTable.sortOrder), asc(houseRulesTable.id)),
    db
      .select({ name: priceInclusionTranslations.title, icon: priceInclusionsTable.icon })
      .from(villaInclusionLinks)
      .innerJoin(
        priceInclusionTranslations,
        and(
          eq(priceInclusionTranslations.inclusionId, villaInclusionLinks.inclusionId),
          eq(priceInclusionTranslations.locale, locale),
        ),
      )
      .innerJoin(priceInclusionsTable, eq(priceInclusionsTable.id, villaInclusionLinks.inclusionId))
      .where(eq(villaInclusionLinks.villaId, id))
      .orderBy(asc(priceInclusionsTable.sortOrder), asc(priceInclusionsTable.id)),
    db
      .select({
        variants: villaImages.variants,
        isCover: villaImages.isCover,
        alt: villaImageTranslations.alt,
      })
      .from(villaImages)
      .leftJoin(
        villaImageTranslations,
        and(
          eq(villaImageTranslations.imageId, villaImages.id),
          eq(villaImageTranslations.locale, locale),
        ),
      )
      .where(and(eq(villaImages.villaId, id), eq(villaImages.status, "ready")))
      .orderBy(desc(villaImages.isCover), asc(villaImages.sortOrder)),
    db
      .select({
        kind: villaPools.kind,
        poolType: villaPools.poolType,
        widthM: villaPools.widthM,
        lengthM: villaPools.lengthM,
        depthM: villaPools.depthM,
        sheltered: villaPools.sheltered,
      })
      .from(villaPools)
      .where(eq(villaPools.villaId, id)),
    db
      .select({
        // Yer adı istenen dilde; yoksa varsayılan dilde. Sütun tam adla yazılır: Drizzle tek tablolu sorguda
        // tablo adını atar ve alt sorgudaki "place_id" t.place_id'ye bağlanırdı.
        title: sql<string>`coalesce(
          (SELECT t.title FROM distance_place_translations t WHERE t.place_id = "villa_distances"."place_id" AND t.locale = ${locale}),
          (SELECT t.title FROM distance_place_translations t WHERE t.place_id = "villa_distances"."place_id" AND t.locale = ${defaultLocale}),
          '')`,
        value: villaDistances.value,
        unit: villaDistances.unit,
        icon: sql<
          string | null
        >`(SELECT p.icon FROM distance_places p WHERE p.id = "villa_distances"."place_id")`,
      })
      .from(villaDistances)
      .where(eq(villaDistances.villaId, id))
      .orderBy(asc(villaDistances.sortOrder)),
    db
      .select({ youtubeId: villaVideos.youtubeId })
      .from(villaVideos)
      .where(eq(villaVideos.villaId, id))
      .orderBy(asc(villaVideos.sortOrder)),
  ]);
  const region = v.regionId
    ? await db
        .select({
          name: regionTranslations.name,
          slug: regionTranslations.slug,
          depth: regions.depth,
        })
        .from(regions)
        .innerJoin(
          regionTranslations,
          and(eq(regionTranslations.regionId, regions.id), eq(regionTranslations.locale, t.locale)),
        )
        .where(
          sql`${regions.id} = ANY ((SELECT path FROM regions WHERE id = ${v.regionId})::uuid[])`,
        )
        .orderBy(asc(regions.depth))
    : [];
  const publicAlternates = privateLink
    ? []
    : await publishedAlternates(
        services,
        translations.map((x) => ({ locale: x.locale, path: sitePath(x.locale, "villa", x.slug) })),
      );
  return {
    id: v.id,
    locale: t.locale,
    title: t.title,
    slug: t.slug,
    /** Düz metin (JSON-LD, özetler); sayfada gösterilecek biçimli hali `descriptionHtml`. */
    description: plainExcerpt(t.description, 5000),
    descriptionHtml: richTextFromStored(t.description),
    badge: t.badge,
    seoTitle: t.seoTitle,
    seoDescription: t.seoDescription,
    // Gizli bağlantıyla açılan veya noindex işaretli sayfa arama motoruna kapalıdır.
    noindex: privateLink || v.noindex || !v.isActive,
    privateLink,
    /** Takvim ve teklif yalnız yayındaki villada (taslak villa gizli bağlantıyla görülebilir ama talep alınmaz). */
    bookable: v.isActive && !v.deletedAt,
    maxGuests: v.maxGuests,
    bedrooms: v.bedrooms,
    bathrooms: v.bathrooms,
    bedroomLayout: storedBedrooms(v.bedroomLayout),
    bathroomLayout: storedBathrooms(v.bathroomLayout),
    minimumStayNights: v.minimumStayNights,
    /** Giriş / çıkış saati (SS:DD); boşsa null. */
    checkInTime: v.checkInTime,
    checkOutTime: v.checkOutTime,
    fromNightlyMinor: (await fromNightlyPrices(services, [v.id])).get(v.id) ?? null,
    /** Dönem fiyatları (TRY kuruş/gece, indirim dahil; bugünden itibaren). */
    pricePeriods: await villaPricePeriods(services, v.id),
    /** Güncel kurlar (1 birim = kaç TL); fiyat tablosunda döviz karşılığı göstermek için. Tanımsız kur yok. */
    rates: await publicRates(services),
    /** Benzer villalar (aynı/kardeş bölge, ortak tip); en çok 3 kart. */
    similar: await similarVillas(services, locale, { id: v.id, regionId: v.regionId }),
    /** Onaylı misafir yorumları: ortalama/sayı tümünden; liste öne çıkan önce, sonra en yeni (en çok 50). */
    reviews: await villaReviewsFor(services, v.id),
    /** Ek ücretler TL kuruş (temizlik, depozito, havuz ısıtma); tanımsız olan null. */
    fees: await villaFees(services, v.id),
    location:
      v.latitude && v.longitude ? { lat: Number(v.latitude), lng: Number(v.longitude) } : null,
    tourismDocumentNumber: v.tourismDocumentNumber,
    region: region.map((r) => ({ name: r.name, path: sitePath(t.locale, "region", r.slug) })),
    types: types.map((x) => ({ name: x.name, path: sitePath(locale, "villa_type", x.slug) })),
    features: names(features),
    /** Özellikler ikonlarıyla (ikon boşsa addan öneri; @villa/contracts FEATURE_ICONS anahtarı). */
    featureItems: features.map((f) => ({ name: f.name, icon: featureIconFor(f.icon, f.name) })),
    /** Ev kuralları ve fiyata dahil olanlar ikonlarıyla (boşsa addan öneri; yoksa bilgi / tik). */
    ruleItems: rules.map((r) => ({
      name: r.name,
      icon: featureIconFor(r.icon, r.name, CATALOG_ICON_FALLBACK["house-rules"]),
    })),
    inclusionItems: inclusions.map((r) => ({
      name: r.name,
      icon: featureIconFor(r.icon, r.name, CATALOG_ICON_FALLBACK["price-inclusions"]),
    })),
    /** Özellik ikonlarının görünümü (site ayarı; boşsa varsayılan). */
    featureIconStyle: await featureIconStyle(services),
    rules: names(rules),
    inclusions: names(inclusions),
    pools,
    /** Mesafeler ikonlarıyla (ikon boşsa addan öneri; eşleşme yoksa konum işareti). */
    distances: distances.map((d) => ({
      ...d,
      icon: featureIconFor(d.icon, d.title, CATALOG_ICON_FALLBACK["distance-places"]),
    })),
    videos: videos.map((x) => x.youtubeId),
    images: images
      // Alt metni girilmemiş fotoğrafta "Villa adı (n)": aynı alt metnin tekrarı önlenir.
      .map((i, n) => toImage(storage, i.variants, i.alt ?? `${t.title} (${n + 1})`))
      .filter((x): x is PublicImage => x !== null),
    alternates: publicAlternates,
    updatedAt: v.updatedAt,
  };
}

/** Yönlendirme hedefinin güncel ve yayındaki slug'ı. */
/** Slug'ı herhangi bir dilde taşıyan TEK kayıt; hiç yoksa veya birden çok kayda uyuyorsa null (tahmin yok). */
async function entityBySlugAnyLocale(
  db: Services["db"],
  kind: "villa" | "region" | "villa_type" | "page" | "blog_post" | "blog_category",
  slug: string,
): Promise<string | null> {
  const only = async (q: Promise<{ id: string }[]>) => {
    const rows = await q;
    return rows.length === 1 ? (rows[0]?.id ?? null) : null;
  };
  switch (kind) {
    case "villa": {
      const t = villaTranslations;
      return only(db.selectDistinct({ id: t.villaId }).from(t).where(eq(t.slug, slug)).limit(2));
    }
    case "region": {
      const t = regionTranslations;
      return only(db.selectDistinct({ id: t.regionId }).from(t).where(eq(t.slug, slug)).limit(2));
    }
    case "villa_type": {
      const t = villaTypeTranslations;
      return only(db.selectDistinct({ id: t.typeId }).from(t).where(eq(t.slug, slug)).limit(2));
    }
    case "page": {
      const t = pageTranslations;
      return only(db.selectDistinct({ id: t.pageId }).from(t).where(eq(t.slug, slug)).limit(2));
    }
    case "blog_post": {
      const t = blogPostTranslations;
      return only(db.selectDistinct({ id: t.postId }).from(t).where(eq(t.slug, slug)).limit(2));
    }
    case "blog_category": {
      const t = blogCategoryTranslations;
      return only(db.selectDistinct({ id: t.categoryId }).from(t).where(eq(t.slug, slug)).limit(2));
    }
  }
}

async function currentPublicSlug(
  services: Services,
  kind: string,
  id: string,
  locale: string,
): Promise<string | null> {
  const { db } = services;
  const one = async (q: Promise<{ slug: string }[]>) => (await q)[0]?.slug ?? null;
  switch (kind) {
    case "villa":
      return one(
        db
          .select({ slug: villaTranslations.slug })
          .from(villaTranslations)
          .innerJoin(villas, eq(villas.id, villaTranslations.villaId))
          .where(
            and(
              eq(villaTranslations.villaId, id),
              eq(villaTranslations.locale, locale),
              villaVisible,
            ),
          ),
      );
    case "region":
      return one(
        db
          .select({ slug: regionTranslations.slug })
          .from(regionTranslations)
          .where(
            and(
              eq(regionTranslations.regionId, id),
              eq(regionTranslations.locale, locale),
              regionEffectivelyActive(sql`${regionTranslations.regionId}`),
            ),
          ),
      );
    case "villa_type":
      return one(
        db
          .select({ slug: villaTypeTranslations.slug })
          .from(villaTypeTranslations)
          .where(
            and(eq(villaTypeTranslations.typeId, id), eq(villaTypeTranslations.locale, locale)),
          ),
      );
    case "page":
      return one(
        db
          .select({ slug: pageTranslations.slug })
          .from(pageTranslations)
          .innerJoin(pages, eq(pages.id, pageTranslations.pageId))
          .where(
            and(
              eq(pageTranslations.pageId, id),
              eq(pageTranslations.locale, locale),
              eq(pages.isActive, true),
            ),
          ),
      );
    case "blog_post":
      return one(
        db
          .select({ slug: blogPostTranslations.slug })
          .from(blogPostTranslations)
          .innerJoin(blogPosts, eq(blogPosts.id, blogPostTranslations.postId))
          .where(
            and(
              eq(blogPostTranslations.postId, id),
              eq(blogPostTranslations.locale, locale),
              postPublished(services.now()),
            ),
          ),
      );
    case "blog_category":
      return one(
        db
          .select({ slug: blogCategoryTranslations.slug })
          .from(blogCategoryTranslations)
          .innerJoin(blogCategories, eq(blogCategories.id, blogCategoryTranslations.categoryId))
          .where(
            and(
              eq(blogCategoryTranslations.categoryId, id),
              eq(blogCategoryTranslations.locale, locale),
              eq(blogCategories.isActive, true),
            ),
          ),
      );
    default:
      return null;
  }
}

interface SitemapEntry {
  path: string;
  lastmod: string | null;
  alternates: { locale: string; path: string }[];
}

async function sitemapEntries(
  services: Services,
): Promise<{ defaultLocale: string; entries: SitemapEntry[] }> {
  const { db } = services;
  const { defaultLocale, locales: live } = await siteLocales(db);
  const entries: SitemapEntry[] = [];
  const group = <R extends { id: string; locale: string; slug: string; updatedAt: Date | null }>(
    rows: R[],
    kind: RouteKind,
  ) => {
    const byId = new Map<string, R[]>();
    for (const r of rows.filter((x) => live.includes(x.locale)))
      byId.set(r.id, [...(byId.get(r.id) ?? []), r]);
    for (const list of byId.values()) {
      const alternates = list.map((r) => ({
        locale: r.locale,
        path: sitePath(r.locale, kind, r.slug),
      }));
      for (const r of list)
        entries.push({
          path: sitePath(r.locale, kind, r.slug),
          lastmod: r.updatedAt ? new Date(r.updatedAt).toISOString() : null,
          alternates,
        });
    }
  };
  for (const l of live) {
    const alts = live.map((x) => ({ locale: x, path: sitePath(x, "home") }));
    entries.push({ path: sitePath(l, "home"), lastmod: null, alternates: alts });
    entries.push({
      path: sitePath(l, "blog"),
      lastmod: null,
      alternates: live.map((x) => ({ locale: x, path: sitePath(x, "blog") })),
    });
    // Faz 8.5: iletişim ve teklif al sayfaları (form sayfaları dizinlenir); tüm villalar listesi
    for (const kind of ["contact", "offer_request", "all_villas", "short_stays"] as const)
      entries.push({
        path: sitePath(l, kind),
        lastmod: null,
        alternates: live.map((x) => ({ locale: x, path: sitePath(x, kind) })),
      });
  }
  group(
    await db
      .select({
        id: villas.id,
        locale: villaTranslations.locale,
        slug: villaTranslations.slug,
        updatedAt: villas.updatedAt,
      })
      .from(villas)
      .innerJoin(villaTranslations, eq(villaTranslations.villaId, villas.id))
      .where(and(villaVisible, eq(villas.noindex, false))),
    "villa",
  );
  group(
    await db
      .select({
        id: pages.id,
        locale: pageTranslations.locale,
        slug: pageTranslations.slug,
        updatedAt: pages.updatedAt,
      })
      .from(pages)
      .innerJoin(pageTranslations, eq(pageTranslations.pageId, pages.id))
      .where(and(eq(pages.isActive, true), eq(pages.noindex, false))),
    "page",
  );
  group(
    await db
      .select({
        id: blogPosts.id,
        locale: blogPostTranslations.locale,
        slug: blogPostTranslations.slug,
        updatedAt: blogPosts.updatedAt,
      })
      .from(blogPosts)
      .innerJoin(blogPostTranslations, eq(blogPostTranslations.postId, blogPosts.id))
      .where(and(postPublished(services.now()), eq(blogPosts.noindex, false))),
    "blog_post",
  );
  group(
    await db
      .select({
        id: blogCategories.id,
        locale: blogCategoryTranslations.locale,
        slug: blogCategoryTranslations.slug,
        updatedAt: blogCategories.updatedAt,
      })
      .from(blogCategories)
      .innerJoin(
        blogCategoryTranslations,
        eq(blogCategoryTranslations.categoryId, blogCategories.id),
      )
      .where(eq(blogCategories.isActive, true)),
    "blog_category",
  );
  group(
    await db
      .select({
        id: regions.id,
        locale: regionTranslations.locale,
        slug: regionTranslations.slug,
        updatedAt: regions.updatedAt,
      })
      .from(regions)
      .innerJoin(regionTranslations, eq(regionTranslations.regionId, regions.id))
      .where(regionEffectivelyActive(sql`${regions.id}`)),
    "region",
  );
  group(
    await db
      .select({
        id: villaTypes.id,
        locale: villaTypeTranslations.locale,
        slug: villaTypeTranslations.slug,
        updatedAt: villaTypes.updatedAt,
      })
      .from(villaTypes)
      .innerJoin(villaTypeTranslations, eq(villaTypeTranslations.typeId, villaTypes.id)),
    "villa_type",
  );
  return { defaultLocale, entries };
}

/** Villa sayfasındaki özellik ikonlarının rengi ve boyutu (site ayarı; boşsa varsayılan). */
async function featureIconStyle(services: AdminServices) {
  const [s] = await services.db
    .select({ color: siteSettings.featureIconColor, size: siteSettings.featureIconSize })
    .from(siteSettings);
  return {
    color: s?.color ?? DEFAULT_FEATURE_ICON_STYLE.color,
    size: s?.size ?? DEFAULT_FEATURE_ICON_STYLE.size,
  };
}
