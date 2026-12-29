import { PublicSearchQuerySchema, type PublicSearchQuery } from "@villa/contracts";
import {
  addDays,
  compareDates,
  compareSearchResults,
  dateRange,
  evaluateSearchCandidate,
  isAvailable,
  normalizeSearchText,
  parseStay,
  publicStayPolicy,
  type Block,
  type CalendarDate,
  type DateRange,
  type SearchCriteria,
} from "@villa/domain";
import {
  featureTranslations,
  features,
  regionTranslations,
  regions,
  villaBlocks,
  villaFeatureLinks,
  villaPools,
  villaTranslations,
  villaTypeLinks,
  villaTypeTranslations,
  villaTypes,
  villas,
} from "@villa/db/schema";
import { and, asc, eq, gte, inArray, sql, type SQL } from "drizzle-orm";
import type { Context, Hono } from "hono";
import { consume, type Limit } from "../auth/rate-limit.ts";
import { cachedJson } from "../http/cache.ts";
import type { AdminServices, AppEnv } from "../http/context.ts";
import { parseQuery } from "../http/validate.ts";
import { parseRange } from "../admin/villas-routes.ts";
import { villaPricingBatch } from "../reservations/service.ts";
import {
  assertLocale,
  LOCALE,
  param,
  regionEffectivelyActive,
  villaCards,
  villaVisible,
  type VillaCard,
} from "./content.ts";
import { pricingColumns, searchContext } from "./prices.ts";

/**
 * PUBLIC VİLLA ARAMASI (Faz 8.2, ADR 0016 §8)
 *
 * - Yapısal filtreler (bölge alt ağacı, tip, özellikler, havuz, kişi/yatak odası ön elemesi) SQL'de.
 * - Tarih, konaklama kuralları ve fiyat domain'de (`evaluateSearchCandidate`): rezervasyon talebiyle aynı
 *   kurallar ve aynı fiyat motoru — arama "müsait" deyip talep formu reddetmez.
 * - Geçersiz parametre hata değil, yok sayılan filtredir; uygulanan ölçütler `applied` ile döner.
 * - Tarihli sonuçlar önbelleğe alınmaz (doluluk anlık); filtre seçenekleri önbellekte.
 * - Yanıt yalnız gösterim alanlarını taşır (iç başlık, sahip, komisyon yok).
 */
type Services = AdminServices;

export const searchPerIp = (ip: string): Limit => ({
  key: `pub:search:${ip}`,
  max: 120,
  windowSeconds: 60,
});

export interface SearchResultItem extends VillaCard {
  stay: {
    nights: number;
    accommodationMinor: number;
    /** Temizlik (gece eşiğini geçen konaklamada 0). */
    cleaningMinor: number;
    /** Konaklama + temizlik (kartta gösterilen ve fiyat sıralamasının anahtarı). */
    totalMinor: number;
    /** İndirimsiz toplam (indirim varsa üstü çizili gösterilir). */
    totalBeforeDiscountMinor: number;
    nightlyAverageMinor: number;
  } | null;
}

interface Named {
  slug: string;
  name: string;
}

export async function regionsBySlugs(services: Services, locale: string, slugs: string[]) {
  if (slugs.length === 0) return [];
  const rows = await services.db
    .select({ id: regions.id, slug: regionTranslations.slug, name: regionTranslations.name })
    .from(regionTranslations)
    .innerJoin(regions, eq(regions.id, regionTranslations.regionId))
    .where(
      and(
        eq(regionTranslations.locale, locale),
        inArray(regionTranslations.slug, slugs),
        regionEffectivelyActive(sql`${regions.id}`),
      ),
    );
  // Adresteki sırayla.
  return slugs.flatMap((s) => rows.filter((r) => r.slug === s));
}

export async function typesBySlugs(services: Services, locale: string, slugs: string[]) {
  if (slugs.length === 0) return [];
  const rows = await services.db
    .select({
      id: villaTypes.id,
      slug: villaTypeTranslations.slug,
      name: villaTypeTranslations.name,
    })
    .from(villaTypeTranslations)
    .innerJoin(villaTypes, eq(villaTypes.id, villaTypeTranslations.typeId))
    .where(
      and(eq(villaTypeTranslations.locale, locale), inArray(villaTypeTranslations.slug, slugs)),
    );
  return slugs.flatMap((s) => rows.filter((r) => r.slug === s));
}

/** Bölge (alt bölgeler dahil) ve villa tipi koşulları. */
export function regionTypeWhere(regionList: { id: string }[], typeList: { id: string }[]): SQL[] {
  const where: SQL[] = [];
  if (regionList.length)
    where.push(
      sql`${villas.regionId} IN (SELECT id FROM regions WHERE path && ARRAY[${sql.join(
        regionList.map((r) => sql`${r.id}::uuid`),
        sql`, `,
      )}])`,
    );
  if (typeList.length)
    where.push(
      // Çoklu tip: seçilen TÜM tiplere sahip villalar (özelliklerle aynı, AND).
      sql`(SELECT count(DISTINCT l.type_id) FROM ${villaTypeLinks} l WHERE l.villa_id = ${villas.id} AND l.type_id IN (${sql.join(
        typeList.map((t) => sql`${t.id}::uuid`),
        sql`, `,
      )})) = ${typeList.length}`,
    );
  return where;
}

/** Tarih ölçütü: ikisi birlikte ve public politikaya (geçmiş yok, azami gece) uygun olmalı; değilse yok sayılır. */
export function resolveStay(
  q: { checkIn?: string | null | undefined; checkOut?: string | null | undefined },
  ctx: { today: CalendarDate; maxStayNights: number },
): { stay: DateRange | null; dateError: string | null } {
  if (!q.checkIn && !q.checkOut) return { stay: null, dateError: null };
  if (!q.checkIn || !q.checkOut)
    return { stay: null, dateError: "Giriş ve çıkış tarihini birlikte seçin." };
  const parsed = parseStay(q.checkIn, q.checkOut, publicStayPolicy(ctx.today, ctx.maxStayNights));
  if (parsed.ok) return { stay: parsed.stay, dateError: null };
  const messages = {
    REQUIRED: "Giriş ve çıkış tarihini birlikte seçin.",
    INVALID_FORMAT: "Tarih geçersiz.",
    INVALID_RANGE: "Çıkış tarihi girişten sonra olmalı.",
    IN_PAST: "Giriş tarihi geçmişte olamaz.",
    TOO_LONG: `En fazla ${ctx.maxStayNights} gece aranabilir.`,
  } as const;
  return { stay: null, dateError: messages[parsed.error] };
}

/** `matchVillas` için villa sütunları. */
export const matchColumns = {
  ...pricingColumns,
  sortOrder: villas.sortOrder,
  maxGuests: villas.maxGuests,
  bedrooms: villas.bedrooms,
  minimumStayNights: villas.minimumStayNights,
};

export interface VillaMatch {
  id: string;
  sortOrder: number;
  maxGuests: number | null;
  nightlyTry: number | null;
  stayTotalTry: number | null;
  stay: SearchResultItem["stay"];
}

type MatchRow = Parameters<typeof villaPricingBatch>[1][number] & {
  id: string;
  sortOrder: number;
  maxGuests: number | null;
  bedrooms: number | null;
  minimumStayNights: number | null;
};

/**
 * Yapısal filtreden geçen villalardan tarih, konaklama kuralı ve fiyat ölçütüne uyanlar (sıralı). Site araması,
 * paneldeki villa seçimi ve paylaşım listesi aynı kararı verir.
 */
export async function matchVillas(
  db: Services["db"],
  rows: readonly MatchRow[],
  criteria: SearchCriteria,
  ctx: Awaited<ReturnType<typeof searchContext>>,
  opts: { flex: boolean; sort: PublicSearchQuery["sort"] },
): Promise<{ matches: VillaMatch[]; flexibleIds: { id: string }[] }> {
  const { stay } = criteria;
  const ids = rows.map((r) => r.id);
  const [pricing, blockRows] = await Promise.all([
    villaPricingBatch(db, rows),
    stay && ids.length
      ? db
          .select({
            id: villaBlocks.id,
            villaId: villaBlocks.villaId,
            kind: villaBlocks.kind,
            period: villaBlocks.period,
          })
          .from(villaBlocks)
          .where(
            and(
              inArray(villaBlocks.villaId, ids),
              // Boş gün kuralı komşu blokları da görmeli: bugünden sonra biten tüm bloklar.
              sql`upper(${villaBlocks.period}) > ${ctx.today}::date`,
            ),
          )
      : [],
  ]);
  const blocksOf = new Map<string, Block[]>();
  for (const b of blockRows) {
    const list = blocksOf.get(b.villaId) ?? [];
    list.push({ id: b.id, kind: b.kind, period: parseRange(b.period) });
    blocksOf.set(b.villaId, list);
  }

  const matches: VillaMatch[] = [];
  /**
   * Esnek tarih (±3 gün): ANA tarihler hiçbir yerde değişmez. Ana tarihte DOLU olup aynı gece sayısıyla 1–3 gün
   * önce/sonra başlayan bir pencerede takvimi boş olan villalar ayrı listede döner (toplam, sıralama ve
   * sayfalamaya girmez; fiyat gösterilmez). Geçmişe kayan pencere denenmez.
   */
  const flexWindows =
    stay && opts.flex
      ? [-3, -2, -1, 1, 2, 3]
          .map((n) => dateRange(addDays(stay.start, n), addDays(stay.end, n)))
          .filter((w) => compareDates(w.start, ctx.today) >= 0)
      : [];
  const flexibleIds: { id: string; sortOrder: number; maxGuests: number | null }[] = [];
  for (const r of rows) {
    const villaPricing = pricing.get(r.id);
    if (!villaPricing) continue;
    const blocks = blocksOf.get(r.id) ?? [];
    const e = evaluateSearchCandidate(
      {
        id: r.id,
        sortOrder: r.sortOrder,
        maxGuests: r.maxGuests,
        bedrooms: r.bedrooms,
        minimumStayNights: r.minimumStayNights,
        pricing: villaPricing,
        blocks,
      },
      criteria,
      ctx,
    );
    if (!e.match) {
      if (e.reason === "UNAVAILABLE" && flexWindows.some((w) => isAvailable(w, blocks)))
        flexibleIds.push({ id: r.id, sortOrder: r.sortOrder, maxGuests: r.maxGuests });
      continue;
    }
    matches.push({
      id: r.id,
      sortOrder: r.sortOrder,
      maxGuests: r.maxGuests,
      nightlyTry: e.nightlyTry,
      // Tarihli aramada fiyat sıralaması kartta gösterilen toplamla (temizlik dahil).
      stayTotalTry: e.stayPrice ? e.stayPrice.total.amount : null,
      stay: e.stayPrice
        ? {
            nights: e.stayPrice.nights,
            accommodationMinor: e.stayPrice.accommodation.amount,
            cleaningMinor: e.stayPrice.cleaning.amount,
            totalMinor: e.stayPrice.total.amount,
            totalBeforeDiscountMinor: e.stayPrice.totalBeforeDiscount.amount,
            nightlyAverageMinor: e.stayPrice.nightlyAverage.amount,
          }
        : null,
    });
  }
  matches.sort((a, b) => compareSearchResults(opts.sort, a, b));
  flexibleIds.sort((a, b) =>
    compareSearchResults("recommended", { ...a, nightlyTry: null }, { ...b, nightlyTry: null }),
  );

  return { matches, flexibleIds };
}

export async function runSearch(services: Services, locale: string, q: PublicSearchQuery) {
  const { db } = services;
  const [regionList, typeList, ctx] = await Promise.all([
    regionsBySlugs(services, locale, q.region),
    typesBySlugs(services, locale, q.type),
    searchContext(services),
  ]);
  const { stay, dateError } = resolveStay(q, ctx);
  const featureIds = q.features.length
    ? (
        await db.select({ id: features.id }).from(features).where(inArray(features.id, q.features))
      ).map((f) => f.id)
    : [];
  // Fiyat aralığı ters girildiyse yer değiştirilir (kullanıcı hatası; sonuçsuz liste yerine niyete uygun sonuç).
  let [priceMin, priceMax] = [q.priceMin ?? null, q.priceMax ?? null];
  if (priceMin !== null && priceMax !== null && priceMin > priceMax)
    [priceMin, priceMax] = [priceMax, priceMin];

  const where: SQL[] = regionTypeWhere(regionList, typeList);
  if (featureIds.length)
    where.push(
      sql`(SELECT count(*) FROM ${villaFeatureLinks} f WHERE f.villa_id = ${villas.id} AND f.feature_id IN (${sql.join(
        featureIds.map((id) => sql`${id}::uuid`),
        sql`, `,
      )})) = ${featureIds.length}`,
    );
  const hasPool = (cond: SQL) =>
    sql`EXISTS (SELECT 1 FROM ${villaPools} p WHERE p.villa_id = ${villas.id} AND ${cond})`;
  if (q.childPool) where.push(hasPool(sql`p.kind = 'child'`));
  if (q.indoorPool) where.push(hasPool(sql`p.kind = 'indoor'`));
  if (q.shelteredPool) where.push(hasPool(sql`p.sheltered`));
  if (q.heatedPool) where.push(sql`coalesce(${villas.poolHeatingFeeMinor}, 0) > 0`);
  if (q.guests) where.push(gte(villas.maxGuests, q.guests));
  if (q.bedrooms) where.push(gte(villas.bedrooms, q.bedrooms));

  const rows = await db
    .select(matchColumns)
    .from(villas)
    .innerJoin(
      villaTranslations,
      and(eq(villaTranslations.villaId, villas.id), eq(villaTranslations.locale, locale)),
    )
    .where(and(villaVisible, ...where));

  const criteria: SearchCriteria = {
    stay,
    guests: q.guests ?? null,
    bedrooms: q.bedrooms ?? null,
    priceMin: priceMin === null ? null : priceMin * 100,
    priceMax: priceMax === null ? null : priceMax * 100,
  };
  const { matches, flexibleIds } = await matchVillas(db, rows, criteria, ctx, {
    flex: q.flex === true,
    sort: q.sort,
  });

  const total = matches.length;
  const pageSize = q.pageSize;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(q.page, pages);
  const pageRows = matches.slice((page - 1) * pageSize, page * pageSize);
  const flexShown = page === pages ? flexibleIds : [];
  const wanted = [...pageRows.map((m) => m.id), ...flexShown.map((f) => f.id)];
  const cards = wanted.length
    ? await villaCards(services, locale, inArray(villas.id, wanted), { limit: wanted.length })
    : [];
  const byId = new Map(cards.map((c) => [c.id, c]));
  const items: SearchResultItem[] = pageRows.flatMap((m) => {
    const card = byId.get(m.id);
    return card ? [{ ...card, stay: m.stay }] : [];
  });
  // Esnek sonuçlar yalnız son sayfada (normal sonuçların altında) gösterilir; sayısı her sayfada döner.
  const flexible: SearchResultItem[] = flexShown.flatMap((f) => {
    const card = byId.get(f.id);
    return card ? [{ ...card, stay: null }] : [];
  });

  return {
    items,
    total,
    page,
    perPage: pageSize,
    flexible,
    flexibleCount: flexibleIds.length,
    dateError,
    applied: {
      checkIn: stay ? stay.start : null,
      checkOut: stay ? stay.end : null,
      guests: criteria.guests,
      // Çocuk sayısı toplamdan küçük olmalı (en az bir yetişkin); kişi yoksa çocuk da yok.
      children:
        criteria.guests !== null && q.children ? Math.min(q.children, criteria.guests - 1) : 0,
      flex: stay !== null && q.flex === true,
      pageSize,
      bedrooms: criteria.bedrooms,
      // Tek bölge seçiliyse başlıkta adı kullanılır; liste her zaman `regions`.
      region:
        regionList.length === 1 && regionList[0]
          ? ({ slug: regionList[0].slug, name: regionList[0].name } satisfies Named)
          : null,
      regions: regionList.map((r) => ({ slug: r.slug, name: r.name }) satisfies Named),
      type:
        typeList.length === 1 && typeList[0]
          ? ({ slug: typeList[0].slug, name: typeList[0].name } satisfies Named)
          : null,
      types: typeList.map((t) => ({ slug: t.slug, name: t.name }) satisfies Named),
      features: featureIds,
      heatedPool: q.heatedPool === true,
      childPool: q.childPool === true,
      indoorPool: q.indoorPool === true,
      shelteredPool: q.shelteredPool === true,
      priceMin,
      priceMax,
      sort: q.sort,
    },
  };
}

/** Filtre seçenekleri: etkin aktif bölgeler (ağaç sırası), tipler, özellikler — istenen dilde adı olanlar. */
async function searchFilters(services: Services, locale: string) {
  const { db } = services;
  const [regionRows, typeRows, featureRows, villaRegionPaths, villaTypeIds] = await Promise.all([
    db
      .select({
        slug: regionTranslations.slug,
        name: regionTranslations.name,
        depth: regions.depth,
        path: regions.path,
        sortOrder: regions.sortOrder,
        id: regions.id,
      })
      .from(regions)
      .innerJoin(
        regionTranslations,
        and(eq(regionTranslations.regionId, regions.id), eq(regionTranslations.locale, locale)),
      )
      .where(regionEffectivelyActive(sql`${regions.id}`)),
    db
      .select({
        id: villaTypes.id,
        slug: villaTypeTranslations.slug,
        name: villaTypeTranslations.name,
      })
      .from(villaTypes)
      .innerJoin(
        villaTypeTranslations,
        and(
          eq(villaTypeTranslations.typeId, villaTypes.id),
          eq(villaTypeTranslations.locale, locale),
        ),
      )
      .orderBy(asc(villaTypes.sortOrder), asc(villaTypeTranslations.name)),
    db
      .select({ id: features.id, name: featureTranslations.name })
      .from(features)
      .innerJoin(
        featureTranslations,
        and(eq(featureTranslations.featureId, features.id), eq(featureTranslations.locale, locale)),
      )
      .orderBy(asc(features.sortOrder), asc(featureTranslations.name)),
    // Bu dilde yayında villası olan bölgelerin zinciri ve villa sayısı (üst bölge altlarını kapsar).
    db
      .select({ path: regions.path, n: sql<number>`count(*)::int` })
      .from(villas)
      .innerJoin(
        villaTranslations,
        and(eq(villaTranslations.villaId, villas.id), eq(villaTranslations.locale, locale)),
      )
      .innerJoin(regions, eq(regions.id, villas.regionId))
      .where(villaVisible)
      .groupBy(regions.path),
    // Bu dilde yayında villası olan tipler.
    db
      .selectDistinct({ id: villaTypeLinks.typeId })
      .from(villaTypeLinks)
      .innerJoin(villas, eq(villas.id, villaTypeLinks.villaId))
      .innerJoin(
        villaTranslations,
        and(eq(villaTranslations.villaId, villas.id), eq(villaTranslations.locale, locale)),
      )
      .where(villaVisible),
  ]);
  // Bölge başına (alt bölgeler dahil) yayındaki villa sayısı.
  const villaCount = new Map<string, number>();
  for (const r of villaRegionPaths)
    for (const id of r.path) villaCount.set(id, (villaCount.get(id) ?? 0) + r.n);
  const withVillas = new Set(villaCount.keys());
  const typesWithVillas = new Set(villaTypeIds.map((r) => r.id));
  // Ağaç sırası: her bölge üst zincirinin sıra değerleriyle sıralanır (kardeşler kendi sırasında).
  const order = new Map(regionRows.map((r) => [r.id, r]));
  const key = (r: (typeof regionRows)[number]) =>
    r.path.map((id) => {
      const n = order.get(id);
      return `${String(n?.sortOrder ?? 0).padStart(6, "0")}:${n?.name ?? ""}`;
    });
  const sorted = [...regionRows]
    .filter((r) => r.path.every((id) => order.has(id))) // üstünün bu dilde adı yoksa ağaçta gösterilemez
    .filter((r) => withVillas.has(r.id)) // villası olmayan bölge listelenmez
    .sort((a, b) => {
      const ka = key(a);
      const kb = key(b);
      for (let i = 0; i < Math.min(ka.length, kb.length); i++) {
        const c = (ka[i] ?? "").localeCompare(kb[i] ?? "", locale);
        if (c !== 0) return c;
      }
      return ka.length - kb.length;
    });
  return {
    regions: sorted.map((r) => ({
      slug: r.slug,
      name: r.name,
      depth: r.depth,
      villaCount: villaCount.get(r.id) ?? 0,
    })),
    types: typeRows
      .filter((t) => typesWithVillas.has(t.id)) // villası olmayan tip listelenmez
      .map((t) => ({ slug: t.slug, name: t.name })),
    features: featureRows,
  };
}

export function registerPublicSearch(app: Hono<AppEnv>) {
  const ipOf = (c: Context<AppEnv>) => c.get("ip") ?? "unknown";

  app.get("/search/:locale", async (c) => {
    const services = c.get("services");
    await consume(services.redis, searchPerIp(ipOf(c)));
    const locale = param(LOCALE, c.req.param("locale"));
    await assertLocale(services.db, locale);
    const q = parseQuery(c, PublicSearchQuerySchema);
    return c.json(await runSearch(services, locale, q));
  });

  /**
   * Başlıktaki arama penceresi: villa ADIYLA arama (yalnız yayındaki villalar, bu dildeki ad; büyük/küçük harf ve
   * Türkçe karakter duyarsız). En çok 8 sonuç; önce adla başlayanlar. Kart verisi (görsel, bölge, fiyat) döner.
   */
  app.get("/search/:locale/villas", async (c) => {
    const services = c.get("services");
    await consume(services.redis, searchPerIp(ipOf(c)));
    const locale = param(LOCALE, c.req.param("locale"));
    await assertLocale(services.db, locale);
    const raw = (c.req.query("q") ?? "").trim().slice(0, 60);
    const term = normalizeSearchText(raw);
    if (term.length < 2) return c.json({ items: [] });
    const like = `%${term.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    const starts = `${term.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    const items = await villaCards(
      services,
      locale,
      // Sitedeki ad ya da villanın gerçek adı; sonuçta yalnız sitedeki ad görünür.
      sql`(${villaTranslations.titleSearch} LIKE ${like} OR ${villas.realTitleSearch} LIKE ${like})`,
      {
        limit: 8,
        order: [
          sql`CASE WHEN ${villaTranslations.titleSearch} LIKE ${starts} OR ${villas.realTitleSearch} LIKE ${starts} THEN 0 ELSE 1 END`,
          asc(villaTranslations.title),
        ],
      },
    );
    return c.json({ items });
  });

  app.get("/search/:locale/filters", async (c) => {
    const services = c.get("services");
    const locale = param(LOCALE, c.req.param("locale"));
    await assertLocale(services.db, locale);
    return c.json(
      await cachedJson(
        services.redis,
        {
          name: "search-filters",
          tags: ["regions", "catalog", "villas"],
          params: locale,
          ttlSeconds: 600,
        },
        () => searchFilters(services, locale),
      ),
    );
  });
}
