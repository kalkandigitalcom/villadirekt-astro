import { MenuItemSaveSchema, MenuOrderSchema, SharedVillaListSaveSchema } from "@villa/contracts";
import {
  blogCategories,
  blogCategoryTranslations,
  menuItemTranslations,
  menuItems,
  pageTranslations,
  pages,
  regionTranslations,
  regions,
  sharedVillaLists,
  villaTypeTranslations,
  villaTypes,
  villas,
} from "@villa/db/schema";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Context } from "hono";
import { audit } from "../http/audit.ts";
import { bumpCache } from "../http/cache.ts";
import type { AdminServices, AppEnv } from "../http/context.ts";
import { single, withActor, type Tx } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { parseBody, uuidParam } from "../http/validate.ts";
import { sitePath } from "@villa/domain";
import { randomToken, sha256Hex } from "../security/crypto.ts";
import { assertTranslationLocales, localeSettings } from "./content.ts";
import { access, AdminRouter } from "./router.ts";

/**
 * MENÜ (ADR 0016). İki seviye (üst + alt; DB trigger'ı da zorlar). Öğe ya site içi/https bağlantısı ya da bir
 * kayda (sayfa, bölge, villa tipi, blog kategorisi) veya blog ana sayfasına bağlıdır; kayıt silinince öğe
 * trigger ile kalkar, kayıt yayında değilse sitede gösterilmez. Etkin/pasif değişimi `content.publish` ister.
 */
type MenuRow = typeof menuItems.$inferSelect;

async function sourceTitle(
  db: AdminServices["db"] | Tx,
  row: Pick<MenuRow, "sourceType" | "sourceId">,
  locale: string,
) {
  if (!row.sourceId) return null;
  const pick = async (q: Promise<{ v: string }[]>) => (await q)[0]?.v ?? null;
  switch (row.sourceType) {
    case "page":
      return pick(
        db
          .select({ v: pageTranslations.title })
          .from(pageTranslations)
          .where(
            and(eq(pageTranslations.pageId, row.sourceId), eq(pageTranslations.locale, locale)),
          ),
      );
    case "region":
      return pick(
        db
          .select({ v: regionTranslations.name })
          .from(regionTranslations)
          .where(
            and(
              eq(regionTranslations.regionId, row.sourceId),
              eq(regionTranslations.locale, locale),
            ),
          ),
      );
    case "villa_type":
      return pick(
        db
          .select({ v: villaTypeTranslations.name })
          .from(villaTypeTranslations)
          .where(
            and(
              eq(villaTypeTranslations.typeId, row.sourceId),
              eq(villaTypeTranslations.locale, locale),
            ),
          ),
      );
    case "blog_category":
      return pick(
        db
          .select({ v: blogCategoryTranslations.name })
          .from(blogCategoryTranslations)
          .where(
            and(
              eq(blogCategoryTranslations.categoryId, row.sourceId),
              eq(blogCategoryTranslations.locale, locale),
            ),
          ),
      );
    default:
      return null;
  }
}

async function assertSource(tx: Tx, sourceType: MenuRow["sourceType"], sourceId: string | null) {
  if (!sourceId || sourceType === "custom" || sourceType === "blog") return;
  const table = {
    page: pages,
    region: regions,
    villa_type: villaTypes,
    blog_category: blogCategories,
  }[sourceType];
  const [row] = await tx.select({ id: table.id }).from(table).where(eq(table.id, sourceId));
  if (!row)
    throw new AppError("VALIDATION_FAILED", "Bağlanan kayıt bulunamadı.", [
      { path: "sourceId", message: "Kayıt bulunamadı" },
    ]);
}

async function assertParent(tx: Tx, parentId: string | null, selfId: string | null) {
  if (!parentId) return;
  if (parentId === selfId)
    throw new AppError("VALIDATION_FAILED", "Öğe kendi altına taşınamaz.", [
      { path: "parentId", message: "Geçersiz üst öğe" },
    ]);
  const [p] = await tx
    .select({ parentId: menuItems.parentId })
    .from(menuItems)
    .where(eq(menuItems.id, parentId));
  if (!p)
    throw new AppError("VALIDATION_FAILED", "Üst öğe bulunamadı.", [
      { path: "parentId", message: "Üst öğe bulunamadı" },
    ]);
  if (p.parentId !== null)
    throw new AppError("CONFLICT", "Menü en fazla iki seviye olabilir.", [
      { path: "parentId", message: "Alt öğenin altına eklenemez" },
    ]);
  if (selfId) {
    const [child] = await tx
      .select({ id: menuItems.id })
      .from(menuItems)
      .where(eq(menuItems.parentId, selfId))
      .limit(1);
    if (child)
      throw new AppError("CONFLICT", "Alt öğeleri olan bir öğe başka öğenin altına taşınamaz.", [
        { path: "parentId", message: "Önce alt öğeleri taşıyın" },
      ]);
  }
}

async function menuTree(db: AdminServices["db"]) {
  const { defaultLocale } = await localeSettings(db);
  const rows = await db
    .select()
    .from(menuItems)
    .orderBy(asc(menuItems.sortOrder), asc(menuItems.createdAt));
  const tr = rows.length
    ? await db
        .select()
        .from(menuItemTranslations)
        .where(
          inArray(
            menuItemTranslations.menuItemId,
            rows.map((r) => r.id),
          ),
        )
    : [];
  const items = await Promise.all(
    rows.map(async (r) => ({
      id: r.id,
      parentId: r.parentId,
      sourceType: r.sourceType,
      sourceId: r.sourceId,
      sourceTitle: await sourceTitle(db, r, defaultLocale),
      href: r.href,
      isActive: r.isActive,
      sortOrder: r.sortOrder,
      translations: tr
        .filter((t) => t.menuItemId === r.id)
        .map((t) => ({ locale: t.locale, name: t.name })),
    })),
  );
  return items
    .filter((i) => i.parentId === null)
    .map((root) => ({ ...root, children: items.filter((i) => i.parentId === root.id) }));
}

function requirePublishIfChanged(c: Context<AppEnv>, before: boolean, after: boolean) {
  if (before !== after && !c.get("auth").authz.permissions.has("content.publish"))
    throw new AppError("FORBIDDEN", "Menü öğesini yayına alma/kaldırma yetkiniz yok.", [
      { path: "isActive", message: "Yayın yetkisi gerekli" },
    ]);
}

export function menuRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/menu");

  r.on("GET", "/", access.permission("content.view"), async (c) =>
    c.json({ items: await menuTree(c.get("services").db) }),
  );

  const save = async (c: Context<AppEnv>, id: string | null) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const input = await parseBody(c, MenuItemSaveSchema);
    assertTranslationLocales(input.translations, await localeSettings(db), {
      requireDefault: true,
    });
    await withActor(db, auth.userId, async (tx) => {
      let before: MenuRow | undefined;
      if (id) {
        [before] = await tx.select().from(menuItems).where(eq(menuItems.id, id)).for("update");
        if (!before) throw new AppError("NOT_FOUND", "Menü öğesi bulunamadı.");
      }
      requirePublishIfChanged(c, before?.isActive ?? false, input.isActive);
      await assertSource(tx, input.sourceType, input.sourceId);
      await assertParent(tx, input.parentId, id);
      const values = {
        parentId: input.parentId,
        sourceType: input.sourceType,
        sourceId:
          input.sourceType === "custom" || input.sourceType === "blog" ? null : input.sourceId,
        href: input.sourceType === "custom" ? input.href : null,
        isActive: input.isActive,
      };
      let itemId = id;
      if (itemId) await tx.update(menuItems).set(values).where(eq(menuItems.id, itemId));
      else {
        const [next] = await tx
          .select({ n: sql<number>`coalesce(max(${menuItems.sortOrder}) + 1, 0)::int` })
          .from(menuItems)
          .where(
            input.parentId ? eq(menuItems.parentId, input.parentId) : isNull(menuItems.parentId),
          );
        itemId = single(
          await tx
            .insert(menuItems)
            .values({ ...values, sortOrder: next?.n ?? 0 })
            .returning({ id: menuItems.id }),
        ).id;
      }
      const mid = itemId;
      // Yalnız açık dillerin adları değiştirilir; kapalı dildeki ad dil yeniden açılınca geri gelir.
      const { enabled } = await localeSettings(tx);
      await tx
        .delete(menuItemTranslations)
        .where(
          and(
            eq(menuItemTranslations.menuItemId, mid),
            inArray(menuItemTranslations.locale, enabled),
          ),
        );
      await tx
        .insert(menuItemTranslations)
        .values(
          input.translations.map((t) => ({ menuItemId: mid, locale: t.locale, name: t.name })),
        );
      await audit(tx, c, {
        action: id ? "menu.update" : "menu.create",
        actorId: auth.userId,
        entityType: "menu_items",
        entityId: mid,
        entityTitle: input.translations[0]?.name,
        ...(before ? { before } : {}),
        after: values,
      });
    });
    await bumpCache(redis, "content");
    return c.json({ items: await menuTree(db) }, id ? 200 : 201);
  };

  // "/order" "/:id"den önce kaydedilir (aksi halde "order" kimlik sanılır).
  /** Aynı üst altındaki öğelerin sırası (tam liste verilmeli). */
  r.on("PUT", "/order", access.permission("content.update"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const input = await parseBody(c, MenuOrderSchema);
    await withActor(db, auth.userId, async (tx) => {
      const siblings = await tx
        .select({ id: menuItems.id })
        .from(menuItems)
        .where(input.parentId ? eq(menuItems.parentId, input.parentId) : isNull(menuItems.parentId))
        .for("update");
      const ids = new Set(siblings.map((s) => s.id));
      if (
        ids.size !== input.ids.length ||
        input.ids.some((x) => !ids.has(x)) ||
        new Set(input.ids).size !== input.ids.length
      )
        throw new AppError(
          "CONFLICT",
          "Menü bu arada değişti; sayfayı yenileyip tekrar sıralayın.",
        );
      for (const [i, itemId] of input.ids.entries())
        await tx.update(menuItems).set({ sortOrder: i }).where(eq(menuItems.id, itemId));
      await audit(tx, c, {
        action: "menu.reorder",
        actorId: auth.userId,
        entityType: "menu_items",
        entityId: input.parentId ?? "root",
        after: { ids: input.ids },
      });
    });
    await bumpCache(redis, "content");
    return c.json({ items: await menuTree(db) });
  });

  r.on("POST", "/", access.permission("content.create"), (c) => save(c, null));
  r.on("PUT", "/:id", access.permission("content.update"), (c) => save(c, uuidParam(c, "id")));

  r.on("DELETE", "/:id", access.permission("content.delete"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    await withActor(db, auth.userId, async (tx) => {
      const [before] = await tx.select().from(menuItems).where(eq(menuItems.id, id));
      if (!before) throw new AppError("NOT_FOUND", "Menü öğesi bulunamadı.");
      if (before.isActive && !c.get("auth").authz.permissions.has("content.publish"))
        throw new AppError(
          "FORBIDDEN",
          "Yayındaki menü öğesini silmek için yayın yetkisi gerekir.",
        );
      await tx.delete(menuItems).where(eq(menuItems.id, id)); // alt öğeler CASCADE
      await audit(tx, c, {
        action: "menu.delete",
        actorId: auth.userId,
        entityType: "menu_items",
        entityId: id,
        before,
      });
    });
    await bumpCache(redis, "content");
    return c.body(null, 204);
  });

  return r;
}

/**
 * PAYLAŞIMLI VİLLA LİSTELERİ — admin'in müşteriye hazırladığı seçki (ADR 0016).
 * Token yalnız oluşturulurken bir kez döner; veritabanında SHA-256 hash'i saklanır (KRR-01 ile aynı ilke).
 * Liste yalnız yayındaki villaları gösterir; gizli/taslak villa listeye girse de sitede görünmez.
 * Yetki: görme `villas.view`; oluşturma/iptal `villas.update` veya `reservations.create` (satış ekibi).
 */
export function sharedListsRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/shared-lists");

  r.on("GET", "/", access.permission("villas.view"), async (c) => {
    const { db } = c.get("services");
    const rows = await db
      .select({
        id: sharedVillaLists.id,
        title: sharedVillaLists.title,
        note: sharedVillaLists.note,
        villaIds: sharedVillaLists.villaIds,
        expiresAt: sharedVillaLists.expiresAt,
        revokedAt: sharedVillaLists.revokedAt,
        createdAt: sharedVillaLists.createdAt,
      })
      .from(sharedVillaLists)
      .orderBy(desc(sharedVillaLists.createdAt))
      .limit(200);
    return c.json({ items: rows });
  });

  r.on("POST", "/", access.anyOf("villas.update", "reservations.create"), async (c) => {
    const { db, now } = c.get("services");
    const auth = c.get("auth");
    const input = await parseBody(c, SharedVillaListSaveSchema);
    if (input.expiresAt && new Date(input.expiresAt) <= now())
      throw new AppError("VALIDATION_FAILED", "Bitiş tarihi gelecekte olmalı.", [
        { path: "expiresAt", message: "Geçmiş tarih" },
      ]);
    const unique = [...new Set(input.villaIds)];
    const found = await db
      .select({ id: villas.id })
      .from(villas)
      .where(and(inArray(villas.id, unique), isNull(villas.deletedAt)));
    if (found.length !== unique.length)
      throw new AppError("VALIDATION_FAILED", "Listede bulunamayan veya silinmiş villa var.", [
        { path: "villaIds", message: "Geçersiz villa" },
      ]);
    const token = randomToken();
    const row = await withActor(db, auth.userId, async (tx) => {
      const created = single(
        await tx
          .insert(sharedVillaLists)
          .values({
            tokenHash: sha256Hex(token),
            title: input.title ?? null,
            note: input.note ?? null,
            villaIds: unique,
            expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
            createdByUserId: auth.userId,
          })
          .returning({ id: sharedVillaLists.id }),
      );
      await audit(tx, c, {
        action: "shared_list.create",
        actorId: auth.userId,
        entityType: "shared_villa_lists",
        entityId: created.id,
        after: {
          title: input.title ?? null,
          villaCount: unique.length,
          expiresAt: input.expiresAt,
        },
      });
      return created;
    });
    // Token yalnız burada döner (veritabanında hash). Tam adres varsayılan dilde.
    const { defaultLocale } = await localeSettings(db);
    const path = sitePath(defaultLocale, "shared_list", token);
    const origin = c.get("services").integrations.publicSiteOrigin;
    return c.json({ id: row.id, token, path, url: origin ? `${origin}${path}` : null }, 201);
  });

  r.on("POST", "/:id/revoke", access.anyOf("villas.update", "reservations.create"), async (c) => {
    const { db, now } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    await withActor(db, auth.userId, async (tx) => {
      const updated = await tx
        .update(sharedVillaLists)
        .set({ revokedAt: now() })
        .where(and(eq(sharedVillaLists.id, id), isNull(sharedVillaLists.revokedAt)))
        .returning({ id: sharedVillaLists.id });
      if (updated.length === 0)
        throw new AppError("NOT_FOUND", "Liste bulunamadı veya zaten iptal edilmiş.");
      await audit(tx, c, {
        action: "shared_list.revoke",
        actorId: auth.userId,
        entityType: "shared_villa_lists",
        entityId: id,
      });
    });
    return c.json({ ok: true });
  });

  return r;
}
