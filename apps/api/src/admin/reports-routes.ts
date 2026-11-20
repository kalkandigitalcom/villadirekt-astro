import { FinanceReportQuerySchema } from "@villa/contracts";
import { financeReport, maskName, type FinanceRow } from "@villa/domain";
import {
  contactMessages,
  jobRuns,
  mailOutbox,
  offerRequests,
  propertyOwners,
  reservations,
  villaLicenseStates,
  villas,
} from "@villa/db/schema";
import { and, count, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import type { Context } from "hono";
import type { AppEnv } from "../http/context.ts";
import { AppError } from "../http/errors.ts";
import { parseQuery } from "../http/validate.ts";
import { MAX_ATTEMPTS } from "../mail/outbox.ts";
import { today } from "../reservations/service.ts";
import { access, AdminRouter } from "./router.ts";
import { parseRange } from "./villas-routes.ts";

/**
 * PANEL ÖZETİ VE FİNANS RAPORU.
 * - Özet her bölümü YALNIZ ilgili izin varsa döner (izin yoksa alan `null`; arayüz kartı göstermez).
 * - Finans hesabı domain'de (`financeReport`, kuruş); burada yalnız veri okunur. CSV dışa aktarım aynı veriyle.
 * - Rapor kişisel veri içermez (misafir adı yok); villa iç adı ve sahip adı `finance.view` kapsamındadır.
 */
const has = (
  c: Context<AppEnv>,
  p: Parameters<AppEnv["Variables"]["auth"]["authz"]["permissions"]["has"]>[0],
) => c.get("auth").authz.permissions.has(p);

const MAX_RANGE_DAYS = 731;

async function financeRows(c: Context<AppEnv>, from: string, to: string, villaId?: string) {
  const { db } = c.get("services");
  if (to < from)
    throw new AppError("VALIDATION_FAILED", "Bitiş başlangıçtan önce olamaz.", [
      { path: "to", message: "Ters aralık" },
    ]);
  if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > MAX_RANGE_DAYS)
    throw new AppError("VALIDATION_FAILED", "Rapor aralığı en fazla 2 yıl olabilir.", [
      { path: "to", message: "Aralık çok uzun" },
    ]);
  const rows = await db
    .select({
      id: reservations.id,
      code: reservations.code,
      villaId: reservations.villaId,
      villaTitle: villas.realTitle,
      ownerName: sql<
        string | null
      >`nullif(concat_ws(' ', ${propertyOwners.firstName}, ${propertyOwners.lastName}), '')`,
      stay: reservations.stay,
      status: reservations.status,
      totalMinor: reservations.totalTryMinor,
      paidMinor: reservations.paidTryMinor,
      commissionMinor: reservations.commissionTryMinor,
      commissionRateBp: reservations.commissionRateBp,
      depositReceivedMinor: reservations.depositReceivedTryMinor,
      depositReturnedMinor: reservations.depositReturnedTryMinor,
      depositWithheldMinor: reservations.depositWithheldTryMinor,
    })
    .from(reservations)
    .innerJoin(villas, eq(villas.id, reservations.villaId))
    .leftJoin(propertyOwners, eq(propertyOwners.id, villas.ownerId))
    .where(
      and(
        sql`lower(${reservations.stay}) BETWEEN ${from}::date AND ${to}::date`,
        inArray(reservations.status, ["confirmed", "cancelled", "rejected"]),
        villaId ? eq(reservations.villaId, villaId) : undefined,
      ),
    )
    .orderBy(sql`lower(${reservations.stay})`);
  return rows.map((r) => {
    const stay = parseRange(r.stay);
    return {
      ...r,
      checkIn: stay.start,
      checkOut: stay.end,
      nights: Math.round((Date.parse(stay.end) - Date.parse(stay.start)) / 86_400_000),
    };
  });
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
      const [pending, expiringSoon, arrivalsToday, departuresToday, arrivalsWeek] =
        await Promise.all([
          db.select({ n: count() }).from(reservations).where(eq(reservations.status, "pending")),
          db
            .select({ n: count() })
            .from(reservations)
            .where(
              and(
                eq(reservations.status, "pending"),
                lte(reservations.expiresAt, new Date(now().getTime() + 12 * 3_600_000)),
              ),
            ),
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
        expiringWithin12h: n(expiringSoon),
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

    const financeSection = await section("finance.view", async () => {
      const monthStart = `${day.slice(0, 7)}-01`;
      const next = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 1))
        .toISOString()
        .slice(0, 10);
      const rows = await financeRows(
        c,
        monthStart,
        new Date(Date.parse(next) - 86_400_000).toISOString().slice(0, 10),
      );
      const outstanding = await db
        .select({
          n: sql<string>`coalesce(sum(greatest(${reservations.totalTryMinor} - ${reservations.paidTryMinor}, 0)), 0)`,
        })
        .from(reservations)
        .where(
          and(
            eq(reservations.status, "confirmed"),
            sql`upper(${reservations.stay}) >= ${day}::date`,
          ),
        );
      return {
        month: day.slice(0, 7),
        ...financeReport(rows as FinanceRow[]).totals,
        outstandingUpcomingMinor: Number(outstanding[0]?.n ?? 0),
      };
    });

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
          .where(eq(villaLicenseStates.reviewState, "needs_review")),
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
    const rows = await financeRows(c, q.from, q.to, q.villaId);
    const report = financeReport(rows as FinanceRow[]);
    const villasById = new Map(
      rows.map((r) => [r.villaId, { villaTitle: r.villaTitle, ownerName: r.ownerName }]),
    );
    return c.json({
      from: q.from,
      to: q.to,
      totals: report.totals,
      byMonth: Object.entries(report.byMonth)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, t]) => ({ month, ...t })),
      byVilla: Object.entries(report.byVilla).map(([villaId, t]) => ({
        villaId,
        ...villasById.get(villaId),
        ...t,
      })),
      reservations: rows.map(({ stay: _s, ...r }) => r),
    });
  });

  /** CSV (Excel uyumlu: UTF-8 BOM, noktalı virgül, formül enjeksiyonuna karşı kaçış). */
  r.on("GET", "/finance.csv", access.permission("finance.view"), async (c) => {
    const q = parseQuery(c, FinanceReportQuerySchema);
    const rows = await financeRows(c, q.from, q.to, q.villaId);
    const cell = (v: unknown) => {
      let s = v === null || v === undefined ? "" : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return `"${s.replaceAll('"', '""')}"`;
    };
    const money = (m: number | null) => (m === null ? "" : (m / 100).toFixed(2).replace(".", ","));
    const header = [
      "Kod",
      "Villa",
      "Sahip",
      "Giriş",
      "Çıkış",
      "Gece",
      "Durum",
      "Toplam",
      "Alınan",
      "Komisyon",
      "Açık bakiye",
    ];
    const lines = rows.map((r) =>
      [
        r.code,
        r.villaTitle,
        r.ownerName,
        r.checkIn,
        r.checkOut,
        r.nights,
        r.status,
        money(r.totalMinor),
        money(r.paidMinor),
        money(r.status === "confirmed" ? r.commissionMinor : 0),
        money(r.status === "confirmed" ? Math.max(r.totalMinor - r.paidMinor, 0) : 0),
      ]
        .map(cell)
        .join(";"),
    );
    const csv = "﻿" + [header.map(cell).join(";"), ...lines].join("\r\n");
    c.header("Content-Type", "text/csv; charset=utf-8");
    c.header("Content-Disposition", `attachment; filename="finans-${q.from}_${q.to}.csv"`);
    return c.body(csv);
  });

  return r;
}
