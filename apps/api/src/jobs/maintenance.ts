import { findShortGaps } from "@villa/domain";
import {
  auditEvents,
  jobRuns,
  kiraligimWebhookEvents,
  mailOutbox,
  reservationShareLinks,
  sessions,
  shortGaps,
  userTokens,
  villaBlocks,
  villaLicenseCheckRuns,
  villas,
} from "@villa/db/schema";
import { and, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { bumpCache } from "../http/cache.ts";
import { parseRange } from "../admin/villas-routes.ts";
import { today } from "../reservations/service.ts";
import type { JobDefinition, JobServices } from "./runner.ts";

/* ───────── Kısa boşluklar ───────── */

/**
 * Kısa boşluk önbelleği (2–6 gece, 6 ay ufuk). Her villa için tablo tek transaction'da yeniden kurulur
 * (sıfırdan hesap → idempotent). Yalnız yayındaki villalar.
 */
export async function refreshShortGaps(services: JobServices) {
  const { db, now } = services;
  const day = today(now());
  const active = await db
    .select({ id: villas.id })
    .from(villas)
    .where(and(eq(villas.isActive, true), isNull(villas.deletedAt)));
  let total = 0;
  await db.transaction(async (tx) => {
    // Pasif/silinmiş villaların kayıtları da temizlenir.
    await tx.delete(shortGaps).where(
      active.length
        ? sql`${shortGaps.villaId} NOT IN (${sql.join(
            active.map((a) => sql`${a.id}`),
            sql`, `,
          )})`
        : undefined,
    );
    for (const { id } of active) {
      const blocks = (
        await tx
          .select({ id: villaBlocks.id, kind: villaBlocks.kind, period: villaBlocks.period })
          .from(villaBlocks)
          .where(eq(villaBlocks.villaId, id))
      ).map((b) => ({ id: b.id, kind: b.kind, period: parseRange(b.period) }));
      const gaps = findShortGaps(blocks, day);
      await tx.delete(shortGaps).where(eq(shortGaps.villaId, id));
      if (gaps.length)
        await tx.insert(shortGaps).values(
          gaps.map((g) => ({
            villaId: id,
            period: `[${g.period.start},${g.period.end})`,
            nights: g.nights,
            month: g.month,
            computedAt: now(),
          })),
        );
      total += gaps.length;
    }
  });
  await bumpCache(services.redis, "short-gaps");
  return { villas: active.length, gaps: total };
}

/* ───────── Saklama süresi temizliği ───────── */

/** Saklama süreleri (gün). Değişiklik ürün/KVKK kararıdır; `docs/guvenlik-ve-deployment.md` ile aynı tutulur. */
export const RETENTION_DAYS = {
  auditEvents: 730,
  mailOutbox: 180,
  jobRuns: 180,
  webhookEvents: 30,
  sessions: 30,
  userTokens: 30,
  shareLinks: 90,
  licenseRuns: 365,
} as const;

export async function cleanup(services: JobServices) {
  const { db, now } = services;
  const ago = (days: number) => new Date(now().getTime() - days * 86_400_000);
  const count = (rows: unknown[]) => rows.length;
  const result: Record<string, number> = {};
  result["mailOutbox"] = count(
    await db
      .delete(mailOutbox)
      .where(
        and(
          lt(mailOutbox.createdAt, ago(RETENTION_DAYS.mailOutbox)),
          or(eq(mailOutbox.status, "sent"), eq(mailOutbox.status, "failed")),
        ),
      )
      .returning({ id: mailOutbox.id }),
  );
  result["jobRuns"] = count(
    await db
      .delete(jobRuns)
      .where(lt(jobRuns.startedAt, ago(RETENTION_DAYS.jobRuns)))
      .returning({ id: jobRuns.id }),
  );
  result["webhookEvents"] = count(
    await db
      .delete(kiraligimWebhookEvents)
      .where(lt(kiraligimWebhookEvents.receivedAt, ago(RETENTION_DAYS.webhookEvents)))
      .returning({ id: kiraligimWebhookEvents.eventId }),
  );
  result["sessions"] = count(
    await db
      .delete(sessions)
      .where(
        or(
          lt(sessions.expiresAt, ago(RETENTION_DAYS.sessions)),
          lt(sessions.revokedAt, ago(RETENTION_DAYS.sessions)),
        ),
      )
      .returning({ id: sessions.id }),
  );
  result["userTokens"] = count(
    await db
      .delete(userTokens)
      .where(
        or(
          lt(userTokens.expiresAt, ago(RETENTION_DAYS.userTokens)),
          and(isNotNull(userTokens.usedAt), lt(userTokens.usedAt, ago(RETENTION_DAYS.userTokens))),
        ),
      )
      .returning({ id: userTokens.id }),
  );
  result["shareLinks"] = count(
    await db
      .delete(reservationShareLinks)
      .where(lt(reservationShareLinks.expiresAt, ago(RETENTION_DAYS.shareLinks)))
      .returning({ id: reservationShareLinks.id }),
  );
  result["licenseRuns"] = count(
    await db
      .delete(villaLicenseCheckRuns)
      .where(
        and(
          lt(villaLicenseCheckRuns.createdAt, ago(RETENTION_DAYS.licenseRuns)),
          inArray(villaLicenseCheckRuns.status, ["completed", "aborted"]),
        ),
      )
      .returning({ id: villaLicenseCheckRuns.id }),
  );
  // Denetim kaydı ekleme-yalnızdır; yalnız bu iş, saklama bayrağıyla, süresi dolanları silebilir.
  result["auditEvents"] = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.audit_retention', 'on', true)`);
    return count(
      await tx
        .delete(auditEvents)
        .where(lt(auditEvents.createdAt, ago(RETENTION_DAYS.auditEvents)))
        .returning({ id: auditEvents.id }),
    );
  });
  return result;
}

export const shortGapsJob: JobDefinition = {
  name: "short-gaps",
  description: "Kısa boşluk (2–6 gece) önbelleğini yeniden hesaplar",
  schedule: "20 */2 * * *",
  run: refreshShortGaps,
};

export const cleanupJob: JobDefinition = {
  name: "cleanup",
  description: "Saklama süresi dolan kayıtları temizler (mail, iş geçmişi, oturum, token, denetim)",
  schedule: "40 1 * * *",
  run: cleanup,
};
