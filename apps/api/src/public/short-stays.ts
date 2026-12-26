import { PublicShortStaysQuerySchema, type PublicShortStaysQuery } from "@villa/contracts";
import {
  addMonths,
  compareDates,
  evaluateSearchCandidate,
  findShortGaps,
  SHORT_GAP_HORIZON_MONTHS,
  SHORT_GAP_MAX_NIGHTS,
  SHORT_GAP_MIN_NIGHTS,
  startOfMonth,
  type Block,
  type CalendarDate,
} from "@villa/domain";
import { villaBlocks, villas, villaTranslations } from "@villa/db/schema";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import type { Hono } from "hono";
import { consume } from "../auth/rate-limit.ts";
import { cachedJson } from "../http/cache.ts";
import type { AdminServices, AppEnv } from "../http/context.ts";
import { parseQuery } from "../http/validate.ts";
import { parseRange } from "../admin/villas-routes.ts";
import { today, villaPricingBatch } from "../reservations/service.ts";
import {
  assertLocale,
  LOCALE,
  param,
  villaCards,
  villaVisible,
  type VillaCard,
} from "./content.ts";
import { pricingColumns, searchContext } from "./prices.ts";
import {
  regionsBySlugs,
  regionTypeWhere,
  searchPerIp,
  typesBySlugs,
  type SearchResultItem,
} from "./search.ts";

/**
 * KISA SÜRELİ TARİHLER: iki dolu tarih arasında kalan 2–6 gecelik boşluklar (6 ay ufuk; domain `findShortGaps`).
 *
 * - 1 boşluk = 1 kart: aynı villa birden çok boşluğuyla birden çok kez listelenir. Sayılar AYRI villa sayısıdır.
 * - Boşluğun tamamı için villanın en az gece şartı aranmaz (rezervasyon formuyla aynı kural).
 * - Formun reddedeceği boşluk (fiyatı girilmemiş, kuru tanımsız, kurala uymayan) hiç gösterilmez.
 * - Canlı takvimden hesaplanır, kısa süre önbelleklenir; kesin karar yine teklif ve talep uçlarındadır.
 */
interface Gap {
  villaId: string;
  checkIn: CalendarDate;
  checkOut: CalendarDate;
  nights: number;
  /** Boşluğun başladığı ayın ilk günü. */
  month: CalendarDate;
  stay: NonNullable<SearchResultItem["stay"]>;
}
export interface ShortStayItem extends VillaCard {
  stay: Gap["stay"];
  checkIn: CalendarDate;
  checkOut: CalendarDate;
}

const PER_PAGE = 12;
const TTL = 120;

async function computeGaps(services: AdminServices): Promise<Gap[]> {
  const { db } = services;
  const ctx = await searchContext(services);
  const blockRows = await db
    .select({
      id: villaBlocks.id,
      villaId: villaBlocks.villaId,
      kind: villaBlocks.kind,
      period: villaBlocks.period,
    })
    .from(villaBlocks)
    .innerJoin(villas, eq(villas.id, villaBlocks.villaId))
    .where(and(villaVisible, sql`upper(${villaBlocks.period}) > ${ctx.today}::date`));
  const blocksOf = new Map<string, Block[]>();
  for (const b of blockRows) {
    const list = blocksOf.get(b.villaId) ?? [];
    list.push({ id: b.id, kind: b.kind, period: parseRange(b.period) });
    blocksOf.set(b.villaId, list);
  }
  const found = [...blocksOf].flatMap(([villaId, blocks]) =>
    findShortGaps(blocks, ctx.today).map((gap) => ({ villaId, blocks, gap })),
  );
  if (found.length === 0) return [];
  const rows = await db
    .select({ ...pricingColumns, minimumStayNights: villas.minimumStayNights })
    .from(villas)
    .where(inArray(villas.id, [...new Set(found.map((f) => f.villaId))]));
  const pricing = await villaPricingBatch(db, rows);
  const minOf = new Map(rows.map((r) => [r.id, r.minimumStayNights]));
  return found
    .flatMap(({ villaId, blocks, gap }): Gap[] => {
      const villaPricing = pricing.get(villaId);
      if (!villaPricing) return [];
      const e = evaluateSearchCandidate(
        {
          id: villaId,
          sortOrder: 0,
          maxGuests: null,
          bedrooms: null,
          minimumStayNights: minOf.get(villaId) ?? null,
          pricing: villaPricing,
          blocks,
        },
        { stay: gap.period, guests: null, bedrooms: null, priceMin: null, priceMax: null },
        ctx,
      );
      if (!e.match || !e.stayPrice) return [];
      const p = e.stayPrice;
      return [
        {
          villaId,
          checkIn: gap.period.start,
          checkOut: gap.period.end,
          nights: gap.nights,
          month: gap.month,
          stay: {
            nights: p.nights,
            accommodationMinor: p.accommodation.amount,
            cleaningMinor: p.cleaning.amount,
            totalMinor: p.total.amount,
            totalBeforeDiscountMinor: p.totalBeforeDiscount.amount,
            nightlyAverageMinor: p.nightlyAverage.amount,
          },
        },
      ];
    })
    .sort((a, b) => compareDates(a.checkIn, b.checkIn) || a.villaId.localeCompare(b.villaId));
}

/** Aylar bugünün ayından başlar; ufkun son (yarım) ayı yalnız boşluğu varsa gösterilir. */
function monthCounts(day: CalendarDate, gaps: readonly Gap[]) {
  const first = startOfMonth(day);
  return Array.from({ length: SHORT_GAP_HORIZON_MONTHS + 1 }, (_, i) => addMonths(first, i))
    .map((month) => ({
      month,
      nights: Array.from(
        { length: SHORT_GAP_MAX_NIGHTS - SHORT_GAP_MIN_NIGHTS + 1 },
        (_, i) => SHORT_GAP_MIN_NIGHTS + i,
      ).map((nights) => ({
        nights,
        villas: new Set(
          gaps.filter((g) => g.month === month && g.nights === nights).map((g) => g.villaId),
        ).size,
      })),
    }))
    .filter((m, i) => i < SHORT_GAP_HORIZON_MONTHS || m.nights.some((n) => n.villas > 0));
}

async function shortStays(services: AdminServices, locale: string, q: PublicShortStaysQuery) {
  const { db } = services;
  const day = today(services.now());
  const all = await cachedJson(
    services.redis,
    {
      name: "short-stays",
      tags: ["villas", "regions", "settings", "short-gaps"],
      params: day,
      ttlSeconds: TTL,
    },
    () => computeGaps(services),
  );
  const ids = [...new Set(all.map((g) => g.villaId))];
  const [regionList, typeList] = await Promise.all([
    regionsBySlugs(services, locale, q.region),
    typesBySlugs(services, locale, q.type),
  ]);
  const shown = ids.length
    ? await db
        .select({ id: villas.id, sortOrder: villas.sortOrder })
        .from(villas)
        .innerJoin(
          villaTranslations,
          and(eq(villaTranslations.villaId, villas.id), eq(villaTranslations.locale, locale)),
        )
        .where(
          and(
            villaVisible,
            inArray(villas.id, ids),
            ...regionTypeWhere(regionList, typeList),
            q.guests ? gte(villas.maxGuests, q.guests) : undefined,
          ),
        )
    : [];
  const order = new Map(shown.map((r) => [r.id, r.sortOrder]));
  const gaps = all
    .filter((g) => order.has(g.villaId))
    .sort(
      (a, b) =>
        compareDates(a.checkIn, b.checkIn) ||
        (order.get(a.villaId) ?? 0) - (order.get(b.villaId) ?? 0) ||
        a.villaId.localeCompare(b.villaId),
    );
  const thisMonth = startOfMonth(day);
  const monthNo = (d: CalendarDate) => Number(d.slice(5, 7));
  const month = q.month
    ? (Array.from({ length: 12 }, (_, i) => addMonths(thisMonth, i)).find(
        (m) => monthNo(m) === q.month,
      ) ?? null)
    : null;
  const list = gaps.filter(
    (g) => (!month || g.month === month) && (!q.nights || g.nights === q.nights),
  );
  const page = q.page;
  const slice = list.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const cardIds = [...new Set(slice.map((g) => g.villaId))];
  const cards = cardIds.length
    ? await villaCards(services, locale, inArray(villas.id, cardIds), { limit: cardIds.length })
    : [];
  const byId = new Map(cards.map((c) => [c.id, c]));
  return {
    asOf: day,
    months: monthCounts(day, gaps),
    items: slice.flatMap((g): ShortStayItem[] => {
      const card = byId.get(g.villaId);
      return card ? [{ ...card, stay: g.stay, checkIn: g.checkIn, checkOut: g.checkOut }] : [];
    }),
    total: list.length,
    page,
    perPage: PER_PAGE,
    applied: {
      month,
      nights: q.nights ?? null,
      region: regionList[0]?.slug ?? null,
      type: typeList[0]?.slug ?? null,
      guests: q.guests ?? null,
    },
  };
}

export function registerPublicShortStays(app: Hono<AppEnv>) {
  app.get("/short-stays/:locale", async (c) => {
    const services = c.get("services");
    const locale = param(LOCALE, c.req.param("locale"));
    await assertLocale(services.db, locale);
    const q = parseQuery(c, PublicShortStaysQuerySchema);
    // Süzgeçli istek (sınırsız birleşim) önbelleğe yazılmaz, hız sınırına tabidir.
    if (q.region.length || q.type.length || q.guests) {
      await consume(services.redis, searchPerIp(c.get("ip") ?? "unknown"));
      return c.json(await shortStays(services, locale, q));
    }
    return c.json(
      await cachedJson(
        services.redis,
        {
          name: "short-stays-list",
          tags: ["villas", "regions", "catalog", "settings", "short-gaps"],
          params: [locale, today(services.now()), q.month, q.nights, q.page].join(":"),
          ttlSeconds: 60,
        },
        () => shortStays(services, locale, q),
      ),
    );
  });
}
