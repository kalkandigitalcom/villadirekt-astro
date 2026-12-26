import {
  HOMEPAGE_VILLAS_MAX,
  HomepageVillasSchema,
  type HomepageVilla,
  type HomepageVillasView,
} from "@villa/contracts";
import { homepageCollections, siteSettings, villas, villaTranslations } from "@villa/db/schema";
import { and, asc, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { audit } from "../http/audit.ts";
import { bumpCache } from "../http/cache.ts";
import type { AdminServices } from "../http/context.ts";
import { withActor } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { parseBody } from "../http/validate.ts";
import { regionEffectivelyActive } from "../public/content.ts";
import { localeSettings } from "./content.ts";
import { access, AdminRouter } from "./router.ts";

/**
 * ANASAYFA VİLLALARI: anasayfadaki "Villalar" bölümünde ne gösterileceği.
 * - auto: sıra numarasına göre ilk 12 (eski davranış). manual: yalnız seçilenler, seçildiği sırayla; seçim boşsa
 *   bölüm görünmez.
 * - Seçim otomatik modda da saklanır (geri dönünce kaybolmaz). Kayıt listeyi bir bütün olarak yazar.
 */
async function view(services: Pick<AdminServices, "db" | "storage">): Promise<HomepageVillasView> {
  const { db, storage } = services;
  const { enabled, defaultLocale } = await localeSettings(db);
  const [settings] = await db
    .select({ manual: siteSettings.homepageVillasManual })
    .from(siteSettings);
  const rows = await db
    .select({
      id: villas.id,
      realTitle: villas.realTitle,
      isActive: villas.isActive,
      deletedAt: villas.deletedAt,
      regionId: villas.regionId,
      regionActive: sql<boolean>`(${villas.regionId} IS NULL OR ${regionEffectivelyActive(villas.regionId)})`,
      regionName: sql<
        string | null
      >`(SELECT t.name FROM region_translations t WHERE t.region_id = ${villas.regionId} ORDER BY (t.locale = ${defaultLocale}) DESC, t.locale LIMIT 1)`,
      cover: sql<
        { width: number; key: string }[] | null
      >`(SELECT i.variants FROM villa_images i WHERE i.villa_id = ${villas.id} AND i.is_cover AND i.status = 'ready')`,
    })
    .from(homepageCollections)
    .innerJoin(villas, eq(villas.id, homepageCollections.villaId))
    .where(eq(homepageCollections.isActive, true))
    .orderBy(asc(homepageCollections.sortOrder), asc(homepageCollections.villaId));
  const titles = rows.length
    ? await db
        .select({
          villaId: villaTranslations.villaId,
          locale: villaTranslations.locale,
          title: villaTranslations.title,
        })
        .from(villaTranslations)
        .where(
          inArray(
            villaTranslations.villaId,
            rows.map((r) => r.id),
          ),
        )
    : [];
  return {
    mode: settings?.manual ? "manual" : "auto",
    max: HOMEPAGE_VILLAS_MAX,
    items: rows.map((r): HomepageVilla => {
      const mine = titles.filter((t) => t.villaId === r.id);
      const thumb = r.cover?.find((v) => v.width >= 400) ?? r.cover?.at(-1);
      return {
        id: r.id,
        title:
          mine.find((t) => t.locale === defaultLocale)?.title ??
          mine[0]?.title ??
          r.realTitle ??
          "Adsız villa",
        regionName: r.regionName,
        coverUrl: thumb ? storage.publicUrl(thumb.key) : null,
        hidden: r.deletedAt ? "deleted" : !r.isActive ? "draft" : !r.regionActive ? "region" : null,
        missingLocales: [...enabled].filter((l) => !mine.some((t) => t.locale === l)),
      };
    }),
  };
}

export function homepageVillaRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/homepage-villas");

  r.on("GET", "/", access.permission("content.view"), async (c) =>
    c.json(await view(c.get("services"))),
  );

  r.on("PUT", "/", access.permission("content.update"), async (c) => {
    const services = c.get("services");
    const auth = c.get("auth");
    const { mode, villaIds } = await parseBody(c, HomepageVillasSchema);
    await withActor(services.db, auth.userId, async (tx) => {
      // Tek satırlık ayar kilidi: aynı anda iki kayıt birbirinin listesini yarım bırakmaz.
      const [before] = await tx
        .select({ manual: siteSettings.homepageVillasManual })
        .from(siteSettings)
        .for("update");
      const known = villaIds.length
        ? await tx
            .select({ id: villas.id })
            .from(villas)
            .where(and(inArray(villas.id, villaIds), isNull(villas.deletedAt)))
        : [];
      if (known.length !== villaIds.length)
        throw new AppError(
          "CONFLICT",
          "Seçilen villalardan biri silinmiş. Sayfayı yenileyip tekrar deneyin.",
        );
      await tx
        .delete(homepageCollections)
        .where(villaIds.length ? notInArray(homepageCollections.villaId, villaIds) : undefined);
      if (villaIds.length)
        await tx
          .insert(homepageCollections)
          .values(villaIds.map((villaId, sortOrder) => ({ villaId, sortOrder, isActive: true })))
          .onConflictDoUpdate({
            target: homepageCollections.villaId,
            set: { sortOrder: sql`excluded.sort_order`, isActive: true },
          });
      await tx.update(siteSettings).set({ homepageVillasManual: mode === "manual" });
      await audit(tx, c, {
        action: "homepage_villas.update",
        actorId: auth.userId,
        entityType: "site_settings",
        entityId: "1",
        before: { mode: before?.manual ? "manual" : "auto" },
        after: { mode, villaIds },
      });
    });
    await bumpCache(services.redis, "content");
    return c.json(await view(services));
  });

  return r;
}
