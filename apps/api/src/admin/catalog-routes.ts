import {
  CatalogItemCreateSchema,
  CatalogItemUpdateSchema,
  OrderSchema,
  OwnerInputSchema,
  OwnerUpdateSchema,
} from "@villa/contracts";
import { isValidIban, maskIban, normalizeIban } from "@villa/domain";
import {
  distancePlaceTranslations,
  distancePlaces,
  featureTranslations,
  features,
  houseRuleTranslations,
  houseRules,
  priceInclusionTranslations,
  priceInclusions,
  propertyOwners,
  villaDistances,
  villaFeatureLinks,
  villaInclusionLinks,
  villaRuleLinks,
  villaTypeLinks,
  villaTypeTranslations,
  villaTypes,
  villas,
} from "@villa/db/schema";
import { and, asc, eq, getTableName, inArray, sql } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import type { Context } from "hono";
import { audit } from "../http/audit.ts";
import { bumpCache } from "../http/cache.ts";
import type { AppEnv } from "../http/context.ts";
import { single, withActor, type Tx } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { parseBody, uuidParam } from "../http/validate.ts";
import { assertTranslationLocales, localeSettings, resolveSlug, syncRedirects } from "./content.ts";
import { cardPhoto } from "./cover-photo.ts";
import { access, AdminRouter } from "./router.ts";

/**
 * KATALOG: villa tipleri, özellikler, ev kuralları, fiyata dahil olanlar, mesafe yerleri.
 * Hepsi aynı kalıpta: çok dilli ad, sıra; villa tiplerinde ayrıca dil bazlı SEO slug'ı.
 * Kullanımdaki bir kayıt silinemez (villalardan sessizce kaybolmasın): önce villalardan kaldırılır.
 */
interface CatalogKind {
  path: string;
  entity: string;
  table: PgTable & { id: PgColumn; sortOrder: PgColumn };
  translations: PgTable & { locale: PgColumn };
  translationFk: PgColumn;
  /** Çeviri tablosundaki yabancı anahtarın TypeScript alan adı. */
  fkKey: string;
  /** SQL kolon adları (alt sorgular için). */
  fkColumn: string;
  linkColumn: string;
  nameColumn: "name" | "title";
  links: PgTable;
  linkFk: PgColumn;
  slug: boolean;
  /** Özellik, ev kuralı ve fiyata dahil: ikon anahtarı sütunu. */
  icon?: PgColumn;
}

const KINDS: CatalogKind[] = [
  {
    path: "villa-types",
    entity: "villa_type",
    table: villaTypes,
    translations: villaTypeTranslations,
    translationFk: villaTypeTranslations.typeId,
    fkKey: "typeId",
    fkColumn: "type_id",
    linkColumn: "type_id",
    nameColumn: "name",
    links: villaTypeLinks,
    linkFk: villaTypeLinks.typeId,
    slug: true,
  },
  {
    path: "features",
    entity: "feature",
    table: features,
    translations: featureTranslations,
    translationFk: featureTranslations.featureId,
    fkKey: "featureId",
    fkColumn: "feature_id",
    linkColumn: "feature_id",
    nameColumn: "name",
    links: villaFeatureLinks,
    linkFk: villaFeatureLinks.featureId,
    slug: false,
    icon: features.icon,
  },
  {
    path: "house-rules",
    entity: "house_rule",
    table: houseRules,
    translations: houseRuleTranslations,
    translationFk: houseRuleTranslations.ruleId,
    fkKey: "ruleId",
    fkColumn: "rule_id",
    linkColumn: "rule_id",
    nameColumn: "title",
    links: villaRuleLinks,
    linkFk: villaRuleLinks.ruleId,
    slug: false,
    icon: houseRules.icon,
  },
  {
    path: "price-inclusions",
    entity: "price_inclusion",
    table: priceInclusions,
    translations: priceInclusionTranslations,
    translationFk: priceInclusionTranslations.inclusionId,
    fkKey: "inclusionId",
    fkColumn: "inclusion_id",
    linkColumn: "inclusion_id",
    nameColumn: "title",
    links: villaInclusionLinks,
    linkFk: villaInclusionLinks.inclusionId,
    slug: false,
    icon: priceInclusions.icon,
  },
  {
    // Mesafe yerleri: villa mesafelerinde seçilir; kullanım = bu yere bağlı mesafe satırı sayısı.
    path: "distance-places",
    entity: "distance_place",
    table: distancePlaces,
    translations: distancePlaceTranslations,
    translationFk: distancePlaceTranslations.placeId,
    fkKey: "placeId",
    fkColumn: "place_id",
    linkColumn: "place_id",
    nameColumn: "title",
    links: villaDistances,
    linkFk: villaDistances.placeId,
    slug: false,
    icon: distancePlaces.icon,
  },
];

interface ItemTranslation {
  locale: string;
  name: string;
  slug?: string | null;
}

async function listItems(
  db: Tx | AppEnv["Variables"]["services"]["db"],
  kind: CatalogKind,
  ids?: string[],
) {
  const fk = kind.fkColumn;
  const translationTable = getTableName(kind.translations);
  const rows = await db
    .select({
      id: kind.table.id,
      sortOrder: kind.table.sortOrder,
      ...(kind.slug ? { showOnHomepage: villaTypes.showOnHomepage } : {}),
      ...(kind.icon ? { icon: sql<string | null>`${kind.icon}` } : {}),
      usage: sql<number>`(SELECT count(*)::int FROM ${sql.identifier(getTableName(kind.links))} l WHERE l.${sql.identifier(kind.linkColumn)} = ${sql.identifier(getTableName(kind.table))}.id)`,
      translations: sql<
        ItemTranslation[]
      >`coalesce((SELECT json_agg(json_build_object('locale', t.locale, 'name', t.${sql.identifier(kind.nameColumn)}${kind.slug ? sql`, 'slug', t.slug` : sql``}) ORDER BY t.locale)
        FROM ${sql.identifier(translationTable)} t WHERE t.${sql.identifier(fk)} = ${sql.identifier(getTableName(kind.table))}.id), '[]'::json)`,
    })
    .from(kind.table)
    .where(ids ? inArray(kind.table.id, ids) : undefined)
    .orderBy(asc(kind.table.sortOrder), asc(kind.table.id));
  return rows;
}

async function itemOr404(
  db: Tx | AppEnv["Variables"]["services"]["db"],
  kind: CatalogKind,
  id: string,
) {
  const [row] = await listItems(db, kind, [id]);
  if (!row) throw new AppError("NOT_FOUND", "Kayıt bulunamadı.");
  return row;
}

async function writeItemTranslations(
  tx: Tx,
  kind: CatalogKind,
  id: string,
  translations: { locale: string; name: string; slug?: string | undefined }[],
  existing: ItemTranslation[],
) {
  for (const [i, t] of translations.entries()) {
    const values: Record<string, unknown> = { [kind.nameColumn]: t.name };
    const old = existing.find((e) => e.locale === t.locale);
    if (kind.slug) {
      values["slug"] = await resolveSlug(tx, {
        entity: "villa_type",
        entityId: id,
        locale: t.locale,
        requested: t.slug ?? old?.slug ?? undefined,
        source: t.name,
        path: `translations.${i}.slug`,
      });
    }
    await tx
      .insert(kind.translations)
      .values({ [kind.fkKey]: id, locale: t.locale, ...values })
      .onConflictDoUpdate({ target: [kind.translationFk, kind.translations.locale], set: values });
    if (kind.slug)
      await syncRedirects(tx, {
        entity: "villa_type",
        entityId: id,
        locale: t.locale,
        oldSlug: old?.slug ?? null,
        newSlug: values["slug"] as string,
      });
  }
}

export function catalogRoutes(): AdminRouter[] {
  return KINDS.map((kind) => {
    const r = new AdminRouter(`/admin/v1/${kind.path}`);
    const cacheTags = ["catalog", "villas"];

    r.on("GET", "/", access.permission("catalog.view"), async (c) => {
      const { db, storage } = c.get("services");
      const items = await listItems(db, kind);
      if (!kind.slug) return c.json(items);
      // Villa tipi kartının fotoğrafı: kendi kapağı, yoksa bu tipteki ilk yayındaki villanın kapağı.
      const covers = (await db.execute(sql`
        SELECT t.id, a.id IS NOT NULL AS own, coalesce(a.variants, (
          SELECT i.variants FROM villa_type_links l
            JOIN villas v ON v.id = l.villa_id
            JOIN villa_images i ON i.villa_id = v.id AND i.is_cover AND i.status = 'ready'
           WHERE l.type_id = t.id AND v.is_active AND v.deleted_at IS NULL
           ORDER BY v.sort_order, v.id LIMIT 1)) AS variants
          FROM villa_types t
          LEFT JOIN media_assets a ON a.id = t.cover_asset_id AND a.status = 'ready'
      `)) as unknown as {
        id: string;
        own: boolean;
        variants: { width: number; key: string }[] | null;
      }[];
      const photos = new Map(covers.map((r) => [r.id, cardPhoto(storage, r.variants, r.own)]));
      return c.json(items.map((x) => ({ ...x, photo: photos.get(x.id as string) ?? null })));
    });

    r.on("POST", "/", access.permission("catalog.create"), async (c) => {
      const { db, redis } = c.get("services");
      const auth = c.get("auth");
      const input = await parseBody(c, CatalogItemCreateSchema);
      assertTranslationLocales(input.translations, await localeSettings(db), {
        requireDefault: true,
      });
      const id = await withActor(db, auth.userId, async (tx) => {
        const sortOrder =
          input.sortOrder ??
          single(
            await tx
              .select({ next: sql<number>`coalesce(max(${kind.table.sortOrder}) + 1, 0)::int` })
              .from(kind.table),
          ).next;
        const created = single(
          await tx
            .insert(kind.table)
            .values({
              sortOrder,
              ...(kind.slug && input.showOnHomepage !== undefined
                ? { showOnHomepage: input.showOnHomepage }
                : {}),
              ...(kind.icon && input.icon !== undefined ? { icon: input.icon } : {}),
            })
            .returning({ id: kind.table.id }),
        ) as { id: string };
        await writeItemTranslations(tx, kind, created.id, input.translations, []);
        await audit(tx, c, {
          action: `${kind.entity}.create`,
          actorId: auth.userId,
          entityType: kind.entity,
          entityId: created.id,
          after: input,
        });
        return created.id;
      });
      await bumpCache(redis, ...cacheTags);
      return c.json(await itemOr404(db, kind, id), 201);
    });

    r.on("PATCH", "/:id", access.permission("catalog.update"), async (c) => {
      const { db, redis } = c.get("services");
      const auth = c.get("auth");
      const id = uuidParam(c, "id");
      const input = await parseBody(c, CatalogItemUpdateSchema);
      const settings = await localeSettings(db);
      if (input.translations)
        assertTranslationLocales(input.translations, settings, { requireDefault: false });
      if (input.removeLocales?.includes(settings.defaultLocale))
        throw new AppError("VALIDATION_FAILED", "Varsayılan dildeki ad silinemez.");
      const before = await itemOr404(db, kind, id);
      await withActor(db, auth.userId, async (tx) => {
        const set: Record<string, unknown> = {};
        if (input.sortOrder !== undefined) set["sortOrder"] = input.sortOrder;
        if (kind.slug && input.showOnHomepage !== undefined)
          set["showOnHomepage"] = input.showOnHomepage;
        if (kind.icon && input.icon !== undefined) set["icon"] = input.icon;
        if (Object.keys(set).length > 0)
          await tx.update(kind.table).set(set).where(eq(kind.table.id, id));
        if (input.translations)
          await writeItemTranslations(tx, kind, id, input.translations, before.translations);
        if (input.removeLocales?.length)
          await tx
            .delete(kind.translations)
            .where(
              and(
                eq(kind.translationFk, id),
                inArray(kind.translations.locale, input.removeLocales),
              ),
            );
        await audit(tx, c, {
          action: `${kind.entity}.update`,
          actorId: auth.userId,
          entityType: kind.entity,
          entityId: id,
          before,
          after: input,
        });
      });
      await bumpCache(redis, ...cacheTags);
      return c.json(await itemOr404(db, kind, id));
    });

    r.on("PUT", "/order", access.permission("catalog.update"), async (c) => {
      const { db, redis } = c.get("services");
      const auth = c.get("auth");
      const { ids } = await parseBody(c, OrderSchema);
      await withActor(db, auth.userId, async (tx) => {
        const all = await tx.select({ id: kind.table.id }).from(kind.table);
        const current = new Set(all.map((x) => x.id as string));
        if (
          ids.length !== current.size ||
          new Set(ids).size !== ids.length ||
          !ids.every((x) => current.has(x))
        )
          throw new AppError(
            "CONFLICT",
            "Sıralama listesi güncel kayıtlarla eşleşmiyor; sayfayı yenileyin.",
          );
        for (const [index, id] of ids.entries())
          await tx.update(kind.table).set({ sortOrder: index }).where(eq(kind.table.id, id));
        await audit(tx, c, {
          action: `${kind.entity}.reorder`,
          actorId: auth.userId,
          entityType: kind.entity,
          after: { ids },
        });
      });
      await bumpCache(redis, ...cacheTags);
      return c.body(null, 204);
    });

    r.on("DELETE", "/:id", access.permission("catalog.delete"), async (c) => {
      const { db, redis } = c.get("services");
      const auth = c.get("auth");
      const id = uuidParam(c, "id");
      const item = await itemOr404(db, kind, id);
      if (item.usage > 0)
        throw new AppError(
          "CONFLICT",
          `Bu kayıt ${item.usage} villada kullanılıyor; önce villalardan kaldırın.`,
        );
      await withActor(db, auth.userId, async (tx) => {
        await tx.delete(kind.table).where(eq(kind.table.id, id));
        await audit(tx, c, {
          action: `${kind.entity}.delete`,
          actorId: auth.userId,
          entityType: kind.entity,
          entityId: id,
          before: item,
        });
      });
      await bumpCache(redis, ...cacheTags);
      return c.body(null, 204);
    });

    return r;
  });
}

/* ───────────── Mülk sahipleri (kişisel ve banka verisi; kritik izinler) ───────────── */

interface OwnerRow {
  id: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  email: string | null;
  ibanEncrypted: Buffer | null;
  villaCount: number;
}

function presentOwner(c: Context<AppEnv>, row: OwnerRow, full: boolean) {
  const iban = row.ibanEncrypted
    ? c.get("services").cipher.decrypt(row.ibanEncrypted).toString()
    : null;
  return {
    id: row.id,
    firstName: row.firstName,
    lastName: row.lastName,
    phone: row.phone,
    email: row.email,
    iban: iban ? (full ? iban : maskIban(iban)) : null,
    villaCount: row.villaCount,
  };
}

const ownerColumns = {
  id: propertyOwners.id,
  firstName: propertyOwners.firstName,
  lastName: propertyOwners.lastName,
  phone: propertyOwners.phone,
  email: propertyOwners.email,
  ibanEncrypted: propertyOwners.ibanEncrypted,
  villaCount: sql<number>`(SELECT count(*)::int FROM villas v WHERE v.owner_id = "property_owners"."id" AND v.deleted_at IS NULL)`,
};

function validIban(raw: string | null): string | null {
  if (raw === null || raw === "") return null;
  if (!isValidIban(raw))
    throw new AppError("VALIDATION_FAILED", "IBAN geçersiz.", [
      { path: "iban", message: "IBAN geçersiz (kontrol hanesi tutmuyor)" },
    ]);
  return normalizeIban(raw);
}

export function ownersRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/owners");

  /** Liste: IBAN maskeli. */
  r.on("GET", "/", access.permission("owners.view"), async (c) => {
    const rows = await c
      .get("services")
      .db.select(ownerColumns)
      .from(propertyOwners)
      .orderBy(asc(propertyOwners.lastName), asc(propertyOwners.firstName));
    const list = rows.map((row) => presentOwner(c, row, false));
    if (!c.get("auth").authz.permissions.has("villas.view")) return c.json(list);
    // Kartta gösterilen villalar: ad, küçük kapak, yayın durumu.
    const { db, storage } = c.get("services");
    const { defaultLocale } = await localeSettings(db);
    const owned = (await db.execute(sql`
      SELECT v.id, v.owner_id AS "ownerId", v.is_active AS "isActive",
             coalesce(v.real_title, (SELECT t.title FROM villa_translations t
                WHERE t.villa_id = v.id ORDER BY (t.locale = ${defaultLocale}) DESC, t.locale LIMIT 1)) AS name,
             (SELECT i.variants FROM villa_images i WHERE i.villa_id = v.id AND i.is_cover AND i.status = 'ready' LIMIT 1) AS variants
        FROM villas v
       WHERE v.owner_id IS NOT NULL AND v.deleted_at IS NULL
       ORDER BY v.sort_order, v.id
    `)) as unknown as {
      id: string;
      ownerId: string;
      isActive: boolean;
      name: string | null;
      variants: { width: number; key: string }[] | null;
    }[];
    const byOwner = new Map<string, typeof owned>();
    for (const v of owned) byOwner.set(v.ownerId, [...(byOwner.get(v.ownerId) ?? []), v]);
    return c.json(
      list.map((o) => ({
        ...o,
        villas: (byOwner.get(o.id) ?? []).map((v) => {
          const small = [...(v.variants ?? [])].sort((a, b) => a.width - b.width)[0];
          return {
            id: v.id,
            name: v.name,
            isActive: v.isActive,
            coverUrl: small ? storage.publicUrl(small.key) : null,
          };
        }),
      })),
    );
  });

  /** Detay: IBAN açık; her görüntüleme denetim kaydına yazılır (banka verisi). */
  r.on("GET", "/:id", access.permission("owners.view"), async (c) => {
    const { db } = c.get("services");
    const id = uuidParam(c, "id");
    const [row] = await db
      .select(ownerColumns)
      .from(propertyOwners)
      .where(eq(propertyOwners.id, id));
    if (!row) throw new AppError("NOT_FOUND", "Mülk sahibi bulunamadı.");
    if (row.ibanEncrypted)
      await audit(db, c, {
        action: "owner.iban_viewed",
        actorId: c.get("auth").userId,
        entityType: "property_owners",
        entityId: id,
      });
    return c.json(presentOwner(c, row, true));
  });

  r.on("POST", "/", access.permission("owners.create"), async (c) => {
    const { db, cipher } = c.get("services");
    const auth = c.get("auth");
    const input = await parseBody(c, OwnerInputSchema);
    const iban = validIban(input.iban);
    const id = await withActor(db, auth.userId, async (tx) => {
      const created = single(
        await tx
          .insert(propertyOwners)
          .values({
            firstName: input.firstName,
            lastName: input.lastName,
            phone: input.phone,
            email: input.email,
            ibanEncrypted: iban ? cipher.encrypt(Buffer.from(iban)) : null,
          })
          .returning({ id: propertyOwners.id }),
      );
      await audit(tx, c, {
        action: "owner.create",
        actorId: auth.userId,
        entityType: "property_owners",
        entityId: created.id,
        after: { ...input, iban: iban ? maskIban(iban) : null },
      });
      return created.id;
    });
    const row = single(
      await db.select(ownerColumns).from(propertyOwners).where(eq(propertyOwners.id, id)),
    );
    return c.json(presentOwner(c, row, true), 201);
  });

  r.on("PUT", "/:id", access.permission("owners.update"), async (c) => {
    const { db, cipher } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const input = await parseBody(c, OwnerUpdateSchema);
    const iban = input.iban === undefined ? undefined : validIban(input.iban);
    const [before] = await db
      .select(ownerColumns)
      .from(propertyOwners)
      .where(eq(propertyOwners.id, id));
    if (!before) throw new AppError("NOT_FOUND", "Mülk sahibi bulunamadı.");
    await withActor(db, auth.userId, async (tx) => {
      await tx
        .update(propertyOwners)
        .set({
          firstName: input.firstName,
          lastName: input.lastName,
          phone: input.phone,
          email: input.email,
          ...(iban === undefined
            ? {}
            : { ibanEncrypted: iban ? cipher.encrypt(Buffer.from(iban)) : null }),
        })
        .where(eq(propertyOwners.id, id));
      const beforeIban = before.ibanEncrypted
        ? cipher.decrypt(before.ibanEncrypted).toString()
        : null;
      await audit(tx, c, {
        action: "owner.update",
        actorId: auth.userId,
        entityType: "property_owners",
        entityId: id,
        before: { ...presentOwner(c, before, false) },
        after: {
          ...input,
          iban: iban ? maskIban(iban) : iban,
          ibanChanged: iban !== undefined && beforeIban !== iban,
        },
      });
    });
    const row = single(
      await db.select(ownerColumns).from(propertyOwners).where(eq(propertyOwners.id, id)),
    );
    return c.json(presentOwner(c, row, true));
  });

  r.on("DELETE", "/:id", access.permission("owners.delete"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const [row] = await db
      .select(ownerColumns)
      .from(propertyOwners)
      .where(eq(propertyOwners.id, id));
    if (!row) throw new AppError("NOT_FOUND", "Mülk sahibi bulunamadı.");
    const [all] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(villas)
      .where(eq(villas.ownerId, id));
    if ((all?.n ?? 0) > 0)
      throw new AppError(
        "CONFLICT",
        `Bu mülk sahibine bağlı ${all?.n} villa var; önce villaları başka sahibe bağlayın.`,
      );
    await withActor(db, auth.userId, async (tx) => {
      await tx.delete(propertyOwners).where(eq(propertyOwners.id, id));
      await audit(tx, c, {
        action: "owner.delete",
        actorId: auth.userId,
        entityType: "property_owners",
        entityId: id,
        before: presentOwner(c, row, false),
      });
    });
    return c.body(null, 204);
  });

  return r;
}
