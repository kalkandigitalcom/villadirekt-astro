import {
  SHARED_LIST_HOURS,
  SharedListSearchSchema,
  SharedVillaListSaveSchema,
} from "@villa/contracts";
import { normalizeSearchText, sitePath } from "@villa/domain";
import { sharedVillaLists, villaFeatureLinks, villaTranslations, villas } from "@villa/db/schema";
import { and, desc, eq, gte, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { audit } from "../http/audit.ts";
import type { AdminServices } from "../http/context.ts";
import { outer, single, withActor } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { parseBody, parseQuery, uuidParam } from "../http/validate.ts";
import { searchContext } from "../public/prices.ts";
import { matchColumns, matchVillas, regionTypeWhere, resolveStay } from "../public/search.ts";
import { randomToken, sha256Hex } from "../security/crypto.ts";
import { localeSettings } from "./content.ts";
import { cardPhoto } from "./cover-photo.ts";
import { access, AdminRouter } from "./router.ts";

const PER_PAGE = 24;

/** Seçim kartında gösterilen villa bilgisi. */
async function pickerCards({ db, storage }: AdminServices, ids: string[], defaultLocale: string) {
  if (ids.length === 0) return new Map<string, never>();
  const rows = await db
    .select({
      id: villas.id,
      realTitle: villas.realTitle,
      title: sql<
        string | null
      >`(SELECT t.title FROM villa_translations t WHERE t.villa_id = ${outer(villas.id)} ORDER BY (t.locale = ${defaultLocale}) DESC, t.locale LIMIT 1)`,
      regionName: sql<
        string | null
      >`(SELECT t.name FROM region_translations t WHERE t.region_id = ${outer(villas.regionId)} ORDER BY (t.locale = 'tr') DESC, t.locale LIMIT 1)`,
      maxGuests: villas.maxGuests,
      bedrooms: villas.bedrooms,
      bathrooms: villas.bathrooms,
      isActive: villas.isActive,
      cover: sql<
        { width: number; key: string }[] | null
      >`(SELECT i.variants FROM villa_images i WHERE i.villa_id = ${outer(villas.id)} AND i.is_cover AND i.status = 'ready' LIMIT 1)`,
    })
    .from(villas)
    .where(inArray(villas.id, ids));
  return new Map(
    rows.map(({ cover, ...r }) => [
      r.id,
      { ...r, coverUrl: cardPhoto(storage, cover, true)?.url ?? null },
    ]),
  );
}

/**
 * PAYLAŞIMLI VİLLA LİSTELERİ — müşteri için villa arama ve seçkiyi tek bağlantıyla gönderme (ADR 0016).
 * Arama sitedekiyle aynı kuralları kullanır (doluluk, en az gece, fiyat, indirim). Havuz: yayındaki villalar ile
 * yayında olmayıp bugün veya sonrası için fiyatı girilmiş villalar. Yayında olmayan villayı müşteri yalnız bu listenin
 * içinden açar. Token yalnız oluşturulurken bir kez döner; veritabanında SHA-256 hash'i saklanır.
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
        stay: sharedVillaLists.searchParams,
        expiresAt: sharedVillaLists.expiresAt,
        revokedAt: sharedVillaLists.revokedAt,
        createdAt: sharedVillaLists.createdAt,
      })
      .from(sharedVillaLists)
      .orderBy(desc(sharedVillaLists.createdAt))
      .limit(200);
    return c.json({ items: rows });
  });

  r.on("GET", "/search", access.permission("villas.view"), async (c) => {
    const services = c.get("services");
    const { db } = services;
    const q = parseQuery(c, SharedListSearchSchema);
    const { permissions } = c.get("auth").authz;
    const ctx = await searchContext(services);
    const { stay, dateError } = resolveStay(q, ctx);
    const where: SQL[] = regionTypeWhere(
      q.regions.map((id) => ({ id })),
      q.types.map((id) => ({ id })),
    );
    if (q.features.length)
      where.push(
        sql`(SELECT count(DISTINCT f.feature_id) FROM ${villaFeatureLinks} f WHERE f.villa_id = ${villas.id} AND f.feature_id IN (${sql.join(
          q.features.map((id) => sql`${id}::uuid`),
          sql`, `,
        )})) = ${new Set(q.features).size}`,
      );
    if (q.guests) where.push(gte(villas.maxGuests, q.guests));
    if (q.status !== "all") where.push(eq(villas.isActive, q.status === "active"));
    if (q.search) {
      const term = `%${normalizeSearchText(q.search)}%`;
      where.push(
        sql`(${villas.realTitleSearch} LIKE ${term} OR EXISTS (SELECT 1 FROM villa_translations t WHERE t.villa_id = ${villas.id} AND t.title_search LIKE ${term}))`,
      );
    }
    const rows = await db
      .select(matchColumns)
      .from(villas)
      .where(
        and(
          isNull(villas.deletedAt),
          sql`(${villas.isActive} OR EXISTS (SELECT 1 FROM villa_prices p WHERE p.villa_id = ${villas.id} AND p.nightly_minor > 0 AND upper(p.period) > ${ctx.today}::date))`,
          ...where,
        ),
      );
    const { matches, flexibleIds } = await matchVillas(
      db,
      rows,
      { stay, guests: q.guests ?? null, bedrooms: null, priceMin: null, priceMax: null },
      ctx,
      { flex: q.flex === "1", sort: q.sort },
    );
    const pages = Math.max(1, Math.ceil(matches.length / PER_PAGE));
    const page = Math.min(q.page, pages);
    const shown = matches.slice((page - 1) * PER_PAGE, page * PER_PAGE);
    const { defaultLocale } = await localeSettings(db);
    const cards = await pickerCards(
      services,
      [...shown, ...flexibleIds].map((m) => m.id),
      defaultLocale,
    );
    const priced = permissions.has("prices.view") || permissions.has("reservations.create");
    return c.json({
      items: shown.flatMap((m) => {
        const card = cards.get(m.id);
        return card
          ? [{ ...card, ...(priced ? { stay: m.stay, nightlyMinor: m.nightlyTry } : {}) }]
          : [];
      }),
      /** "Tümünü seç": bütün sayfalardaki sonuçlar, sırayla. */
      ids: matches.map((m) => m.id),
      total: matches.length,
      page,
      perPage: PER_PAGE,
      flexible: flexibleIds.flatMap((f) => cards.get(f.id) ?? []),
      dateError,
    });
  });

  r.on("POST", "/", access.anyOf("villas.update", "reservations.create"), async (c) => {
    const services = c.get("services");
    const { db, now } = services;
    const auth = c.get("auth");
    const input = await parseBody(c, SharedVillaListSaveSchema);
    const { defaultLocale, enabled } = await localeSettings(db);
    const locale = input.locale ?? defaultLocale;
    if (!enabled.includes(locale))
      throw new AppError("VALIDATION_FAILED", "Bu dil sitede açık değil.", [
        { path: "locale", message: "Bu dil sitede açık değil" },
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
    if (input.checkIn || input.checkOut) {
      const { stay, dateError } = resolveStay(input, await searchContext(services));
      if (!stay)
        throw new AppError("VALIDATION_FAILED", dateError ?? "Tarih geçersiz.", [
          { path: "checkIn", message: dateError ?? "Tarih geçersiz" },
        ]);
    }
    const hours = SHARED_LIST_HOURS[input.expiresIn];
    const expiresAt = hours === null ? null : new Date(now().getTime() + hours * 3_600_000);
    // Müşterinin dilinde adı olmayan villa sayfada gösterilemez; panel bunu söyler.
    const named = await db
      .select({ id: villaTranslations.villaId })
      .from(villaTranslations)
      .where(and(inArray(villaTranslations.villaId, unique), eq(villaTranslations.locale, locale)));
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
            searchParams: {
              checkIn: input.checkIn,
              checkOut: input.checkOut,
              guests: input.guests,
            },
            expiresAt,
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
          checkIn: input.checkIn,
          checkOut: input.checkOut,
          expiresAt,
        },
      });
      return created;
    });
    // Token yalnız burada döner (veritabanında hash).
    const path = sitePath(locale, "shared_list", token);
    const origin = services.integrations.publicSiteOrigin;
    return c.json(
      {
        id: row.id,
        token,
        path,
        url: origin ? `${origin}${path}` : null,
        expiresAt,
        unnamed: unique.length - named.length,
      },
      201,
    );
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
