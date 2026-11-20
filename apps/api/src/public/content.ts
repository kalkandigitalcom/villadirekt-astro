import { sitePath, type RouteKind } from "@villa/domain";
import {
  blogCategories,
  blogCategoryTranslations,
  blogPostTranslations,
  blogPosts,
  featureTranslations,
  houseRuleTranslations,
  locales,
  mediaAssets,
  menuItemTranslations,
  menuItems,
  pageTranslations,
  pages,
  priceInclusionTranslations,
  regionTranslations,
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
} from "@villa/db/schema";
import { and, asc, desc, eq, gt, inArray, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import type { Hono, Context } from "hono";
import { z } from "zod";
import { consume, type Limit } from "../auth/rate-limit.ts";
import { cachedJson } from "../http/cache.ts";
import type { AdminServices, AppEnv } from "../http/context.ts";
import { single } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { parseQuery } from "../http/validate.ts";
import { sha256Hex } from "../security/crypto.ts";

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
const LOCALE = z.string().regex(/^[a-z]{2}$/);
const SLUG = z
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

function param<T>(schema: z.ZodType<T>, value: string | undefined): T {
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

function toImage(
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

async function siteLocales(db: Services["db"]) {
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

async function assertLocale(db: Services["db"], locale: string) {
  const { locales: list } = await siteLocales(db);
  if (!list.includes(locale)) throw notFound();
}

/** Bölgenin etkin aktifliği (kendisi ve tüm üstleri aktif). */
const regionEffectivelyActive = (regionIdCol: SQL | typeof villas.regionId) =>
  sql`NOT EXISTS (SELECT 1 FROM regions r JOIN regions a ON a.id = ANY (r.path) WHERE r.id = ${regionIdCol} AND NOT a.is_active)`;

/** Sitede görünen villa: aktif, silinmemiş, (varsa) bölgesi etkin aktif. */
const villaVisible = and(
  eq(villas.isActive, true),
  isNull(villas.deletedAt),
  or(isNull(villas.regionId), regionEffectivelyActive(villas.regionId)),
);

/* ───────────── Villa kartı (liste/öneri) ───────────── */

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
  image: PublicImage | null;
}

async function villaCards(
  services: Services,
  locale: string,
  where: SQL | undefined,
  opts: { limit: number; offset?: number; order?: SQL[] },
) {
  const rows = await services.db
    .select({
      id: villas.id,
      title: villaTranslations.title,
      slug: villaTranslations.slug,
      badge: villaTranslations.badge,
      maxGuests: villas.maxGuests,
      bedrooms: villas.bedrooms,
      bathrooms: villas.bathrooms,
      regionName: sql<
        string | null
      >`(SELECT t.name FROM region_translations t WHERE t.region_id = ${villas.regionId} AND t.locale = ${locale})`,
      cover: sql<unknown>`(SELECT i.variants FROM villa_images i WHERE i.villa_id = ${villas.id} AND i.is_cover AND i.status = 'ready')`,
      coverAlt: sql<
        string | null
      >`(SELECT t.alt FROM villa_images i JOIN villa_image_translations t ON t.image_id = i.id AND t.locale = ${locale} WHERE i.villa_id = ${villas.id} AND i.is_cover)`,
    })
    .from(villas)
    .innerJoin(
      villaTranslations,
      and(eq(villaTranslations.villaId, villas.id), eq(villaTranslations.locale, locale)),
    )
    .where(and(villaVisible, where))
    .orderBy(...(opts.order ?? [asc(villas.sortOrder), asc(villas.id)]))
    .limit(opts.limit)
    .offset(opts.offset ?? 0);
  return rows.map((r): VillaCard => ({
    id: r.id,
    title: r.title,
    slug: r.slug,
    path: sitePath(locale, "villa", r.slug),
    badge: r.badge,
    regionName: r.regionName,
    maxGuests: r.maxGuests,
    bedrooms: r.bedrooms,
    bathrooms: r.bathrooms,
    image: toImage(services.storage, r.cover, r.coverAlt ?? r.title),
  }));
}

/* ───────────── Menü ───────────── */

async function resolveMenu(services: Services, locale: string) {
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
      case "custom":
        return r.href ? { href: r.href, external: r.href.startsWith("https://") } : null;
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
      name: root.name,
      href: root.target?.href ?? null,
      external: root.target?.external ?? false,
      children: resolved
        .filter((ch) => ch.parentId === root.id && ch.target)
        .map((ch) => ({
          name: ch.name,
          href: ch.target?.href ?? "",
          external: ch.target?.external ?? false,
        })),
    }))
    .filter((r) => r.href !== null || r.children.length > 0);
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
            businessHours: t?.businessHours ?? null,
            footerCopyright: t?.footerCopyright ?? null,
            seo: {
              title: t?.defaultMetaTitle ?? null,
              description: t?.defaultMetaDescription ?? null,
              image: img(s.defaultOgImageAssetId),
            },
            logo: img(s.siteLogoAssetId),
            footerLogo: img(s.footerLogoAssetId),
            hero: {
              enabled: s.heroEnabled,
              title: t?.heroTitle ?? null,
              subtitle: t?.heroSubtitle ?? null,
              badge: t?.heroBadgeText ?? null,
              primaryCta:
                t?.heroPrimaryCtaText && s.heroPrimaryCtaHref
                  ? { text: t.heroPrimaryCtaText, href: s.heroPrimaryCtaHref }
                  : null,
              secondaryCta:
                t?.heroSecondaryCtaText && s.heroSecondaryCtaHref
                  ? { text: t.heroSecondaryCtaText, href: s.heroSecondaryCtaHref }
                  : null,
              background: img(s.heroBackgroundAssetId),
              overlayOpacity: s.heroOverlayOpacity === null ? null : Number(s.heroOverlayOpacity),
            },
            pageHeroBackground: img(s.pageHeroBackgroundAssetId),
            menu: await resolveMenu(services, locale),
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
          return {
            villaTypes: types.map((t) => ({
              name: t.name,
              path: sitePath(locale, "villa_type", t.slug),
              image: t.coverAssetId ? (covers.get(t.coverAssetId) ?? null) : null,
            })),
            villas: await villaCards(services, locale, undefined, { limit: 12 }),
            posts: (await blogList(services, locale, { page: 1, perPage: 3 })).items,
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
        const related = category
          ? (
              await blogList(services, locale, { page: 1, perPage: 4, categoryId: category.id })
            ).items
              .filter((p) => p.slug !== slug)
              .slice(0, 3)
          : [];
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

  /** Admin'in hazırladığı paylaşımlı villa listesi. Yalnız yayındaki villalar görünür. */
  app.get("/shared-lists/:locale/:token", async (c) => {
    const services = c.get("services");
    await consume(services.redis, tokenLookupPerIp(ipOf(c)));
    const locale = param(LOCALE, c.req.param("locale"));
    const token = param(TOKEN, c.req.param("token"));
    await assertLocale(services.db, locale);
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
    const cards = await villaCards(services, locale, inArray(villas.id, list.villaIds), {
      limit: 200,
    });
    // Admin'in seçtiği sıra korunur.
    const order = new Map(list.villaIds.map((id, i) => [id, i]));
    cards.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    c.header("Cache-Control", "private, no-store");
    return c.json({ title: list.title, note: list.note, expiresAt: list.expiresAt, villas: cards });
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
        if (!r) return null;
        const current = await currentPublicSlug(services, kind, r.entityId, locale);
        return current ? { path: sitePath(locale, kind, current), statusCode: r.statusCode } : null;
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
      .select({ name: featureTranslations.name })
      .from(villaFeatureLinks)
      .innerJoin(
        featureTranslations,
        and(
          eq(featureTranslations.featureId, villaFeatureLinks.featureId),
          eq(featureTranslations.locale, locale),
        ),
      )
      .where(eq(villaFeatureLinks.villaId, id)),
    db
      .select({ name: houseRuleTranslations.title })
      .from(villaRuleLinks)
      .innerJoin(
        houseRuleTranslations,
        and(
          eq(houseRuleTranslations.ruleId, villaRuleLinks.ruleId),
          eq(houseRuleTranslations.locale, locale),
        ),
      )
      .where(eq(villaRuleLinks.villaId, id)),
    db
      .select({ name: priceInclusionTranslations.title })
      .from(villaInclusionLinks)
      .innerJoin(
        priceInclusionTranslations,
        and(
          eq(priceInclusionTranslations.inclusionId, villaInclusionLinks.inclusionId),
          eq(priceInclusionTranslations.locale, locale),
        ),
      )
      .where(eq(villaInclusionLinks.villaId, id)),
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
      .select({ title: villaDistances.title, distance: villaDistances.distance })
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
    description: t.description,
    badge: t.badge,
    seoTitle: t.seoTitle,
    seoDescription: t.seoDescription,
    // Gizli bağlantıyla açılan veya noindex işaretli sayfa arama motoruna kapalıdır.
    noindex: privateLink || v.noindex || !v.isActive,
    privateLink,
    maxGuests: v.maxGuests,
    bedrooms: v.bedrooms,
    bathrooms: v.bathrooms,
    bedroomLayout: v.bedroomLayout,
    bathroomLayout: v.bathroomLayout,
    minimumStayNights: v.minimumStayNights,
    pricingCurrency: v.pricingCurrency,
    location:
      v.latitude && v.longitude ? { lat: Number(v.latitude), lng: Number(v.longitude) } : null,
    tourismDocumentNumber: v.tourismDocumentNumber,
    region: region.map((r) => ({ name: r.name, path: sitePath(t.locale, "region", r.slug) })),
    types: types.map((x) => ({ name: x.name, path: sitePath(locale, "villa_type", x.slug) })),
    features: names(features),
    rules: names(rules),
    inclusions: names(inclusions),
    pools,
    distances,
    videos: videos.map((x) => x.youtubeId),
    images: images
      .map((i) => toImage(storage, i.variants, i.alt ?? t.title))
      .filter((x): x is PublicImage => x !== null),
    alternates: publicAlternates,
    updatedAt: v.updatedAt,
  };
}

/** Yönlendirme hedefinin güncel ve yayındaki slug'ı. */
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
