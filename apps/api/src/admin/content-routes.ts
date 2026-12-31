import {
  BlogCategoryOrderSchema,
  BlogCategoryPublishSchema,
  BlogCategorySaveSchema,
  BlogPostSaveSchema,
  ContentListQuerySchema,
  PageSaveSchema,
} from "@villa/contracts";
import { isReservedPageSlug } from "@villa/domain";
import {
  blogCategories,
  blogCategoryTranslations,
  blogPostTranslations,
  blogPosts,
  mediaAssets,
  menuItems,
  pageTranslations,
  pages,
  siteSettings,
  urlRedirects,
} from "@villa/db/schema";
import { and, asc, count, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { Context } from "hono";
import type { z } from "zod";
import { audit } from "../http/audit.ts";
import { bumpCache } from "../http/cache.ts";
import type { AdminServices, AppEnv } from "../http/context.ts";
import { outer, single, withActor, type Tx } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { parseBody, parseQuery, uuidParam } from "../http/validate.ts";
import { sanitizeRichText } from "../content/html.ts";
import { assertAttachable, assetViews, releaseAssets, replacedAssets } from "./assets.ts";
import {
  assertTranslationLocales,
  localeSettings,
  resolveSlug,
  syncRedirects,
  type SlugEntity,
} from "./content.ts";
import { cardPhoto } from "./cover-photo.ts";
import { flushStorageDeletions } from "./media-routes.ts";
import { access, AdminRouter } from "./router.ts";

/**
 * SAYFALAR, BLOG KATEGORİLERİ VE BLOG YAZILARI (ADR 0016).
 * - İzinler: görme `content.view`, oluşturma `content.create`, düzenleme `content.update`, silme `content.delete`.
 *   Yayına alma / yayından kaldırma (isActive değişimi) ayrıca `content.publish` ister (Editör yayınlamaz, KRR-16).
 * - Çeviri ve slug kuralları ortak (content.ts): slug değişince eski adres 301 yönlenir. Sayfa slug'ları site
 *   bölüm adlarıyla (villa, blog, …) çakışamaz.
 * - Gövde HTML'i kaydedilirken izinli etiketlere göre temizlenir.
 * - Güncelleme iyimser kilitli: `expectedUpdatedAt` uyuşmazsa 409 (iki kişinin değişikliği sessizce ezilmez).
 */
type Services = Pick<AdminServices, "db" | "storage">;

function requirePublishIfChanged(c: Context<AppEnv>, before: boolean, after: boolean) {
  if (before !== after && !c.get("auth").authz.permissions.has("content.publish"))
    throw new AppError("FORBIDDEN", "Yayına alma veya yayından kaldırma yetkiniz yok.", [
      { path: "isActive", message: "Yayın yetkisi gerekli" },
    ]);
}

function assertNotStale(current: Date, expected: string | undefined) {
  if (expected !== undefined && current.toISOString() !== new Date(expected).toISOString())
    throw new AppError(
      "CONFLICT",
      "Bu kayıt siz düzenlerken başka biri tarafından değiştirildi. Güncel hâli yükleyip tekrar deneyin.",
    );
}

/** Yazı/sayfa/kategori çevirilerini yazar; slug'ı çözer, eski slug'ı yönlendirmeye çevirir, kaldırılan dilleri siler. */
async function writeTranslations<T extends { locale: string; slug?: string | undefined }>(
  tx: Tx,
  opts: {
    entity: SlugEntity;
    entityId: string;
    input: T[];
    before: { locale: string; slug: string }[];
    source: (t: T) => string;
    upsert: (t: T, slug: string) => Promise<void>;
    remove: (locales: string[]) => Promise<void>;
    validateSlug?: (slug: string, path: string) => void;
  },
) {
  for (const [i, t] of opts.input.entries()) {
    const old = opts.before.find((b) => b.locale === t.locale);
    const path = `translations.${i}.slug`;
    const slug = await resolveSlug(tx, {
      entity: opts.entity,
      entityId: opts.entityId,
      locale: t.locale,
      requested: t.slug ?? old?.slug,
      source: opts.source(t),
      path,
    });
    opts.validateSlug?.(slug, path);
    await opts.upsert(t, slug);
    await syncRedirects(tx, {
      entity: opts.entity,
      entityId: opts.entityId,
      locale: t.locale,
      oldSlug: old?.slug ?? null,
      newSlug: slug,
    });
  }
  // Formda olmayan açık diller kaldırılır (çeviri silindi); o dilin eski adresleri de anlamsızlaşır.
  // Kapalı dillerin çevirileri korunur: form onları gönderemez (doğrulama reddeder), dil yeniden
  // açıldığında içerik kaybolmuş olmamalı.
  const { enabled } = await localeSettings(tx);
  const kept = opts.input.map((t) => t.locale);
  const removed = opts.before
    .map((b) => b.locale)
    .filter((l) => enabled.includes(l) && !kept.includes(l));
  if (removed.length > 0) {
    await opts.remove(removed);
    await tx
      .delete(urlRedirects)
      .where(
        and(
          eq(urlRedirects.entityKind, opts.entity),
          eq(urlRedirects.entityId, opts.entityId),
          inArray(urlRedirects.locale, removed),
        ),
      );
  }
}

async function dropRedirects(tx: Tx, entity: SlugEntity, entityId: string) {
  await tx
    .delete(urlRedirects)
    .where(and(eq(urlRedirects.entityKind, entity), eq(urlRedirects.entityId, entityId)));
}

/* ═══════════════════ Sayfalar ═══════════════════ */

function validatePageSlug(slug: string, path: string) {
  if (isReservedPageSlug(slug))
    throw new AppError("VALIDATION_FAILED", "Bu adres site bölümlerinden birine ayrılmış.", [
      { path, message: `"${slug}" kullanılamaz (site bölümü adı)` },
    ]);
}

/** Sayfanın sitede özel görevi: menüde mi, rezervasyon formunun metinlerinden biri mi, çerez sayfası mı. */
async function pageUses(db: Services["db"], ids: string[]) {
  const uses = new Map<string, ("menu" | "privacy" | "terms" | "cookies")[]>(
    ids.map((id) => [id, []]),
  );
  if (ids.length === 0) return uses;
  const [s] = await db
    .select({
      privacy: siteSettings.privacyPageId,
      terms: siteSettings.termsPageId,
      cookies: siteSettings.cookiePageId,
    })
    .from(siteSettings);
  const inMenu = await db
    .selectDistinct({ id: menuItems.sourceId })
    .from(menuItems)
    .where(
      and(
        eq(menuItems.sourceType, "page"),
        eq(menuItems.isActive, true),
        inArray(menuItems.sourceId, ids),
      ),
    );
  for (const m of inMenu) if (m.id) uses.get(m.id)?.push("menu");
  for (const k of ["privacy", "terms", "cookies"] as const) {
    const id = s?.[k];
    if (id) uses.get(id)?.push(k);
  }
  return uses;
}

async function pageDetail(services: Services, id: string) {
  const [page] = await services.db.select().from(pages).where(eq(pages.id, id));
  if (!page) throw new AppError("NOT_FOUND", "Sayfa bulunamadı.");
  const translations = await services.db
    .select()
    .from(pageTranslations)
    .where(eq(pageTranslations.pageId, id))
    .orderBy(asc(pageTranslations.locale));
  const assets = await assetViews(services, [page.coverAssetId]);
  const uses = await pageUses(services.db, [id]);
  return {
    id: page.id,
    isActive: page.isActive,
    noindex: page.noindex,
    uses: uses.get(id) ?? [],
    coverAssetId: page.coverAssetId,
    cover: page.coverAssetId ? (assets.get(page.coverAssetId) ?? null) : null,
    createdAt: page.createdAt,
    updatedAt: page.updatedAt,
    translations: translations.map(
      ({ pageId: _p, sections: _s, createdAt: _c, updatedAt: _u, ...t }) => t,
    ),
  };
}

function translationTitleSearch(table: "page" | "post" | "category", search: string): SQL {
  const term = `%${search.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
  if (table === "page")
    return sql`EXISTS (SELECT 1 FROM page_translations t WHERE t.page_id = ${pages.id} AND (t.title ILIKE ${term} OR t.slug ILIKE ${term}))`;
  if (table === "post")
    return sql`EXISTS (SELECT 1 FROM blog_post_translations t WHERE t.post_id = ${blogPosts.id} AND (t.title ILIKE ${term} OR t.slug ILIKE ${term}))`;
  return sql`EXISTS (SELECT 1 FROM blog_category_translations t WHERE t.category_id = ${blogCategories.id} AND t.name ILIKE ${term})`;
}

export function pagesRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/pages");

  r.on("GET", "/", access.permission("content.view"), async (c) => {
    const { db } = c.get("services");
    const q = parseQuery(c, ContentListQuerySchema);
    const { defaultLocale } = await localeSettings(db);
    const where = and(
      q.status === "active"
        ? eq(pages.isActive, true)
        : q.status === "draft"
          ? eq(pages.isActive, false)
          : undefined,
      q.search ? translationTitleSearch("page", q.search) : undefined,
    );
    const title = sql<string | null>`(SELECT coalesce(
        (SELECT t.title FROM page_translations t WHERE t.page_id = ${pages.id} AND t.locale = ${defaultLocale}),
        (SELECT t.title FROM page_translations t WHERE t.page_id = ${pages.id} ORDER BY t.locale LIMIT 1)))`;
    const rows = await db
      .select({
        id: pages.id,
        isActive: pages.isActive,
        noindex: pages.noindex,
        updatedAt: pages.updatedAt,
        title,
        /** Panel Türkçedir: site başka dildeyse sayfa Türkçe adıyla tanınır. */
        titleTr: sql<
          string | null
        >`(SELECT t.title FROM page_translations t WHERE t.page_id = ${pages.id} AND t.locale = 'tr')`,
        slug: sql<
          string | null
        >`(SELECT t.slug FROM page_translations t WHERE t.page_id = ${pages.id} AND t.locale = ${defaultLocale})`,
        locales: sql<
          string[]
        >`(SELECT coalesce(array_agg(t.locale ORDER BY t.locale), '{}') FROM page_translations t WHERE t.page_id = ${pages.id})`,
      })
      .from(pages)
      .where(where)
      .orderBy(q.sort === "title_asc" ? asc(title) : desc(pages.updatedAt), asc(pages.id))
      .limit(q.limit)
      .offset(q.offset);
    const [total] = await db.select({ n: count() }).from(pages).where(where);
    const uses = await pageUses(
      db,
      rows.map((x) => x.id),
    );
    return c.json({
      items: rows.map((x) => ({ ...x, uses: uses.get(x.id) ?? [] })),
      total: total?.n ?? 0,
    });
  });

  r.on("GET", "/:id", access.permission("content.view"), async (c) =>
    c.json(await pageDetail(c.get("services"), uuidParam(c, "id"))),
  );

  r.on("POST", "/", access.permission("content.create"), async (c) => {
    const services = c.get("services");
    const { db, redis } = services;
    const auth = c.get("auth");
    const input = await parseBody(c, PageSaveSchema);
    assertTranslationLocales(input.translations, await localeSettings(db), {
      requireDefault: true,
    });
    requirePublishIfChanged(c, false, input.isActive);
    const id = await withActor(db, auth.userId, async (tx) => {
      await assertAttachable(tx, input.coverAssetId, ["page_cover"], "coverAssetId");
      const created = single(
        await tx
          .insert(pages)
          .values({
            isActive: input.isActive,
            noindex: input.noindex,
            coverAssetId: input.coverAssetId,
          })
          .returning({ id: pages.id }),
      );
      await writePageTranslations(tx, created.id, input.translations, []);
      await audit(tx, c, {
        action: "page.create",
        actorId: auth.userId,
        entityType: "pages",
        entityId: created.id,
        entityTitle: input.translations[0]?.title,
        after: { isActive: input.isActive, locales: input.translations.map((t) => t.locale) },
      });
      return created.id;
    });
    await bumpCache(redis, "content");
    return c.json(await pageDetail(services, id), 201);
  });

  r.on("PUT", "/:id", access.permission("content.update"), async (c) => {
    const services = c.get("services");
    const { db, redis } = services;
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const input = await parseBody(c, PageSaveSchema);
    assertTranslationLocales(input.translations, await localeSettings(db), {
      requireDefault: true,
    });
    await withActor(db, auth.userId, async (tx) => {
      const [before] = await tx.select().from(pages).where(eq(pages.id, id)).for("update");
      if (!before) throw new AppError("NOT_FOUND", "Sayfa bulunamadı.");
      assertNotStale(before.updatedAt, input.expectedUpdatedAt);
      requirePublishIfChanged(c, before.isActive, input.isActive);
      await assertAttachable(tx, input.coverAssetId, ["page_cover"], "coverAssetId");
      const oldTranslations = await tx
        .select({ locale: pageTranslations.locale, slug: pageTranslations.slug })
        .from(pageTranslations)
        .where(eq(pageTranslations.pageId, id));
      await tx
        .update(pages)
        .set({
          isActive: input.isActive,
          noindex: input.noindex,
          coverAssetId: input.coverAssetId,
          // Yalnız çeviri değişse de sayfa "değişti" sayılır (iyimser kilit ve sitemap lastmod).
          updatedAt: sql`now()`,
        })
        .where(eq(pages.id, id));
      await writePageTranslations(tx, id, input.translations, oldTranslations);
      await releaseAssets(
        tx,
        replacedAssets(
          { coverAssetId: before.coverAssetId },
          { coverAssetId: input.coverAssetId },
          ["coverAssetId"],
        ),
      );
      await audit(tx, c, {
        action:
          before.isActive !== input.isActive
            ? input.isActive
              ? "page.publish"
              : "page.unpublish"
            : "page.update",
        actorId: auth.userId,
        entityType: "pages",
        entityId: id,
        entityTitle: input.translations[0]?.title,
        before: { isActive: before.isActive, noindex: before.noindex, slugs: oldTranslations },
        after: {
          isActive: input.isActive,
          noindex: input.noindex,
          locales: input.translations.map((t) => t.locale),
        },
      });
    });
    await flushStorageDeletions(services);
    await bumpCache(redis, "content");
    return c.json(await pageDetail(services, id));
  });

  r.on("DELETE", "/:id", access.permission("content.delete"), async (c) => {
    const services = c.get("services");
    const { db, redis } = services;
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    await withActor(db, auth.userId, async (tx) => {
      const [before] = await tx.select().from(pages).where(eq(pages.id, id)).for("update");
      if (!before) throw new AppError("NOT_FOUND", "Sayfa bulunamadı.");
      if (before.isActive && !c.get("auth").authz.permissions.has("content.publish"))
        throw new AppError("FORBIDDEN", "Yayındaki sayfayı silmek için yayın yetkisi gerekir.");
      const titles = await tx
        .select()
        .from(pageTranslations)
        .where(eq(pageTranslations.pageId, id));
      await dropRedirects(tx, "page", id);
      await tx.delete(pages).where(eq(pages.id, id)); // menü öğeleri trigger ile kalkar
      await releaseAssets(tx, [before.coverAssetId]);
      await audit(tx, c, {
        action: "page.delete",
        actorId: auth.userId,
        entityType: "pages",
        entityId: id,
        entityTitle: titles[0]?.title,
        before: {
          isActive: before.isActive,
          slugs: titles.map((t) => ({ locale: t.locale, slug: t.slug })),
        },
      });
    });
    await flushStorageDeletions(services);
    await bumpCache(redis, "content");
    return c.body(null, 204);
  });

  return r;
}

async function writePageTranslations(
  tx: Tx,
  pageId: string,
  input: z.infer<typeof PageSaveSchema>["translations"],
  before: { locale: string; slug: string }[],
) {
  await writeTranslations(tx, {
    entity: "page",
    entityId: pageId,
    input,
    before,
    source: (t) => t.title,
    validateSlug: validatePageSlug,
    upsert: async (t, slug) => {
      const values = {
        title: t.title,
        slug,
        excerpt: t.excerpt ?? null,
        body: sanitizeRichText(t.body),
        seoTitle: t.seoTitle ?? null,
        seoDescription: t.seoDescription ?? null,
      };
      await tx
        .insert(pageTranslations)
        .values({ pageId, locale: t.locale, ...values })
        .onConflictDoUpdate({
          target: [pageTranslations.pageId, pageTranslations.locale],
          set: values,
        });
    },
    remove: async (locales) => {
      await tx
        .delete(pageTranslations)
        .where(and(eq(pageTranslations.pageId, pageId), inArray(pageTranslations.locale, locales)));
    },
  });
}

/* ═══════════════════ Blog kategorileri ═══════════════════ */

async function categoryDetail(db: AdminServices["db"], id: string) {
  const [cat] = await db.select().from(blogCategories).where(eq(blogCategories.id, id));
  if (!cat) throw new AppError("NOT_FOUND", "Kategori bulunamadı.");
  const translations = await db
    .select()
    .from(blogCategoryTranslations)
    .where(eq(blogCategoryTranslations.categoryId, id))
    .orderBy(asc(blogCategoryTranslations.locale));
  const [posts] = await db
    .select({ n: count() })
    .from(blogPosts)
    .where(eq(blogPosts.categoryId, id));
  return {
    ...cat,
    postCount: posts?.n ?? 0,
    translations: translations.map(({ categoryId: _c, createdAt: _a, updatedAt: _u, ...t }) => t),
  };
}

export function blogCategoriesRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/blog/categories");

  r.on("GET", "/", access.permission("content.view"), async (c) => {
    const { db } = c.get("services");
    const { defaultLocale } = await localeSettings(db);
    const rows = await db
      .select({
        id: blogCategories.id,
        isActive: blogCategories.isActive,
        sortOrder: blogCategories.sortOrder,
        name: sql<string | null>`(SELECT coalesce(
          (SELECT t.name FROM blog_category_translations t WHERE t.category_id = ${blogCategories.id} AND t.locale = ${defaultLocale}),
          (SELECT t.name FROM blog_category_translations t WHERE t.category_id = ${blogCategories.id} ORDER BY t.locale LIMIT 1)))`,
        /** Panel Türkçedir: kategori varsa Türkçe adıyla gösterilir. */
        nameTr: sql<
          string | null
        >`(SELECT t.name FROM blog_category_translations t WHERE t.category_id = ${blogCategories.id} AND t.locale = 'tr')`,
        slug: sql<
          string | null
        >`(SELECT t.slug FROM blog_category_translations t WHERE t.category_id = ${blogCategories.id} AND t.locale = ${defaultLocale})`,
        postCount: sql<number>`(SELECT count(*)::int FROM blog_posts p WHERE p.category_id = ${outer(blogCategories.id)})`,
        locales: sql<
          string[]
        >`(SELECT coalesce(array_agg(t.locale ORDER BY t.locale), '{}') FROM blog_category_translations t WHERE t.category_id = ${outer(blogCategories.id)})`,
      })
      .from(blogCategories)
      .orderBy(asc(blogCategories.sortOrder), asc(blogCategories.createdAt));
    return c.json({ items: rows });
  });

  r.on("GET", "/:id", access.permission("content.view"), async (c) =>
    c.json(await categoryDetail(c.get("services").db, uuidParam(c, "id"))),
  );

  const save = async (c: Context<AppEnv>, id: string | null) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const input = await parseBody(c, BlogCategorySaveSchema);
    assertTranslationLocales(input.translations, await localeSettings(db), {
      requireDefault: true,
    });
    const savedId = await withActor(db, auth.userId, async (tx) => {
      let before: typeof blogCategories.$inferSelect | undefined;
      let catId = id;
      if (catId) {
        [before] = await tx
          .select()
          .from(blogCategories)
          .where(eq(blogCategories.id, catId))
          .for("update");
        if (!before) throw new AppError("NOT_FOUND", "Kategori bulunamadı.");
        requirePublishIfChanged(c, before.isActive, input.isActive);
        await tx
          .update(blogCategories)
          .set({ isActive: input.isActive, sortOrder: input.sortOrder })
          .where(eq(blogCategories.id, catId));
      } else {
        requirePublishIfChanged(c, false, input.isActive);
        catId = single(
          await tx
            .insert(blogCategories)
            .values({ isActive: input.isActive, sortOrder: input.sortOrder })
            .returning({ id: blogCategories.id }),
        ).id;
      }
      const cid = catId;
      const old = await tx
        .select({ locale: blogCategoryTranslations.locale, slug: blogCategoryTranslations.slug })
        .from(blogCategoryTranslations)
        .where(eq(blogCategoryTranslations.categoryId, cid));
      await writeTranslations(tx, {
        entity: "blog_category",
        entityId: cid,
        input: input.translations,
        before: old,
        source: (t) => t.name,
        upsert: async (t, slug) => {
          const values = {
            name: t.name,
            slug,
            description: t.description ?? null,
            seoTitle: t.seoTitle ?? null,
            seoDescription: t.seoDescription ?? null,
          };
          await tx
            .insert(blogCategoryTranslations)
            .values({ categoryId: cid, locale: t.locale, ...values })
            .onConflictDoUpdate({
              target: [blogCategoryTranslations.categoryId, blogCategoryTranslations.locale],
              set: values,
            });
        },
        remove: async (locales) => {
          await tx
            .delete(blogCategoryTranslations)
            .where(
              and(
                eq(blogCategoryTranslations.categoryId, cid),
                inArray(blogCategoryTranslations.locale, locales),
              ),
            );
        },
      });
      await audit(tx, c, {
        action: id ? "blog.category.update" : "blog.category.create",
        actorId: auth.userId,
        entityType: "blog_categories",
        entityId: cid,
        entityTitle: input.translations[0]?.name,
        ...(before ? { before: { isActive: before.isActive, slugs: old } } : {}),
        after: { isActive: input.isActive, sortOrder: input.sortOrder },
      });
      return cid;
    });
    await bumpCache(redis, "content");
    return c.json(await categoryDetail(db, savedId), id ? 200 : 201);
  };

  r.on("POST", "/", access.permission("content.create"), (c) => save(c, null));

  /** Sitedeki sıra: bütün kategoriler birlikte gönderilir. */
  r.on("PUT", "/order", access.permission("content.update"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const { ids } = await parseBody(c, BlogCategoryOrderSchema);
    await withActor(db, auth.userId, async (tx) => {
      const all = await tx.select({ id: blogCategories.id }).from(blogCategories).for("update");
      const known = new Set(all.map((x) => x.id));
      if (
        new Set(ids).size !== ids.length ||
        ids.length !== known.size ||
        ids.some((x) => !known.has(x))
      )
        throw new AppError(
          "CONFLICT",
          "Kategori listesi siz düzenlerken değişti. Sayfayı yenileyip tekrar sıralayın.",
        );
      for (const [i, catId] of ids.entries())
        await tx.update(blogCategories).set({ sortOrder: i }).where(eq(blogCategories.id, catId));
      await audit(tx, c, {
        action: "blog.category.reorder",
        actorId: auth.userId,
        entityType: "blog_categories",
        after: { ids },
      });
    });
    await bumpCache(redis, "content");
    return c.json({ ok: true });
  });

  /** Listeden tek dokunuşla yayına alma / yayından kaldırma. */
  r.on("POST", "/:id/publish", access.permission("content.publish"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const { isActive } = await parseBody(c, BlogCategoryPublishSchema);
    await withActor(db, auth.userId, async (tx) => {
      const [before] = await tx
        .select()
        .from(blogCategories)
        .where(eq(blogCategories.id, id))
        .for("update");
      if (!before) throw new AppError("NOT_FOUND", "Kategori bulunamadı.");
      if (before.isActive === isActive) return;
      await tx.update(blogCategories).set({ isActive }).where(eq(blogCategories.id, id));
      await audit(tx, c, {
        action: isActive ? "blog.category.publish" : "blog.category.unpublish",
        actorId: auth.userId,
        entityType: "blog_categories",
        entityId: id,
        before: { isActive: before.isActive },
        after: { isActive },
      });
    });
    await bumpCache(redis, "content");
    return c.json({ ok: true });
  });

  r.on("PUT", "/:id", access.permission("content.update"), (c) => save(c, uuidParam(c, "id")));

  r.on("DELETE", "/:id", access.permission("content.delete"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    await withActor(db, auth.userId, async (tx) => {
      const before = await categoryDetail(db, id);
      await dropRedirects(tx, "blog_category", id);
      await tx.delete(blogCategories).where(eq(blogCategories.id, id)); // yazılar kategorisiz kalır (FK set null)
      await audit(tx, c, {
        action: "blog.category.delete",
        actorId: auth.userId,
        entityType: "blog_categories",
        entityId: id,
        entityTitle: before.translations[0]?.name,
        before: { postCount: before.postCount },
      });
    });
    await bumpCache(redis, "content");
    return c.body(null, 204);
  });

  return r;
}

/* ═══════════════════ Blog yazıları ═══════════════════ */

async function postDetail(services: Services, id: string) {
  const [post] = await services.db.select().from(blogPosts).where(eq(blogPosts.id, id));
  if (!post) throw new AppError("NOT_FOUND", "Yazı bulunamadı.");
  const translations = await services.db
    .select()
    .from(blogPostTranslations)
    .where(eq(blogPostTranslations.postId, id))
    .orderBy(asc(blogPostTranslations.locale));
  const assets = await assetViews(services, [post.coverAssetId, post.ogImageAssetId]);
  return {
    ...post,
    cover: post.coverAssetId ? (assets.get(post.coverAssetId) ?? null) : null,
    ogImage: post.ogImageAssetId ? (assets.get(post.ogImageAssetId) ?? null) : null,
    translations: translations.map(({ postId: _p, createdAt: _c, updatedAt: _u, ...t }) => t),
  };
}

async function assertCategory(tx: Tx, categoryId: string | null) {
  if (!categoryId) return;
  const [cat] = await tx
    .select({ id: blogCategories.id })
    .from(blogCategories)
    .where(eq(blogCategories.id, categoryId));
  if (!cat)
    throw new AppError("VALIDATION_FAILED", "Kategori bulunamadı.", [
      { path: "categoryId", message: "Kategori bulunamadı" },
    ]);
}

export function blogPostsRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/blog/posts");

  r.on("GET", "/", access.permission("content.view"), async (c) => {
    const { db, storage } = c.get("services");
    const q = parseQuery(c, ContentListQuerySchema);
    const { defaultLocale } = await localeSettings(db);
    const where = and(
      q.status === "active"
        ? eq(blogPosts.isActive, true)
        : q.status === "draft"
          ? eq(blogPosts.isActive, false)
          : undefined,
      q.categoryId ? eq(blogPosts.categoryId, q.categoryId) : undefined,
      q.search ? translationTitleSearch("post", q.search) : undefined,
    );
    const title = sql<string | null>`(SELECT coalesce(
        (SELECT t.title FROM blog_post_translations t WHERE t.post_id = ${blogPosts.id} AND t.locale = ${defaultLocale}),
        (SELECT t.title FROM blog_post_translations t WHERE t.post_id = ${blogPosts.id} ORDER BY t.locale LIMIT 1)))`;
    const order =
      q.sort === "title_asc"
        ? asc(title)
        : q.sort === "published_desc"
          ? sql`${blogPosts.publishedAt} DESC NULLS LAST`
          : desc(blogPosts.updatedAt);
    const rows = await db
      .select({
        id: blogPosts.id,
        isActive: blogPosts.isActive,
        publishedAt: blogPosts.publishedAt,
        updatedAt: blogPosts.updatedAt,
        categoryId: blogPosts.categoryId,
        categoryName: sql<string | null>`(SELECT coalesce(
          (SELECT t.name FROM blog_category_translations t WHERE t.category_id = ${outer(blogPosts.categoryId)} AND t.locale = 'tr'),
          (SELECT t.name FROM blog_category_translations t WHERE t.category_id = ${outer(blogPosts.categoryId)} AND t.locale = ${defaultLocale})))`,
        author: blogPosts.author,
        cover: sql<{ width: number; key: string }[] | null>`${mediaAssets.variants}`,
        title,
        titleTr: sql<
          string | null
        >`(SELECT t.title FROM blog_post_translations t WHERE t.post_id = ${blogPosts.id} AND t.locale = 'tr')`,
        slug: sql<
          string | null
        >`(SELECT t.slug FROM blog_post_translations t WHERE t.post_id = ${blogPosts.id} AND t.locale = ${defaultLocale})`,
        locales: sql<
          string[]
        >`(SELECT coalesce(array_agg(t.locale ORDER BY t.locale), '{}') FROM blog_post_translations t WHERE t.post_id = ${blogPosts.id})`,
      })
      .from(blogPosts)
      .leftJoin(mediaAssets, eq(mediaAssets.id, blogPosts.coverAssetId))
      .where(where)
      .orderBy(order, asc(blogPosts.id))
      .limit(q.limit)
      .offset(q.offset);
    const [total] = await db.select({ n: count() }).from(blogPosts).where(where);
    return c.json({
      items: rows.map(({ cover, ...x }) => ({
        ...x,
        coverUrl: cardPhoto(storage, cover, true)?.url ?? null,
      })),
      total: total?.n ?? 0,
    });
  });

  r.on("GET", "/:id", access.permission("content.view"), async (c) =>
    c.json(await postDetail(c.get("services"), uuidParam(c, "id"))),
  );

  const save = async (c: Context<AppEnv>, id: string | null) => {
    const services = c.get("services");
    const { db, redis, now } = services;
    const auth = c.get("auth");
    const input = await parseBody(c, BlogPostSaveSchema);
    assertTranslationLocales(input.translations, await localeSettings(db), {
      requireDefault: true,
    });
    const savedId = await withActor(db, auth.userId, async (tx) => {
      let before: typeof blogPosts.$inferSelect | undefined;
      if (id) {
        [before] = await tx.select().from(blogPosts).where(eq(blogPosts.id, id)).for("update");
        if (!before) throw new AppError("NOT_FOUND", "Yazı bulunamadı.");
        assertNotStale(before.updatedAt, input.expectedUpdatedAt);
      }
      requirePublishIfChanged(c, before?.isActive ?? false, input.isActive);
      await assertCategory(tx, input.categoryId);
      await assertAttachable(tx, input.coverAssetId, ["blog_cover"], "coverAssetId");
      await assertAttachable(tx, input.ogImageAssetId, ["og_image"], "ogImageAssetId");
      // Yayına alınırken tarih yoksa şimdi; ileri tarih planlı yayındır (site o ana kadar göstermez).
      const publishedAt = input.publishedAt
        ? new Date(input.publishedAt)
        : input.isActive
          ? (before?.publishedAt ?? now())
          : (before?.publishedAt ?? null);
      const values = {
        categoryId: input.categoryId,
        author: input.author ?? null,
        isActive: input.isActive,
        noindex: input.noindex,
        publishedAt,
        coverAssetId: input.coverAssetId,
        ogImageAssetId: input.ogImageAssetId,
      };
      const postId = id
        ? (await tx
            .update(blogPosts)
            .set({ ...values, updatedAt: sql`now()` })
            .where(eq(blogPosts.id, id)),
          id)
        : single(await tx.insert(blogPosts).values(values).returning({ id: blogPosts.id })).id;
      const old = await tx
        .select({ locale: blogPostTranslations.locale, slug: blogPostTranslations.slug })
        .from(blogPostTranslations)
        .where(eq(blogPostTranslations.postId, postId));
      await writeTranslations(tx, {
        entity: "blog_post",
        entityId: postId,
        input: input.translations,
        before: old,
        source: (t) => t.title,
        upsert: async (t, slug) => {
          const tv = {
            title: t.title,
            slug,
            excerpt: t.excerpt ?? null,
            body: sanitizeRichText(t.body),
            seoTitle: t.seoTitle ?? null,
            seoDescription: t.seoDescription ?? null,
          };
          await tx
            .insert(blogPostTranslations)
            .values({ postId, locale: t.locale, ...tv })
            .onConflictDoUpdate({
              target: [blogPostTranslations.postId, blogPostTranslations.locale],
              set: tv,
            });
        },
        remove: async (locales) => {
          await tx
            .delete(blogPostTranslations)
            .where(
              and(
                eq(blogPostTranslations.postId, postId),
                inArray(blogPostTranslations.locale, locales),
              ),
            );
        },
      });
      if (before)
        await releaseAssets(
          tx,
          replacedAssets(
            { coverAssetId: before.coverAssetId, ogImageAssetId: before.ogImageAssetId },
            { coverAssetId: input.coverAssetId, ogImageAssetId: input.ogImageAssetId },
            ["coverAssetId", "ogImageAssetId"],
          ),
        );
      await audit(tx, c, {
        action: !before
          ? "blog.post.create"
          : before.isActive !== input.isActive
            ? input.isActive
              ? "blog.post.publish"
              : "blog.post.unpublish"
            : "blog.post.update",
        actorId: auth.userId,
        entityType: "blog_posts",
        entityId: postId,
        entityTitle: input.translations[0]?.title,
        ...(before
          ? { before: { isActive: before.isActive, publishedAt: before.publishedAt, slugs: old } }
          : {}),
        after: { isActive: input.isActive, publishedAt, categoryId: input.categoryId },
      });
      return postId;
    });
    await flushStorageDeletions(services);
    await bumpCache(redis, "content");
    return c.json(await postDetail(services, savedId), id ? 200 : 201);
  };

  r.on("POST", "/", access.permission("content.create"), (c) => save(c, null));
  r.on("PUT", "/:id", access.permission("content.update"), (c) => save(c, uuidParam(c, "id")));

  r.on("DELETE", "/:id", access.permission("content.delete"), async (c) => {
    const services = c.get("services");
    const { db, redis } = services;
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    await withActor(db, auth.userId, async (tx) => {
      const [before] = await tx.select().from(blogPosts).where(eq(blogPosts.id, id)).for("update");
      if (!before) throw new AppError("NOT_FOUND", "Yazı bulunamadı.");
      if (before.isActive && !c.get("auth").authz.permissions.has("content.publish"))
        throw new AppError("FORBIDDEN", "Yayındaki yazıyı silmek için yayın yetkisi gerekir.");
      const titles = await tx
        .select()
        .from(blogPostTranslations)
        .where(eq(blogPostTranslations.postId, id));
      await dropRedirects(tx, "blog_post", id);
      await tx.delete(blogPosts).where(eq(blogPosts.id, id));
      await releaseAssets(tx, [before.coverAssetId, before.ogImageAssetId]);
      await audit(tx, c, {
        action: "blog.post.delete",
        actorId: auth.userId,
        entityType: "blog_posts",
        entityId: id,
        entityTitle: titles[0]?.title,
        before: {
          isActive: before.isActive,
          slugs: titles.map((t) => ({ locale: t.locale, slug: t.slug })),
        },
      });
    });
    await flushStorageDeletions(services);
    await bumpCache(redis, "content");
    return c.body(null, 204);
  });

  return r;
}
