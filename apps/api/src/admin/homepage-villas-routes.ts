import {
  HOMEPAGE_DEALS_MAX,
  HOMEPAGE_VILLAS_MAX,
  HomepageVillasSchema,
  type HomepageVilla,
  type HomepageVillasView,
} from "@villa/contracts";
import {
  discountCollections,
  homepageCollections,
  siteSettings,
  villas,
  villaTranslations,
} from "@villa/db/schema";
import { and, asc, eq, inArray, isNull, notInArray, sql, type SQL } from "drizzle-orm";
import { audit } from "../http/audit.ts";
import { bumpCache } from "../http/cache.ts";
import type { AdminServices } from "../http/context.ts";
import { outer, withActor } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { parseBody } from "../http/validate.ts";
import { regionEffectivelyActive, villaCards } from "../public/content.ts";
import { upcomingDiscounts } from "../public/prices.ts";
import { localeSettings } from "./content.ts";
import { access, AdminRouter } from "./router.ts";

/**
 * ANASAYFA VİLLALARI: anasayfadaki "Villalar" (`/`) ve "İndirimli villalar" (`/deals`) bölümlerinde ne gösterileceği.
 * - auto: villalar sıra numarasına göre ilk 12, indirimliler tarihi en yakın 12. manual: yalnız seçilenler, seçildiği
 *   sırayla; seçim boşsa bölüm görünmez.
 * - Elle seçilen villanın indirimi bitince sitede kendiliğinden gizlenir, seçimi durur (yeni indirim girilince döner).
 * - Seçim otomatik modda da saklanır (geri dönünce kaybolmaz). Kayıt listeyi bir bütün olarak yazar.
 */
const SECTIONS = {
  villas: {
    path: "/",
    max: HOMEPAGE_VILLAS_MAX,
    table: homepageCollections,
    flag: "homepageVillasManual",
    action: "homepage_villas.update",
  },
  deals: {
    path: "/deals",
    max: HOMEPAGE_DEALS_MAX,
    // İki tablonun burada kullanılan sütunları (villa_id, sort_order, is_active) aynıdır.
    table: discountCollections as unknown as typeof homepageCollections,
    flag: "homepageDealsManual",
    action: "homepage_deals.update",
  },
} as const;
type Section = keyof typeof SECTIONS;
type Services = AdminServices;

async function view(services: Services, key: Section): Promise<HomepageVillasView> {
  const { max, table, flag } = SECTIONS[key];
  const [settings] = await services.db.select({ manual: siteSettings[flag] }).from(siteSettings);
  const chosen = await services.db
    .select({ id: table.villaId })
    .from(table)
    .where(eq(table.isActive, true))
    .orderBy(asc(table.sortOrder), asc(table.villaId));
  const ids = chosen.map((c) => c.id);
  const found = ids.length ? await describe(services, inArray(villas.id, ids)) : [];
  const items = found.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  if (key === "deals" && ids.length) {
    const discounts = await upcomingDiscounts(services, ids);
    for (const v of items) {
      v.discount = shortDiscount(discounts.get(v.id));
      v.hidden ??= v.discount ? null : "no_discount";
    }
  }
  return {
    mode: settings?.manual ? "manual" : "auto",
    max,
    items,
    auto:
      key === "deals" ? (await dealCandidates(services)).slice(0, max) : await autoVillas(services),
  };
}

/** Otomatikte sitenin ana dilinde çıkan villalar: sitenin kendi sorgusu (sıra numarasına göre ilk 12). */
async function autoVillas(services: Services): Promise<HomepageVilla[]> {
  const { defaultLocale } = await localeSettings(services.db);
  const ids = (await villaCards(services, defaultLocale, undefined, { limit: 12 })).map(
    (v) => v.id,
  );
  const items = ids.length ? await describe(services, inArray(villas.id, ids)) : [];
  return items.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
}

const shortDiscount = (
  d: Awaited<ReturnType<typeof upcomingDiscounts>> extends Map<string, infer T>
    ? T | undefined
    : never,
): NonNullable<HomepageVilla["discount"]> | null =>
  d ? { firstNight: d.firstNight, lastNight: d.lastNight, percent: d.percent } : null;

/** Seçilebilecek indirimli villalar: sitede görünen ve yaklaşan indirimi olanlar, tarihi en yakın olan önce. */
async function dealCandidates(services: Services): Promise<HomepageVilla[]> {
  const discounts = await upcomingDiscounts(services);
  if (discounts.size === 0) return [];
  const items = await describe(services, inArray(villas.id, [...discounts.keys()]));
  return items
    .filter((v) => v.hidden === null)
    .map((v) => ({ ...v, discount: shortDiscount(discounts.get(v.id)) }))
    .sort(
      (a, b) =>
        (a.discount?.firstNight ?? "").localeCompare(b.discount?.firstNight ?? "") ||
        a.title.localeCompare(b.title, "tr"),
    );
}

async function describe(services: Services, where: SQL): Promise<HomepageVilla[]> {
  const { db, storage } = services;
  const { enabled, defaultLocale } = await localeSettings(db);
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
      >`(SELECT t.name FROM region_translations t WHERE t.region_id = ${outer(villas.regionId)} ORDER BY (t.locale = 'tr') DESC, (t.locale = ${defaultLocale}) DESC, t.locale LIMIT 1)`,
      cover: sql<
        { width: number; key: string }[] | null
      >`(SELECT i.variants FROM villa_images i WHERE i.villa_id = ${outer(villas.id)} AND i.is_cover AND i.status = 'ready')`,
    })
    .from(villas)
    .where(where);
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
  return rows.map((r): HomepageVilla => {
    const mine = titles.filter((t) => t.villaId === r.id);
    const thumb = r.cover?.find((v) => v.width >= 400) ?? r.cover?.at(-1);
    return {
      id: r.id,
      title:
        // Panelde villanın kendi adı, yoksa Türkçe başlığı.
        r.realTitle ??
        mine.find((t) => t.locale === "tr")?.title ??
        mine.find((t) => t.locale === defaultLocale)?.title ??
        mine[0]?.title ??
        "Adsız villa",
      regionName: r.regionName,
      coverUrl: thumb ? storage.publicUrl(thumb.key) : null,
      hidden: r.deletedAt ? "deleted" : !r.isActive ? "draft" : !r.regionActive ? "region" : null,
      missingLocales: [...enabled].filter((l) => !mine.some((t) => t.locale === l)),
    };
  });
}

export function homepageVillaRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/homepage-villas");

  r.on("GET", "/deals/candidates", access.permission("content.view"), async (c) =>
    c.json({ items: await dealCandidates(c.get("services")) }),
  );

  for (const key of ["villas", "deals"] as const) {
    const { path, max, table, flag, action } = SECTIONS[key];
    r.on("GET", path, access.permission("content.view"), async (c) =>
      c.json(await view(c.get("services"), key)),
    );

    r.on("PUT", path, access.permission("content.update"), async (c) => {
      const services = c.get("services");
      const auth = c.get("auth");
      const { mode, villaIds } = await parseBody(c, HomepageVillasSchema);
      if (villaIds.length > max)
        throw new AppError("VALIDATION_FAILED", `En çok ${max} villa seçilebilir.`);
      await withActor(services.db, auth.userId, async (tx) => {
        // Tek satırlık ayar kilidi: aynı anda iki kayıt birbirinin listesini yarım bırakmaz.
        const [before] = await tx
          .select({ manual: siteSettings[flag] })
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
          .delete(table)
          .where(villaIds.length ? notInArray(table.villaId, villaIds) : undefined);
        if (villaIds.length)
          await tx
            .insert(table)
            .values(villaIds.map((villaId, sortOrder) => ({ villaId, sortOrder, isActive: true })))
            .onConflictDoUpdate({
              target: table.villaId,
              set: { sortOrder: sql`excluded.sort_order`, isActive: true },
            });
        await tx.update(siteSettings).set({ [flag]: mode === "manual" });
        await audit(tx, c, {
          action: action,
          actorId: auth.userId,
          entityType: "site_settings",
          entityId: "1",
          before: { mode: before?.manual ? "manual" : "auto" },
          after: { mode, villaIds },
        });
      });
      await bumpCache(services.redis, "content");
      return c.json(await view(services, key));
    });
  }

  return r;
}
