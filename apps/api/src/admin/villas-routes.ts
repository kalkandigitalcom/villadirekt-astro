import {
  DEFAULT_CHECK_IN_TIME,
  DEFAULT_CHECK_OUT_TIME,
  storedBathrooms,
  storedBedrooms,
  VillaCreateSchema,
  VillaListQuerySchema,
  VillaPositionSchema,
  VillaSaveSchema,
  type VillaSave,
} from "@villa/contracts";
import {
  BUSINESS_TIME_ZONE,
  calendarDate,
  money,
  normalizeSearchText,
  parseYoutubeVideoId,
  todayIn,
  villaReadiness,
  type CalendarDate,
  type Currency,
  type PriceRule,
  sitePath,
} from "@villa/domain";
import {
  features,
  distancePlaces,
  houseRules,
  priceInclusions,
  propertyOwners,
  regions,
  reservations,
  urlRedirects,
  villaBlocks,
  villaDistances,
  villaFeatureLinks,
  villaImages,
  villaInclusionLinks,
  villaPools,
  villaPrices,
  villaRuleLinks,
  villaTranslations,
  villaTypeLinks,
  villaTypes,
  villaVideos,
  villas,
} from "@villa/db/schema";
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import type { Context } from "hono";
import { sanitizeRichText } from "../content/html.ts";
import { audit } from "../http/audit.ts";
import { bumpCache } from "../http/cache.ts";
import type { AppEnv } from "../http/context.ts";
import { single, withActor, type Tx } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { parseBody, parseQuery, uuidParam } from "../http/validate.ts";
import { randomToken, sha256Hex } from "../security/crypto.ts";
import { assertTranslationLocales, localeSettings, resolveSlug, syncRedirects } from "./content.ts";
import { flushStorageDeletions, listImages } from "./media-routes.ts";
import { access, AdminRouter } from "./router.ts";

type Db = AppEnv["Variables"]["services"]["db"];

/* ───────────── Okuma ───────────── */

export interface VillaCore {
  id: string;
  revision: number;
  isActive: boolean;
  deletedAt: Date | null;
  regionId: string | null;
  ownerId: string | null;
  maxGuests: number | null;
  realTitle: string | null;
}

/** Villayı okur; silinmiş villa yazma işlemlerinde 404 (geri yüklenmeden düzenlenemez). */
export async function villaOr404(
  db: Db | Tx,
  id: string,
  options: { allowDeleted?: boolean } = {},
): Promise<VillaCore> {
  const [row] = await db
    .select({
      id: villas.id,
      revision: villas.revision,
      isActive: villas.isActive,
      deletedAt: villas.deletedAt,
      regionId: villas.regionId,
      ownerId: villas.ownerId,
      maxGuests: villas.maxGuests,
      realTitle: villas.realTitle,
    })
    .from(villas)
    .where(eq(villas.id, id));
  if (!row || (row.deletedAt && !options.allowDeleted))
    throw new AppError("NOT_FOUND", "Villa bulunamadı.");
  return row;
}

const ids = async (
  db: Db | Tx,
  table: PgTable,
  villaColumn: PgColumn,
  column: PgColumn,
  id: string,
) =>
  (await db.select({ id: column }).from(table).where(eq(villaColumn, id))).map(
    (r) => r.id as string,
  );

export async function villaDetail(c: Context<AppEnv>, id: string) {
  const { db } = c.get("services");
  const auth = c.get("auth");
  const [villa] = await db.select().from(villas).where(eq(villas.id, id));
  if (!villa) throw new AppError("NOT_FOUND", "Villa bulunamadı.");
  const { privateAccessTokenHash, ...core } = villa;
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
    .where(eq(villaTranslations.villaId, id))
    .orderBy(asc(villaTranslations.locale));
  const owner =
    villa.ownerId && auth.authz.permissions.has("owners.view")
      ? ((
          await db
            .select({
              id: propertyOwners.id,
              firstName: propertyOwners.firstName,
              lastName: propertyOwners.lastName,
            })
            .from(propertyOwners)
            .where(eq(propertyOwners.id, villa.ownerId))
        )[0] ?? null)
      : null;
  return {
    ...core,
    bedroomLayout: storedBedrooms(core.bedroomLayout),
    bathroomLayout: storedBathrooms(core.bathroomLayout),
    // Mülk sahibini görme izni olmayan kullanıcıya sahip kimliği de gösterilmez.
    ownerId: auth.authz.permissions.has("owners.view") ? villa.ownerId : null,
    owner,
    hasPrivateLink: privateAccessTokenHash !== null,
    translations,
    typeIds: await ids(db, villaTypeLinks, villaTypeLinks.villaId, villaTypeLinks.typeId, id),
    featureIds: await ids(
      db,
      villaFeatureLinks,
      villaFeatureLinks.villaId,
      villaFeatureLinks.featureId,
      id,
    ),
    ruleIds: await ids(db, villaRuleLinks, villaRuleLinks.villaId, villaRuleLinks.ruleId, id),
    inclusionIds: await ids(
      db,
      villaInclusionLinks,
      villaInclusionLinks.villaId,
      villaInclusionLinks.inclusionId,
      id,
    ),
    pools: await db
      .select({
        kind: villaPools.kind,
        poolType: villaPools.poolType,
        widthM: villaPools.widthM,
        lengthM: villaPools.lengthM,
        depthM: villaPools.depthM,
        sheltered: villaPools.sheltered,
      })
      .from(villaPools)
      .where(eq(villaPools.villaId, id))
      .orderBy(asc(villaPools.kind)),
    distances: await db
      .select({
        placeId: villaDistances.placeId,
        value: villaDistances.value,
        unit: villaDistances.unit,
      })
      .from(villaDistances)
      .where(eq(villaDistances.villaId, id))
      .orderBy(asc(villaDistances.sortOrder)),
    videos: (
      await db
        .select({ youtubeId: villaVideos.youtubeId })
        .from(villaVideos)
        .where(eq(villaVideos.villaId, id))
        .orderBy(asc(villaVideos.sortOrder))
    ).map((v) => v.youtubeId),
    images: await listImages(c, id),
    readiness: await readinessOf(c, id),
  };
}

export async function readinessOf(c: Context<AppEnv>, id: string) {
  const { db, now } = c.get("services");
  const villa = await villaOr404(db, id, { allowDeleted: true });
  const settings = await localeSettings(db);
  const translated = (
    await db
      .select({ locale: villaTranslations.locale })
      .from(villaTranslations)
      .where(eq(villaTranslations.villaId, id))
  ).map((t) => t.locale);
  const [images] = await db
    .select({
      ready: sql<number>`count(*) FILTER (WHERE ${villaImages.status} = 'ready')::int`,
      pending: sql<number>`count(*) FILTER (WHERE ${villaImages.status} = 'pending')::int`,
      cover: sql<boolean>`bool_or(${villaImages.isCover})`,
    })
    .from(villaImages)
    .where(eq(villaImages.villaId, id));
  const regionActive = villa.regionId
    ? (
        (
          await db.execute(
            sql`SELECT effectively_active FROM regions_effective WHERE id = ${villa.regionId}`,
          )
        )[0] as { effectively_active?: boolean } | undefined
      )?.effectively_active === true
    : false;
  const prices = await db
    .select({
      period: villaPrices.period,
      nightlyMinor: villaPrices.nightlyMinor,
      currency: villaPrices.currency,
    })
    .from(villaPrices)
    .where(eq(villaPrices.villaId, id));
  return villaReadiness({
    today: todayIn(BUSINESS_TIME_ZONE, now()),
    defaultLocale: settings.defaultLocale,
    enabledLocales: settings.enabled,
    translatedLocales: translated,
    regionId: villa.regionId,
    regionEffectivelyActive: regionActive,
    maxGuests: villa.maxGuests,
    readyImages: images?.ready ?? 0,
    pendingImages: images?.pending ?? 0,
    hasCover: images?.cover ?? false,
    prices: prices.map(toPriceRule),
    ownerId: villa.ownerId,
  });
}

/** Veritabanındaki `[a,b)` metnini domain fiyat kuralına çevirir. */
export function parseRange(period: string): { start: CalendarDate; end: CalendarDate } {
  const match = /^\[(\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})\)$/.exec(period);
  const [, start, end] = match ?? [];
  if (!start || !end) throw new Error(`Beklenmeyen aralık: ${period}`);
  return { start: calendarDate(start), end: calendarDate(end) };
}

export function toPriceRule(row: {
  period: string;
  nightlyMinor: number;
  currency: Currency;
}): PriceRule {
  return { period: parseRange(row.period), nightly: money(row.nightlyMinor, row.currency) };
}

/* ───────────── Yazma ───────────── */

/** Belgede adı geçen bölge/sınıflandırma kayıtları gerçekten var mı (alan bazlı hata). */
async function assertReferences(tx: Tx, input: VillaSave) {
  const issues: { path: string; message: string }[] = [];
  const check = async (path: string, wanted: string[], table: PgTable & { id: PgColumn }) => {
    if (wanted.length === 0) return;
    const found = new Set(
      (await tx.select({ id: table.id }).from(table).where(inArray(table.id, wanted))).map(
        (r) => r.id as string,
      ),
    );
    for (const id of wanted)
      if (!found.has(id)) issues.push({ path, message: `Kayıt bulunamadı: ${id}` });
  };
  if (input.regionId) await check("regionId", [input.regionId], regions);
  if (input.ownerId) await check("ownerId", [input.ownerId], propertyOwners);
  await check("typeIds", input.typeIds, villaTypes);
  await check("featureIds", input.featureIds, features);
  await check("ruleIds", input.ruleIds, houseRules);
  await check("inclusionIds", input.inclusionIds, priceInclusions);
  await check("distances", [...new Set(input.distances.map((d) => d.placeId))], distancePlaces);
  const kinds = input.pools.map((p) => p.kind);
  if (new Set(kinds).size !== kinds.length)
    issues.push({ path: "pools", message: "Her havuz türü bir kez girilebilir." });
  if (issues.length > 0)
    throw new AppError("VALIDATION_FAILED", "Villa bilgileri geçersiz.", issues);
}

function parseVideos(raw: string[]): string[] {
  const issues: { path: string; message: string }[] = [];
  const parsed = raw.map((value, i) => {
    const id = parseYoutubeVideoId(value);
    if (!id) issues.push({ path: `videos.${i}`, message: "Geçerli bir YouTube bağlantısı değil" });
    return id ?? "";
  });
  if (issues.length > 0)
    throw new AppError("VALIDATION_FAILED", "Video bağlantısı geçersiz.", issues);
  return [...new Set(parsed)];
}

async function writeTranslations(tx: Tx, villaId: string, translations: VillaSave["translations"]) {
  const existing = await tx
    .select({ locale: villaTranslations.locale, slug: villaTranslations.slug })
    .from(villaTranslations)
    .where(eq(villaTranslations.villaId, villaId));
  for (const [i, t] of translations.entries()) {
    const old = existing.find((e) => e.locale === t.locale);
    const slug = await resolveSlug(tx, {
      entity: "villa",
      entityId: villaId,
      locale: t.locale,
      requested: t.slug ?? old?.slug,
      source: t.title,
      path: `translations.${i}.slug`,
    });
    const values = {
      title: t.title,
      slug,
      // Açıklama editörden HTML gelir; izinli etiketlere göre temizlenir (düz metin olduğu gibi kalır).
      description: t.description
        ? /^\s*</.test(t.description)
          ? sanitizeRichText(t.description)
          : t.description
        : null,
      badge: t.badge ?? null,
      seoTitle: t.seoTitle ?? null,
      seoDescription: t.seoDescription ?? null,
    };
    await tx
      .insert(villaTranslations)
      .values({ villaId, locale: t.locale, ...values })
      .onConflictDoUpdate({
        target: [villaTranslations.villaId, villaTranslations.locale],
        set: values,
      });
    await syncRedirects(tx, {
      entity: "villa",
      entityId: villaId,
      locale: t.locale,
      oldSlug: old?.slug ?? null,
      newSlug: slug,
    });
  }
  const keep = translations.map((t) => t.locale);
  const removed = existing.filter((e) => !keep.includes(e.locale)).map((e) => e.locale);
  if (removed.length > 0)
    await tx
      .delete(villaTranslations)
      .where(
        and(eq(villaTranslations.villaId, villaId), inArray(villaTranslations.locale, removed)),
      );
}

async function replaceLinks(
  tx: Tx,
  table: PgTable,
  villaColumn: PgColumn,
  key: string,
  villaId: string,
  values: string[],
) {
  await tx.delete(table).where(eq(villaColumn, villaId));
  if (values.length > 0)
    await tx.insert(table).values([...new Set(values)].map((v) => ({ villaId, [key]: v })));
}

const LIST_PHOTOS = 6;
const LIST_NIGHTS = 60;

/** Bugünden başlayan 60 gecenin doluluğu ("0" boş, "1" dolu); talepler (onaysız) dolu sayılmaz. */
async function nightsOf(db: Db, ids: string[], from: CalendarDate): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({
      villaId: villaBlocks.villaId,
      a: sql<number>`greatest(lower(${villaBlocks.period}) - ${from}::date, 0)`,
      b: sql<number>`least(upper(${villaBlocks.period}) - ${from}::date, ${LIST_NIGHTS}::int)`,
    })
    .from(villaBlocks)
    .where(
      and(
        inArray(villaBlocks.villaId, ids),
        sql`${villaBlocks.period} && daterange(${from}::date, ${from}::date + ${LIST_NIGHTS}::int)`,
      ),
    );
  const out = new Map<string, string[]>();
  for (const r of rows) {
    const n = out.get(r.villaId) ?? Array.from({ length: LIST_NIGHTS }, () => "0");
    n.fill("1", r.a, r.b);
    out.set(r.villaId, n);
  }
  return new Map([...out].map(([id, n]) => [id, n.join("")]));
}

/** Geçerli (yoksa sıradaki) fiyat döneminin gecelik fiyatı. */
async function nextPrices(db: Db, ids: string[], from: CalendarDate) {
  if (ids.length === 0) return new Map<string, { nightlyMinor: number; currency: string }>();
  const rows = await db
    .selectDistinctOn([villaPrices.villaId], {
      villaId: villaPrices.villaId,
      nightlyMinor: villaPrices.nightlyMinor,
      currency: villaPrices.currency,
    })
    .from(villaPrices)
    .where(
      and(inArray(villaPrices.villaId, ids), sql`upper(${villaPrices.period}) > ${from}::date`),
    )
    .orderBy(villaPrices.villaId, sql`lower(${villaPrices.period})`);
  return new Map(rows.map(({ villaId, ...p }) => [villaId, p]));
}

/** Silinmemiş villaların sitedeki sırası (site listeleriyle aynı kural: sıra numarası, eşitse kimlik). */
async function villaOrder(db: Db | Tx): Promise<string[]> {
  const rows = await db
    .select({ id: villas.id })
    .from(villas)
    .where(isNull(villas.deletedAt))
    .orderBy(asc(villas.sortOrder), asc(villas.id));
  return rows.map((r) => r.id);
}

export function villasRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/villas");

  r.on("GET", "/", access.permission("villas.view"), async (c) => {
    const { db, storage } = c.get("services");
    const q = parseQuery(c, VillaListQuerySchema);
    const { defaultLocale } = await localeSettings(db);
    const filters: SQL[] = [];
    if (q.status === "active") filters.push(eq(villas.isActive, true), isNull(villas.deletedAt));
    if (q.status === "draft") filters.push(eq(villas.isActive, false), isNull(villas.deletedAt));
    if (q.status === "deleted") filters.push(isNotNull(villas.deletedAt));
    if (q.status === "all") filters.push(isNull(villas.deletedAt));
    if (q.regionId)
      filters.push(
        sql`${villas.regionId} IN (SELECT id FROM regions WHERE path @> ARRAY[${q.regionId}::uuid])`,
      );
    if (q.search) {
      const term = `%${normalizeSearchText(q.search)}%`;
      filters.push(
        sql`(${villas.realTitleSearch} LIKE ${term} OR EXISTS (SELECT 1 FROM villa_translations t WHERE t.villa_id = "villas"."id" AND t.title_search LIKE ${term}))`,
      );
    }
    const rows = await db
      .select({
        id: villas.id,
        realTitle: villas.realTitle,
        isActive: villas.isActive,
        deletedAt: villas.deletedAt,
        revision: villas.revision,
        updatedAt: villas.updatedAt,
        regionId: villas.regionId,
        maxGuests: villas.maxGuests,
        bedrooms: villas.bedrooms,
        bathrooms: villas.bathrooms,
        title: sql<
          string | null
        >`(SELECT t.title FROM villa_translations t WHERE t.villa_id = "villas"."id" AND t.locale = ${defaultLocale})`,
        slug: sql<
          string | null
        >`(SELECT t.slug FROM villa_translations t WHERE t.villa_id = "villas"."id" AND t.locale = ${defaultLocale})`,
        regionName: sql<
          string | null
        >`(SELECT t.name FROM region_translations t WHERE t.region_id = "villas"."region_id" AND t.locale = ${defaultLocale})`,
        imageCount: sql<number>`(SELECT count(*)::int FROM villa_images i WHERE i.villa_id = "villas"."id" AND i.status = 'ready')`,
        coverVariants: sql<
          { width: number; key: string }[] | null
        >`(SELECT i.variants FROM villa_images i WHERE i.villa_id = "villas"."id" AND i.is_cover)`,
        // Liste önizlemesi: kapak önce, en çok 6 fotoğraf.
        photoVariants: sql<
          { width: number; key: string }[][] | null
        >`(SELECT json_agg(p.variants) FROM (
          SELECT i.variants FROM villa_images i WHERE i.villa_id = "villas"."id" AND i.status = 'ready'
          ORDER BY i.is_cover DESC, i.sort_order, i.id LIMIT ${LIST_PHOTOS}) p)`,
      })
      .from(villas)
      .where(and(...filters))
      .orderBy(
        ...(q.sort === "title_asc"
          ? [
              sql`lower(coalesce(${villas.realTitle}, (SELECT t.title FROM villa_translations t WHERE t.villa_id = "villas"."id" ORDER BY (t.locale = 'tr') DESC, t.locale LIMIT 1), ''))`,
              asc(villas.id),
            ]
          : q.sort === "updated_desc"
            ? [desc(villas.updatedAt), asc(villas.id)]
            : [asc(villas.sortOrder), asc(villas.id)]),
      )
      .limit(q.limit)
      .offset(q.offset);
    // Gerçek toplam (aynı filtrelerle): sayfalama artık tahmine dayanmaz.
    const [total] = await db
      .select({ n: count() })
      .from(villas)
      .where(and(...filters));
    const { permissions } = c.get("auth").authz;
    const from = todayIn(BUSINESS_TIME_ZONE, c.get("services").now());
    const ids = rows.map((v) => v.id);
    const order = await villaOrder(db);
    const position = new Map(order.map((id, i) => [id, i + 1]));
    const nights = permissions.has("availability.view") ? await nightsOf(db, ids, from) : null;
    const prices = permissions.has("prices.view") ? await nextPrices(db, ids, from) : null;
    return c.json({
      from,
      /** Sıralanan villa sayısı (silinmişler hariç): en büyük sıra numarası. */
      positions: order.length,
      items: rows.map(({ coverVariants, photoVariants, ...row }) => {
        const thumb = coverVariants?.find((v) => v.width <= 400) ?? coverVariants?.at(-1);
        return {
          ...row,
          coverUrl: thumb ? storage.publicUrl(thumb.key) : null,
          photos: (photoVariants ?? []).flatMap((variants) => {
            // Geniş satır görseli: 800 px'e en yakın büyük boy.
            const v =
              [...variants].sort((a, b) => a.width - b.width).find((x) => x.width >= 800) ??
              variants[0];
            return v ? [storage.publicUrl(v.key)] : [];
          }),
          ...(nights ? { nights: nights.get(row.id) ?? "0".repeat(LIST_NIGHTS) } : {}),
          position: position.get(row.id) ?? null,
          ...(prices ? { price: prices.get(row.id) ?? null } : {}),
        };
      }),
      total: total?.n ?? 0,
    });
  });

  /**
   * Seçim kutuları (rezervasyon, takvim, finans filtresi, paylaşım listesi) için hafif ve TAM liste.
   * Eski kullanım `limit=100` ile 100'den fazla villada seçenekleri sessizce eksik bırakıyordu.
   */
  r.on(
    "GET",
    "/options",
    access.anyOf("villas.view", "reservations.view", "availability.view", "finance.view"),
    async (c) => {
      const { db } = c.get("services");
      const { defaultLocale } = await localeSettings(db);
      const rows = await db
        .select({
          id: villas.id,
          realTitle: villas.realTitle,
          isActive: villas.isActive,
          deletedAt: villas.deletedAt,
          maxGuests: villas.maxGuests,
          title: sql<
            string | null
          >`(SELECT t.title FROM villa_translations t WHERE t.villa_id = "villas"."id" AND t.locale = ${defaultLocale})`,
        })
        .from(villas)
        .where(isNull(villas.deletedAt))
        .orderBy(
          sql`lower(coalesce(${villas.realTitle}, (SELECT t.title FROM villa_translations t WHERE t.villa_id = "villas"."id" ORDER BY (t.locale = 'tr') DESC, t.locale LIMIT 1), ''))`,
          asc(villas.id),
        )
        .limit(5000);
      return c.json({ items: rows });
    },
  );

  /**
   * Çöp kutusu: silinen villalar (en son silinen önce). Silen kişi ve zaman denetim kaydından; rezervasyonu olan
   * villa kalıcı silinemez (`canPurge: false`).
   */
  r.on("GET", "/trash", access.permission("villas.view"), async (c) => {
    const { db, storage } = c.get("services");
    const { defaultLocale } = await localeSettings(db);
    const rows = await db
      .select({
        id: villas.id,
        realTitle: villas.realTitle,
        deletedAt: villas.deletedAt,
        title: sql<
          string | null
        >`(SELECT t.title FROM villa_translations t WHERE t.villa_id = "villas"."id" ORDER BY (t.locale = 'tr') DESC, (t.locale = ${defaultLocale}) DESC LIMIT 1)`,
        regionName: sql<
          string | null
        >`(SELECT t.name FROM region_translations t WHERE t.region_id = "villas"."region_id" ORDER BY (t.locale = 'tr') DESC, (t.locale = ${defaultLocale}) DESC LIMIT 1)`,
        imageCount: sql<number>`(SELECT count(*)::int FROM villa_images i WHERE i.villa_id = "villas"."id")`,
        reservationCount: sql<number>`(SELECT count(*)::int FROM reservations r WHERE r.villa_id = "villas"."id")`,
        deletedBy: sql<
          string | null
        >`(SELECT coalesce(u.full_name, a.actor_email) FROM audit_events a LEFT JOIN users u ON u.id = a.actor_id WHERE a.action = 'villa.delete' AND a.entity_id = "villas"."id"::text ORDER BY a.created_at DESC LIMIT 1)`,
        coverVariants: sql<
          { width: number; key: string }[] | null
        >`(SELECT i.variants FROM villa_images i WHERE i.villa_id = "villas"."id" AND i.is_cover)`,
      })
      .from(villas)
      .where(isNotNull(villas.deletedAt))
      .orderBy(desc(villas.deletedAt), asc(villas.id));
    return c.json({
      items: rows.map(({ coverVariants, ...row }) => {
        const thumb =
          coverVariants?.filter((v) => v.width <= 800).sort((a, b) => b.width - a.width)[0] ??
          coverVariants?.at(-1);
        return {
          ...row,
          coverUrl: thumb ? storage.publicUrl(thumb.key) : null,
          canPurge: row.reservationCount === 0,
        };
      }),
    });
  });

  r.on("GET", "/:id", access.permission("villas.view"), async (c) =>
    c.json(await villaDetail(c, uuidParam(c, "id"))),
  );

  r.on("GET", "/:id/readiness", access.permission("villas.view"), async (c) => {
    const id = uuidParam(c, "id");
    await villaOr404(c.get("services").db, id);
    return c.json(await readinessOf(c, id));
  });

  /** Taslak oluşturma: villa yayına alınmadan önce tüm bilgileri doldurulur. */
  r.on("POST", "/", access.permission("villas.create"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const input = await parseBody(c, VillaCreateSchema);
    assertTranslationLocales(input.translations, await localeSettings(db), {
      requireDefault: true,
    });
    const id = await withActor(db, auth.userId, async (tx) => {
      if (input.regionId) {
        const [region] = await tx
          .select({ id: regions.id })
          .from(regions)
          .where(eq(regions.id, input.regionId));
        if (!region)
          throw new AppError("VALIDATION_FAILED", "Bölge bulunamadı.", [
            { path: "regionId", message: "Bölge bulunamadı" },
          ]);
      }
      const created = single(
        await tx
          .insert(villas)
          .values({
            realTitle: input.realTitle,
            regionId: input.regionId,
            // Yeni villa sıranın sonuna eklenir; öne almak panelde ayrı bir karardır.
            sortOrder: sql`(SELECT coalesce(max(v.sort_order), 0) + 1 FROM villas v WHERE v.deleted_at IS NULL)`,
            isActive: false,
            checkInTime: DEFAULT_CHECK_IN_TIME,
            checkOutTime: DEFAULT_CHECK_OUT_TIME,
          })
          .returning({ id: villas.id }),
      );
      await writeTranslations(tx, created.id, input.translations);
      await audit(tx, c, {
        action: "villa.create",
        actorId: auth.userId,
        entityType: "villas",
        entityId: created.id,
        entityTitle: input.realTitle ?? input.translations[0]?.title,
        after: input,
      });
      return created.id;
    });
    await bumpCache(redis, "villas");
    return c.json(await villaDetail(c, id), 201);
  });

  /**
   * Tüm villa belgesini kaydeder (tek transaction). Revizyon tutmazsa 409: başka biri araya
   * girdi; kullanıcı sayfayı yenileyip tekrar dener (kimsenin değişikliği sessizce ezilmez).
   */
  r.on("PUT", "/:id", access.permission("villas.update"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const input = await parseBody(c, VillaSaveSchema);
    const settings = await localeSettings(db);
    assertTranslationLocales(input.translations, settings, { requireDefault: true });
    const videos = parseVideos(input.videos);
    // Boş oda listeleri null saklanır.
    const bedroomLayout = input.bedroomLayout?.length ? input.bedroomLayout : null;
    const bathroomLayout = input.bathroomLayout?.length ? input.bathroomLayout : null;
    const before = await villaDetail(c, id);
    if (before.deletedAt) throw new AppError("NOT_FOUND", "Villa bulunamadı.");

    // Mülk sahibi ve komisyon finansal ilişkidir: değiştirmek için mülk sahibi düzenleme izni gerekir.
    if (!auth.authz.permissions.has("owners.update")) {
      const issues: { path: string; message: string }[] = [];
      if (input.commissionRateBp !== before.commissionRateBp)
        issues.push({ path: "commissionRateBp", message: "Komisyonu değiştirme yetkiniz yok" });
      if (
        auth.authz.permissions.has("owners.view")
          ? input.ownerId !== before.ownerId
          : input.ownerId !== null
      )
        issues.push({ path: "ownerId", message: "Mülk sahibini değiştirme yetkiniz yok" });
      if (issues.length > 0)
        throw new AppError("FORBIDDEN", "Bu alanları değiştirme yetkiniz yok.", issues);
    }

    await withActor(db, auth.userId, async (tx) => {
      await assertReferences(tx, input);
      const {
        expectedRevision,
        translations,
        typeIds,
        featureIds,
        ruleIds,
        inclusionIds,
        pools,
        distances,
        videos: _videos,
        ...core
      } = input;
      // Sahibi göremeyen kullanıcı için mevcut sahip korunur (yukarıda null gönderdiği doğrulandı).
      const ownerId = auth.authz.permissions.has("owners.view")
        ? core.ownerId
        : (await villaOr404(tx, id)).ownerId;
      const updated = await tx
        .update(villas)
        .set({
          ...core,
          bedroomLayout,
          bathroomLayout,
          ownerId,
          latitude: core.latitude?.toString() ?? null,
          longitude: core.longitude?.toString() ?? null,
          revision: sql`${villas.revision} + 1`,
        })
        .where(
          and(eq(villas.id, id), eq(villas.revision, expectedRevision), isNull(villas.deletedAt)),
        )
        .returning({ id: villas.id });
      if (updated.length === 0)
        throw new AppError(
          "CONFLICT",
          "Villa siz düzenlerken başka biri tarafından değiştirildi. Sayfayı yenileyip tekrar deneyin.",
        );

      await writeTranslations(tx, id, translations);
      await replaceLinks(tx, villaTypeLinks, villaTypeLinks.villaId, "typeId", id, typeIds);
      await replaceLinks(
        tx,
        villaFeatureLinks,
        villaFeatureLinks.villaId,
        "featureId",
        id,
        featureIds,
      );
      await replaceLinks(tx, villaRuleLinks, villaRuleLinks.villaId, "ruleId", id, ruleIds);
      await replaceLinks(
        tx,
        villaInclusionLinks,
        villaInclusionLinks.villaId,
        "inclusionId",
        id,
        inclusionIds,
      );
      await tx.delete(villaPools).where(eq(villaPools.villaId, id));
      if (pools.length > 0)
        await tx.insert(villaPools).values(
          pools.map((p) => ({
            villaId: id,
            ...p,
            widthM: p.widthM?.toString() ?? null,
            lengthM: p.lengthM?.toString() ?? null,
            depthM: p.depthM?.toString() ?? null,
          })),
        );
      await tx.delete(villaDistances).where(eq(villaDistances.villaId, id));
      if (distances.length > 0)
        await tx
          .insert(villaDistances)
          .values(distances.map((d, i) => ({ villaId: id, ...d, sortOrder: i })));
      await tx.delete(villaVideos).where(eq(villaVideos.villaId, id));
      if (videos.length > 0)
        await tx
          .insert(villaVideos)
          .values(videos.map((youtubeId, i) => ({ villaId: id, youtubeId, sortOrder: i })));

      const { images: _i, readiness: _r, ...beforeDoc } = before;
      await audit(tx, c, {
        action: "villa.update",
        actorId: auth.userId,
        entityType: "villas",
        entityId: id,
        entityTitle: input.realTitle ?? input.translations[0]?.title,
        before: beforeDoc,
        after: { ...input, videos },
      });
    });
    await bumpCache(redis, "villas", `villa:${id}`);
    return c.json(await villaDetail(c, id));
  });

  /**
   * Sıra değiştirme. Bütün villalar 1..N numaralanır (eski boşluk ve eşitlikler kapanır), sonra villa istenen sıraya
   * geçer. Aynı anda iki kişi sıralarsa işlemler birbirini bekler; villanın "son güncelleme"si değişmez.
   */
  r.on("POST", "/:id/position", access.permission("villas.update"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const { position, mode } = await parseBody(c, VillaPositionSchema);
    const villa = await villaOr404(db, id);
    const moved = await withActor(db, auth.userId, async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('villa-order'))`);
      await tx.execute(sql`SELECT set_config('app.keep_updated_at', 'on', true)`);
      const order = await villaOrder(tx);
      const from = order.indexOf(id);
      if (from < 0) throw new AppError("NOT_FOUND", "Villa bulunamadı.");
      if (position > order.length)
        throw new AppError("VALIDATION_FAILED", `En çok ${order.length} yazabilirsiniz.`, [
          { path: "position", message: `En çok ${order.length} yazabilirsiniz` },
        ]);
      const to = position - 1;
      if (mode === "swap") {
        const [other = id] = order.splice(to, 1, id);
        if (to !== from) order.splice(from, 1, other);
      } else {
        order.splice(from, 1);
        order.splice(to, 0, id);
      }
      await tx.execute(sql`
        UPDATE villas v SET sort_order = o.n
          FROM jsonb_array_elements_text(${JSON.stringify(order)}::jsonb) WITH ORDINALITY AS o(id, n)
         WHERE v.id = o.id::uuid AND v.sort_order <> o.n`);
      await audit(tx, c, {
        action: "villa.position",
        actorId: auth.userId,
        entityType: "villas",
        entityId: id,
        entityTitle: villa.realTitle ?? undefined,
        before: { position: from + 1 },
        after: { position, mode },
      });
      return { from: from + 1, to: position };
    });
    await bumpCache(redis, "villas");
    return c.json(moved);
  });

  /** Yayına alma: yayın kontrolünde engelleyici eksik varsa 409 ve eksik listesi. */
  r.on("POST", "/:id/publish", access.permission("villas.publish"), async (c) => {
    const { db, redis, now } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const villa = await villaOr404(db, id);
    const readiness = await readinessOf(c, id);
    if (readiness.blocking.length > 0)
      throw new AppError(
        "CONFLICT",
        "Villa yayına alınamaz: eksikler var.",
        readiness.blocking.map((i) => ({ path: i.code, message: i.detail ?? i.code })),
      );
    await withActor(db, auth.userId, async (tx) => {
      await tx
        .update(villas)
        .set({ isActive: true, publishedAt: villa.isActive ? undefined : now() })
        .where(eq(villas.id, id));
      await audit(tx, c, {
        action: "villa.publish",
        actorId: auth.userId,
        entityType: "villas",
        entityId: id,
        entityTitle: villa.realTitle ?? undefined,
        after: { warnings: readiness.warnings },
      });
    });
    await bumpCache(redis, "villas", `villa:${id}`);
    return c.json(await villaDetail(c, id));
  });

  r.on("POST", "/:id/unpublish", access.permission("villas.publish"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const villa = await villaOr404(db, id);
    await withActor(db, auth.userId, async (tx) => {
      await tx.update(villas).set({ isActive: false }).where(eq(villas.id, id));
      await audit(tx, c, {
        action: "villa.unpublish",
        actorId: auth.userId,
        entityType: "villas",
        entityId: id,
        entityTitle: villa.realTitle ?? undefined,
      });
    });
    await bumpCache(redis, "villas", `villa:${id}`);
    return c.json(await villaDetail(c, id));
  });

  /**
   * Silme = soft delete: villa sitede görünmez, adresleri 410 döner (Faz 8), kayıtları ve geçmiş
   * rezervasyon ilişkisi korunur. Geri yüklenebilir. Fiziksel silme yoktur.
   */
  r.on("DELETE", "/:id", access.permission("villas.delete"), async (c) => {
    const { db, redis, now } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const villa = await villaOr404(db, id);
    await withActor(db, auth.userId, async (tx) => {
      await tx
        .update(villas)
        .set({ deletedAt: now(), isActive: false, privateAccessTokenHash: null })
        .where(eq(villas.id, id));
      await audit(tx, c, {
        action: "villa.delete",
        actorId: auth.userId,
        entityType: "villas",
        entityId: id,
        entityTitle: villa.realTitle ?? undefined,
        before: { isActive: villa.isActive },
      });
    });
    await bumpCache(redis, "villas", `villa:${id}`);
    return c.body(null, 204);
  });

  r.on("POST", "/:id/restore", access.permission("villas.delete"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const villa = await villaOr404(db, id, { allowDeleted: true });
    if (!villa.deletedAt) throw new AppError("CONFLICT", "Villa silinmiş değil.");
    await withActor(db, auth.userId, async (tx) => {
      // Geri yüklenen villa taslak olarak döner; yeniden yayına almak ayrı bir karardır.
      await tx.update(villas).set({ deletedAt: null, isActive: false }).where(eq(villas.id, id));
      await audit(tx, c, {
        action: "villa.restore",
        actorId: auth.userId,
        entityType: "villas",
        entityId: id,
        entityTitle: villa.realTitle ?? undefined,
      });
    });
    await bumpCache(redis, "villas", `villa:${id}`);
    return c.json(await villaDetail(c, id));
  });

  /**
   * Kalıcı silme (yalnız çöp kutusundaki villa). Rezervasyonu olan villa silinemez (muhasebe geçmişi korunur).
   * Görseller, fiyatlar, takvim, çeviriler vb. birlikte silinir; dosyalar silme kuyruğuna girer. Geri alınamaz.
   */
  r.on("DELETE", "/:id/permanent", access.permission("villas.delete"), async (c) => {
    const services = c.get("services");
    const { db, redis } = services;
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const villa = await villaOr404(db, id, { allowDeleted: true });
    if (!villa.deletedAt)
      throw new AppError("CONFLICT", "Yalnız çöp kutusundaki villa kalıcı silinebilir.");
    await withActor(db, auth.userId, async (tx) => {
      const [r] = await tx
        .select({ n: count() })
        .from(reservations)
        .where(eq(reservations.villaId, id));
      if ((r?.n ?? 0) > 0)
        throw new AppError(
          "CONFLICT",
          "Bu villanın rezervasyon kaydı var; kayıtlar korunmalı olduğu için kalıcı silinemez.",
        );
      const titles = await tx
        .select({ title: villaTranslations.title })
        .from(villaTranslations)
        .where(eq(villaTranslations.villaId, id));
      await tx
        .delete(urlRedirects)
        .where(and(eq(urlRedirects.entityKind, "villa"), eq(urlRedirects.entityId, id)));
      await tx.delete(villas).where(eq(villas.id, id));
      await audit(tx, c, {
        action: "villa.purge",
        actorId: auth.userId,
        entityType: "villas",
        entityId: id,
        entityTitle: villa.realTitle ?? titles[0]?.title ?? undefined,
        before: { realTitle: villa.realTitle, titles: titles.map((t) => t.title) },
      });
    });
    await flushStorageDeletions(services);
    await bumpCache(redis, "villas", `villa:${id}`);
    return c.body(null, 204);
  });

  /**
   * Gizli villa bağlantısı (yayında olmayan villayı seçili misafire göstermek için). Token yalnız
   * bu yanıtta bir kez gösterilir; veritabanında hash'i durur (KRR-01). Yeni bağlantı eskisini geçersiz kılar.
   */
  r.on("POST", "/:id/private-link", access.permission("villas.update"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    await villaOr404(db, id);
    const token = randomToken();
    await withActor(db, auth.userId, async (tx) => {
      await tx
        .update(villas)
        .set({ privateAccessTokenHash: sha256Hex(token) })
        .where(eq(villas.id, id));
      await audit(tx, c, {
        action: "villa.private_link.created",
        actorId: auth.userId,
        entityType: "villas",
        entityId: id,
      });
    });
    // Tam site adresi (varsayılan dilde); token yalnız bu yanıtta görünür.
    const { defaultLocale } = await localeSettings(db);
    const path = sitePath(defaultLocale, "private_villa", token);
    const origin = c.get("services").integrations.publicSiteOrigin;
    return c.json({ token, path, url: origin ? `${origin}${path}` : null }, 201);
  });

  r.on("DELETE", "/:id/private-link", access.permission("villas.update"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    await villaOr404(db, id);
    await withActor(db, auth.userId, async (tx) => {
      await tx.update(villas).set({ privateAccessTokenHash: null }).where(eq(villas.id, id));
      await audit(tx, c, {
        action: "villa.private_link.revoked",
        actorId: auth.userId,
        entityType: "villas",
        entityId: id,
      });
    });
    return c.body(null, 204);
  });

  return r;
}
