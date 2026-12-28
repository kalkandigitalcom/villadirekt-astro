import {
  ChildrenOrderSchema,
  RegionCreateSchema,
  RegionMoveSchema,
  RegionUpdateSchema,
} from "@villa/contracts";
import { buildRegionTree, validateRegionMove, type RegionTreeNode } from "@villa/domain";
import { regionTranslations, regions, villas } from "@villa/db/schema";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Context } from "hono";
import { audit } from "../http/audit.ts";
import { bumpCache } from "../http/cache.ts";
import type { AppEnv } from "../http/context.ts";
import { single, withActor, type Tx } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { parseBody, uuidParam } from "../http/validate.ts";
import { assertTranslationLocales, localeSettings, resolveSlug, syncRedirects } from "./content.ts";
import { access, AdminRouter } from "./router.ts";

/**
 * BÖLGE AĞACI (ADR 0009). Ağaç bütünlüğü (döngü, derinlik, taşımada alt ağaç yolu) veritabanında
 * zorlanır; API aynı kuralları domain ile önceden kontrol ederek anlaşılır hata verir.
 */
interface RegionRow {
  id: string;
  parentId: string | null;
  sortOrder: number;
  isActive: boolean;
  showInFilter: boolean;
  depth: number;
  latitude: string | null;
  longitude: string | null;
  villaCount: number;
  translations: {
    locale: string;
    name: string;
    slug: string;
    description: string | null;
    seoTitle: string | null;
    seoDescription: string | null;
  }[];
}

async function loadRegions(
  db: Tx | AppEnv["Variables"]["services"]["db"],
  ids?: string[],
): Promise<RegionRow[]> {
  const rows = await db
    .select({
      id: regions.id,
      parentId: regions.parentId,
      sortOrder: regions.sortOrder,
      isActive: regions.isActive,
      showInFilter: regions.showInFilter,
      depth: regions.depth,
      latitude: regions.latitude,
      longitude: regions.longitude,
      villaCount: sql<number>`(SELECT count(*)::int FROM villas v WHERE v.region_id = "regions"."id" AND v.deleted_at IS NULL)`,
      translations: sql<RegionRow["translations"]>`coalesce((
        SELECT json_agg(json_build_object('locale', t.locale, 'name', t.name, 'slug', t.slug, 'description', t.description,
               'seoTitle', t.seo_title, 'seoDescription', t.seo_description) ORDER BY t.locale)
          FROM region_translations t WHERE t.region_id = "regions"."id"), '[]'::json)`,
    })
    .from(regions)
    .where(ids ? inArray(regions.id, ids) : undefined);
  return rows;
}

interface RegionPhoto {
  url: string;
  largeUrl: string;
  /** false: bölgenin kendi kapağı yok, fotoğraf içindeki bir villadan. */
  own: boolean;
}

/** Bölge fotoğrafları (sitedeki kuralla aynı): kendi kapağı, yoksa alt bölgeler dahil ilk yayındaki villanın kapağı. */
async function regionPhotos({
  db,
  storage,
}: AppEnv["Variables"]["services"]): Promise<Map<string, RegionPhoto>> {
  const rows = (await db.execute(sql`
    SELECT r.id, a.id IS NOT NULL AS own, coalesce(a.variants, (
      SELECT i.variants FROM villas v
        JOIN regions vr ON vr.id = v.region_id
        JOIN villa_images i ON i.villa_id = v.id AND i.is_cover AND i.status = 'ready'
       WHERE r.id = ANY (vr.path) AND v.is_active AND v.deleted_at IS NULL
       ORDER BY v.sort_order, v.id LIMIT 1)) AS variants
      FROM regions r
      LEFT JOIN media_assets a ON a.id = r.cover_asset_id AND a.status = 'ready'
  `)) as unknown as {
    id: string;
    own: boolean;
    variants: { width: number; key: string }[] | null;
  }[];
  return new Map(
    rows.flatMap((r) => {
      const sizes = [...(r.variants ?? [])].sort((a, b) => a.width - b.width);
      const large = sizes.findLast((v) => v.width <= 1920) ?? sizes[0];
      const card = sizes.find((v) => v.width >= 640) ?? large;
      return large && card
        ? [
            [
              r.id,
              {
                url: storage.publicUrl(card.key),
                largeUrl: storage.publicUrl(large.key),
                own: r.own,
              },
            ] as const,
          ]
        : [];
    }),
  );
}

type Tree = RegionTreeNode<
  RegionRow & { effectivelyActive: boolean; subtreeVillaCount: number; photo: RegionPhoto | null }
>;

function toJson(node: Tree): unknown {
  const { region } = node;
  return { ...region, depth: node.depth, children: node.children.map(toJson) };
}

async function regionOr404(db: Tx | AppEnv["Variables"]["services"]["db"], id: string) {
  const [row] = await loadRegions(db, [id]);
  if (!row) throw new AppError("NOT_FOUND", "Bölge bulunamadı.");
  return row;
}

async function writeTranslations(
  tx: Tx,
  regionId: string,
  translations: {
    locale: string;
    name: string;
    slug?: string | undefined;
    description?: string | null | undefined;
    seoTitle?: string | null | undefined;
    seoDescription?: string | null | undefined;
  }[],
  existing: RegionRow["translations"],
) {
  for (const [i, t] of translations.entries()) {
    const old = existing.find((e) => e.locale === t.locale);
    const slug = await resolveSlug(tx, {
      entity: "region",
      entityId: regionId,
      locale: t.locale,
      // Mevcut çeviride slug verilmediyse değişmez (ad değişince URL değişmez).
      requested: t.slug ?? old?.slug,
      source: t.name,
      path: `translations.${i}.slug`,
    });
    // Gönderilmeyen metinler korunur (panel yalnız ad ve adres gönderir).
    const values = {
      name: t.name,
      slug,
      description: t.description === undefined ? (old?.description ?? null) : t.description,
      seoTitle: t.seoTitle === undefined ? (old?.seoTitle ?? null) : t.seoTitle,
      seoDescription:
        t.seoDescription === undefined ? (old?.seoDescription ?? null) : t.seoDescription,
    };
    await tx
      .insert(regionTranslations)
      .values({ regionId, locale: t.locale, ...values })
      .onConflictDoUpdate({
        target: [regionTranslations.regionId, regionTranslations.locale],
        set: values,
      });
    await syncRedirects(tx, {
      entity: "region",
      entityId: regionId,
      locale: t.locale,
      oldSlug: old?.slug ?? null,
      newSlug: slug,
    });
  }
}

export function regionsRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/regions");

  /** Ağaç: her düğümde villa sayısı (kendisi ve alt ağaç) ve etkin aktiflik (tüm üstleri aktif mi). */
  r.on("GET", "/", access.permission("regions.view"), async (c) => {
    const services = c.get("services");
    const [rows, photos] = await Promise.all([loadRegions(services.db), regionPhotos(services)]);
    const byId = new Map(rows.map((x) => [x.id, x]));
    const effective = (row: RegionRow | undefined): boolean =>
      row !== undefined &&
      row.isActive &&
      (row.parentId === null || effective(byId.get(row.parentId)));
    const tree = buildRegionTree(
      rows.map((x) => ({
        ...x,
        effectivelyActive: effective(x),
        subtreeVillaCount: 0,
        photo: photos.get(x.id) ?? null,
      })),
    ) as Tree[];
    const total = (node: Tree): number => {
      const n = node.region.villaCount + node.children.reduce((s, ch) => s + total(ch), 0);
      (node.region as { subtreeVillaCount: number }).subtreeVillaCount = n;
      return n;
    };
    tree.forEach(total);
    return c.json(tree.map(toJson));
  });

  r.on("GET", "/:id", access.permission("regions.view"), async (c) =>
    c.json(await regionOr404(c.get("services").db, uuidParam(c, "id"))),
  );

  r.on("POST", "/", access.permission("regions.create"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const input = await parseBody(c, RegionCreateSchema);
    assertTranslationLocales(input.translations, await localeSettings(db), {
      requireDefault: true,
    });
    if (input.parentId)
      await regionOr404(db, input.parentId).catch(() => {
        throw new AppError("VALIDATION_FAILED", "Üst bölge bulunamadı.", [
          { path: "parentId", message: "Üst bölge bulunamadı" },
        ]);
      });
    const id = await withActor(db, auth.userId, async (tx) => {
      const sortOrder =
        input.sortOrder ??
        single(
          await tx
            .select({ next: sql<number>`coalesce(max(${regions.sortOrder}) + 1, 0)::int` })
            .from(regions)
            .where(
              input.parentId ? eq(regions.parentId, input.parentId) : isNull(regions.parentId),
            ),
        ).next;
      const created = single(
        await tx
          .insert(regions)
          .values({
            parentId: input.parentId,
            sortOrder,
            isActive: input.isActive,
            showInFilter: input.showInFilter,
            latitude: input.latitude?.toString() ?? null,
            longitude: input.longitude?.toString() ?? null,
          })
          .returning({ id: regions.id }),
      );
      await writeTranslations(tx, created.id, input.translations, []);
      await audit(tx, c, {
        action: "region.create",
        actorId: auth.userId,
        entityType: "regions",
        entityId: created.id,
        entityTitle: input.translations[0]?.name,
        after: input,
      });
      return created.id;
    });
    await bumpCache(redis, "regions");
    return c.json(await regionOr404(db, id), 201);
  });

  r.on("PATCH", "/:id", access.permission("regions.update"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const input = await parseBody(c, RegionUpdateSchema);
    const settings = await localeSettings(db);
    if (input.translations)
      assertTranslationLocales(input.translations, settings, { requireDefault: false });
    if (input.removeLocales?.includes(settings.defaultLocale))
      throw new AppError("VALIDATION_FAILED", "Varsayılan dildeki ad silinemez.", [
        { path: "removeLocales", message: "Varsayılan dil silinemez" },
      ]);
    const before = await regionOr404(db, id);
    await withActor(db, auth.userId, async (tx) => {
      const set = {
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.showInFilter !== undefined ? { showInFilter: input.showInFilter } : {}),
        ...(input.latitude !== undefined ? { latitude: input.latitude?.toString() ?? null } : {}),
        ...(input.longitude !== undefined
          ? { longitude: input.longitude?.toString() ?? null }
          : {}),
      };
      if (Object.keys(set).length > 0) await tx.update(regions).set(set).where(eq(regions.id, id));
      if (input.translations)
        await writeTranslations(tx, id, input.translations, before.translations);
      if (input.removeLocales?.length)
        await tx
          .delete(regionTranslations)
          .where(
            and(
              eq(regionTranslations.regionId, id),
              inArray(regionTranslations.locale, input.removeLocales),
            ),
          );
      await audit(tx, c, {
        action: "region.update",
        actorId: auth.userId,
        entityType: "regions",
        entityId: id,
        before,
        after: input,
      });
    });
    await bumpCache(redis, "regions", "villas");
    return c.json(await regionOr404(db, id));
  });

  /** Taşıma: alt bölgeleri ile birlikte. Döngü ve 6 seviye sınırı hem burada hem veritabanında kontrol edilir. */
  r.on("POST", "/:id/move", access.permission("regions.update"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const input = await parseBody(c, RegionMoveSchema);
    const nodes = await db
      .select({
        id: regions.id,
        parentId: regions.parentId,
        sortOrder: regions.sortOrder,
        isActive: regions.isActive,
      })
      .from(regions);
    const check = validateRegionMove(nodes, id, input.parentId);
    if (!check.ok) {
      const messages = {
        NOT_FOUND: ["NOT_FOUND", "Bölge bulunamadı."],
        PARENT_NOT_FOUND: ["VALIDATION_FAILED", "Hedef üst bölge bulunamadı."],
        CYCLE: ["CONFLICT", "Bölge kendi altına taşınamaz."],
        MAX_DEPTH: ["CONFLICT", "Taşıma sonrası ağaç 6 seviyeyi aşar."],
      } as const;
      const [code, message] = messages[check.error];
      throw new AppError(code, message);
    }
    const before = nodes.find((n) => n.id === id);
    await withActor(db, auth.userId, async (tx) => {
      await tx
        .update(regions)
        .set({
          parentId: input.parentId,
          ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        })
        .where(eq(regions.id, id));
      await audit(tx, c, {
        action: "region.move",
        actorId: auth.userId,
        entityType: "regions",
        entityId: id,
        before: { parentId: before?.parentId ?? null },
        after: { parentId: input.parentId },
      });
    });
    await bumpCache(redis, "regions", "villas");
    return c.json(await regionOr404(db, id));
  });

  /** Kardeş sıralaması: verilen liste, bölgenin alt bölgelerinin TAMAMI olmalı ("root" = kökler). */
  r.on("PUT", "/:id/children-order", access.permission("regions.update"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const raw = c.req.param("id");
    const parentId = raw === "root" ? null : uuidParam(c, "id");
    const { ids } = await parseBody(c, ChildrenOrderSchema);
    await withActor(db, auth.userId, async (tx) => {
      const children = await tx
        .select({ id: regions.id })
        .from(regions)
        .where(parentId ? eq(regions.parentId, parentId) : isNull(regions.parentId));
      const current = new Set(children.map((x) => x.id));
      if (
        ids.length !== current.size ||
        new Set(ids).size !== ids.length ||
        !ids.every((x) => current.has(x))
      )
        throw new AppError(
          "CONFLICT",
          "Sıralama listesi güncel alt bölgelerle eşleşmiyor; sayfayı yenileyin.",
        );
      for (const [index, regionId] of ids.entries())
        await tx.update(regions).set({ sortOrder: index }).where(eq(regions.id, regionId));
      await audit(tx, c, {
        action: "region.reorder",
        actorId: auth.userId,
        entityType: "regions",
        entityId: parentId ?? "root",
        after: { ids },
      });
    });
    await bumpCache(redis, "regions");
    return c.body(null, 204);
  });

  r.on("DELETE", "/:id", access.permission("regions.delete"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const region = await regionOr404(db, id);
    const [children] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(regions)
      .where(eq(regions.parentId, id));
    const [linked] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(villas)
      .where(eq(villas.regionId, id));
    if ((children?.n ?? 0) > 0)
      throw new AppError(
        "CONFLICT",
        `Bu bölgenin ${children?.n} alt bölgesi var; önce taşıyın veya silin.`,
      );
    if ((linked?.n ?? 0) > 0)
      throw new AppError(
        "CONFLICT",
        `Bu bölgeye bağlı ${linked?.n} villa var (silinmişler dahil); önce başka bölgeye taşıyın.`,
      );
    await withActor(db, auth.userId, async (tx) => {
      await tx.delete(regions).where(eq(regions.id, id));
      await audit(tx, c, {
        action: "region.delete",
        actorId: auth.userId,
        entityType: "regions",
        entityId: id,
        before: region,
      });
    });
    await bumpCache(redis, "regions");
    return c.body(null, 204);
  });

  return r;
}

export type RegionContext = Context<AppEnv>;
