import { FinanceReportQuerySchema } from "@villa/contracts";
import {
  financeByVilla,
  financeKpis,
  financeRangeStart,
  financeTimeline,
  FINANCE_STATUSES,
  maskName,
} from "@villa/domain";
import {
  contactMessages,
  jobRuns,
  mailOutbox,
  offerRequests,
  reservations,
  villaLicenseStates,
  villas,
} from "@villa/db/schema";
import { and, count, desc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import type { Context } from "hono";
import type { AppEnv } from "../http/context.ts";
import { parseQuery } from "../http/validate.ts";
import { MAX_ATTEMPTS } from "../mail/outbox.ts";
import { today } from "../reservations/service.ts";
import { access, AdminRouter } from "./router.ts";
import { parseRange } from "./villas-routes.ts";

/**
 * PANEL ÖZETİ VE FİNANS RAPORU.
 * - Özet her bölümü YALNIZ ilgili izin varsa döner (izin yoksa alan `null`; arayüz kartı göstermez).
 * - Finans: eski sistemdeki dört gösterge (onaylı satış, onaylı komisyon, onaylı ve bekleyen sayısı) ve
 *   7 gün / 30 gün / 1 yıl / tümü aralığı. Kişisel veri içermez.
 */
const has = (
  c: Context<AppEnv>,
  p: Parameters<AppEnv["Variables"]["auth"]["authz"]["permissions"]["has"]>[0],
) => c.get("auth").authz.permissions.has(p);

type Range = "7d" | "30d" | "1y" | "all";

/** Aralığın bekleyen + onaylı rezervasyonları (oluşturulma tarihine göre). */
async function financeRows(c: Context<AppEnv>, since: Date | null, before?: Date) {
  return c
    .get("services")
    .db.select({
      status: reservations.status,
      totalMinor: reservations.totalTryMinor,
      commissionMinor: reservations.commissionTryMinor,
      villaId: reservations.villaId,
      createdAt: reservations.createdAt,
    })
    .from(reservations)
    .where(
      and(
        inArray(reservations.status, [...FINANCE_STATUSES]),
        since ? gte(reservations.createdAt, since) : undefined,
        before ? lt(reservations.createdAt, before) : undefined,
      ),
    );
}

/**
 * Finans göstergeleri (eski sistemle aynı): bekleyen + onaylı rezervasyonlar, oluşturulma tarihine göre aralık.
 * Satış ve komisyon yalnız onaylılardan (domain `financeKpis`).
 */
async function financeSnapshot(c: Context<AppEnv>, range: Range) {
  const rows = await financeRows(c, financeRangeStart(range, c.get("services").now()));
  return { range, ...financeKpis(rows) };
}

/** Finans sayfası: göstergeler + bekleyenlerin tutarı, bir önceki eşit dönem, zaman ve villa kırılımı. */
async function financeReport(c: Context<AppEnv>, range: Range) {
  const { db, now } = c.get("services");
  const at = now();
  const since = financeRangeStart(range, at);
  const rows = await financeRows(c, since);
  const previous = since
    ? financeKpis(await financeRows(c, financeRangeStart(range, since), since))
    : null;
  const byVilla = financeByVilla(rows);
  const titles = byVilla.length
    ? await db
        .select({
          id: villas.id,
          title: sql<
            string | null
          >`coalesce(${villas.realTitle}, (SELECT t.title FROM villa_translations t WHERE t.villa_id = "villas"."id" ORDER BY (t.locale = 'tr') DESC, t.locale LIMIT 1))`,
        })
        .from(villas)
        .where(
          inArray(
            villas.id,
            byVilla.map((v) => v.villaId),
          ),
        )
    : [];
  const titleOf = new Map(titles.map((t) => [t.id, t.title]));
  return {
    range,
    ...financeKpis(rows),
    pendingSalesMinor: rows
      .filter((r) => r.status === "pending")
      .reduce((n, r) => n + r.totalMinor, 0),
    previous: previous && {
      totalSalesMinor: previous.totalSalesMinor,
      totalCommissionMinor: previous.totalCommissionMinor,
      confirmedCount: previous.confirmedCount,
    },
    timeline: financeTimeline(rows, range, at),
    villas: byVilla.map((v) => ({ ...v, title: titleOf.get(v.villaId) ?? null })),
  };
}

export function reportsRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/reports");

  r.on("GET", "/dashboard", access.permission("dashboard.view"), async (c) => {
    const { db, now } = c.get("services");
    const day = today(now());
    const week = new Date(Date.parse(day) + 7 * 86_400_000).toISOString().slice(0, 10);
    const pii = has(c, "guests.view_pii");
    const section = async <T>(perm: Parameters<typeof has>[1], fn: () => Promise<T>) =>
      has(c, perm) ? fn() : null;
    const n = (rows: { n: number }[]) => rows[0]?.n ?? 0;

    const reservationsSection = await section("reservations.view", async () => {
      const [pending, arrivalsToday, departuresToday, arrivalsWeek] = await Promise.all([
        db.select({ n: count() }).from(reservations).where(eq(reservations.status, "pending")),
        db
          .select({ n: count() })
          .from(reservations)
          .where(
            and(
              eq(reservations.status, "confirmed"),
              sql`lower(${reservations.stay}) = ${day}::date`,
            ),
          ),
        db
          .select({ n: count() })
          .from(reservations)
          .where(
            and(
              eq(reservations.status, "confirmed"),
              sql`upper(${reservations.stay}) = ${day}::date`,
            ),
          ),
        db
          .select({ n: count() })
          .from(reservations)
          .where(
            and(
              eq(reservations.status, "confirmed"),
              sql`lower(${reservations.stay}) BETWEEN ${day}::date AND ${week}::date`,
            ),
          ),
      ]);
      const recent = await db
        .select({
          id: reservations.id,
          code: reservations.code,
          status: reservations.status,
          guestName: reservations.guestName,
          stay: reservations.stay,
          totalMinor: reservations.totalTryMinor,
          source: reservations.source,
          createdAt: reservations.createdAt,
        })
        .from(reservations)
        .orderBy(desc(reservations.createdAt))
        .limit(8);
      return {
        pending: n(pending),
        arrivalsToday: n(arrivalsToday),
        departuresToday: n(departuresToday),
        arrivalsNext7Days: n(arrivalsWeek),
        recent: recent.map(({ stay, guestName, ...x }) => {
          const p = parseRange(stay);
          return {
            ...x,
            guestName: pii ? guestName : maskName(guestName),
            checkIn: p.start,
            checkOut: p.end,
          };
        }),
      };
    });

    const financeSection = await section("finance.view", async () => financeSnapshot(c, "30d"));

    const systemSection = await section("system.view", async () => {
      const [failedMail, pendingMail] = await Promise.all([
        db
          .select({ n: count() })
          .from(mailOutbox)
          .where(and(eq(mailOutbox.status, "failed"), gte(mailOutbox.attempts, MAX_ATTEMPTS))),
        db
          .select({ n: count() })
          .from(mailOutbox)
          .where(inArray(mailOutbox.status, ["pending", "failed", "sending"])),
      ]);
      const failedJobs = await db.execute(sql`
        SELECT count(*)::int AS n FROM (
          SELECT DISTINCT ON (job) job, status FROM job_runs ORDER BY job, started_at DESC
        ) last WHERE status = 'failed'`);
      return {
        mailFailedPermanently: n(failedMail),
        mailQueued: n(pendingMail),
        jobsFailing: (failedJobs as unknown as { n: number }[])[0]?.n ?? 0,
        lastJobRunAt:
          (
            await db
              .select({ at: jobRuns.startedAt })
              .from(jobRuns)
              .orderBy(desc(jobRuns.startedAt))
              .limit(1)
          )[0]?.at ?? null,
      };
    });

    const complianceSection = await section("integrations.view", async () => ({
      licensesNeedingReview: n(
        await db
          .select({ n: count() })
          .from(villaLicenseStates)
          .innerJoin(villas, eq(villas.id, villaLicenseStates.villaId))
          .where(and(eq(villaLicenseStates.reviewState, "needs_review"), isNull(villas.deletedAt))),
      ),
    }));

    const inquiriesSection = await section("inquiries.view", async () => ({
      pendingOffers: n(
        await db
          .select({ n: count() })
          .from(offerRequests)
          .where(eq(offerRequests.status, "pending")),
      ),
      unreadMessages: n(
        await db
          .select({ n: count() })
          .from(contactMessages)
          .where(and(eq(contactMessages.isRead, false), isNull(contactMessages.archivedAt))),
      ),
    }));

    const villasSection = await section("villas.view", async () => {
      const rows = await db
        .select({ active: villas.isActive, n: count() })
        .from(villas)
        .where(isNull(villas.deletedAt))
        .groupBy(villas.isActive);
      return {
        published: rows.find((x) => x.active)?.n ?? 0,
        draft: rows.find((x) => !x.active)?.n ?? 0,
      };
    });

    return c.json({
      today: day,
      reservations: reservationsSection,
      finance: financeSection,
      system: systemSection,
      compliance: complianceSection,
      inquiries: inquiriesSection,
      villas: villasSection,
    });
  });

  r.on("GET", "/finance", access.permission("finance.view"), async (c) => {
    const q = parseQuery(c, FinanceReportQuerySchema);
    return c.json(await financeReport(c, q.range));
  });

  return r;
}
