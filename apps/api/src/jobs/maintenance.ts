import { findShortGaps } from "@villa/domain";
import {
  auditEvents,
  jobRuns,
  mailOutbox,
  mediaAssets,
  reservationShareLinks,
  sessions,
  sharedFavoriteLists,
  shortGaps,
  storageDeletions,
  userTokens,
  villaBlocks,
  villaLicenseCheckRuns,
  villas,
} from "@villa/db/schema";
import { and, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { bumpCache } from "../http/cache.ts";
import { UNREFERENCED_ASSET_SQL } from "../admin/assets.ts";
import { flushStorageDeletions } from "../admin/media-routes.ts";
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
  sessions: 30,
  userTokens: 30,
  shareLinks: 90,
  licenseRuns: 365,
  orphanAssets: 1,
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
  // Misafir favori paylaşımları: süresi dolan hemen silinir (geçici veri).
  result["favoriteLists"] = count(
    await db
      .delete(sharedFavoriteLists)
      .where(lt(sharedFavoriteLists.expiresAt, now()))
      .returning({ id: sharedFavoriteLists.id }),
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
  // Hiçbir kayda bağlanmamış site/içerik görselleri (yüklenip kullanılmamış, bırakılmış veya işlenememiş):
  // 1 gün beklenir (form henüz kaydedilmemiş olabilir). Dosyaları trigger ile silme kuyruğuna girer.
  result["orphanAssets"] = count(
    await db
      .delete(mediaAssets)
      .where(
        and(lt(mediaAssets.createdAt, ago(RETENTION_DAYS.orphanAssets)), UNREFERENCED_ASSET_SQL),
      )
      .returning({ id: mediaAssets.id }),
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
  // Depo silme kuyruğu: anında silme başarısız olduysa (depo geçici erişilemez) burada tekrar denenir (ADR 0012).
  const queuedBefore =
    (await db.select({ n: sql<number>`count(*)::int` }).from(storageDeletions))[0]?.n ?? 0;
  for (let i = 0; i < 10; i++) {
    await flushStorageDeletions(services, 500);
    const [left] = await db.select({ n: sql<number>`count(*)::int` }).from(storageDeletions);
    if ((left?.n ?? 0) === 0 || i === 9) {
      result["storageDeleted"] = queuedBefore - (left?.n ?? 0);
      result["storagePending"] = left?.n ?? 0;
      break;
    }
  }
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
