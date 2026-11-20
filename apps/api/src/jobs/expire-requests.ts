import { isExpiredRequest } from "@villa/domain";
import { reservations } from "@villa/db/schema";
import { and, asc, eq, isNotNull, lte, sql } from "drizzle-orm";
import { setStatusReason } from "../reservations/service.ts";
import { enqueueMail } from "../mail/outbox.ts";
import { auditEvents } from "@villa/db/schema";
import { bumpCache } from "../http/cache.ts";
import type { JobDefinition, JobServices } from "./runner.ts";

/**
 * KRR-22 — süresi dolan bekleyen public talepleri otomatik reddeder.
 *
 * Her talep KENDİ transaction'ında işlenir: satır kilitlenir (`FOR UPDATE SKIP LOCKED`), koşullar kilitli
 * satırda yeniden denetlenir (`isExpiredRequest`), durum "reddedildi" yapılır (takvim bloğu aynı işlemde
 * trigger ile kalkar), durum geçmişine gerekçe yazılır, misafire mail kuyruğa girer, denetim kaydı düşer.
 * Aynı talep ikinci kez işlenmez: reddedilmiş talep koşulu sağlamaz; eşzamanlı çalışan diğer kopya kilitli
 * satırı atlar. İşlem sırasında ödeme gelirse (defter satırı kilidi) talep reddedilmez.
 */
export const EXPIRY_REASON = "Ödeme süresi doldu (48 saat) — otomatik ret";
const BATCH = 100;

export async function expirePendingRequests(services: JobServices) {
  const { db, redis } = services;
  const now = services.now();
  const candidates = await db
    .select({ id: reservations.id })
    .from(reservations)
    .where(
      and(
        eq(reservations.status, "pending"),
        eq(reservations.source, "public"),
        eq(reservations.paidTryMinor, 0),
        isNotNull(reservations.expiresAt),
        lte(reservations.expiresAt, now),
      ),
    )
    .orderBy(asc(reservations.expiresAt))
    .limit(BATCH);
  let expired = 0;
  let skipped = 0;
  const villas = new Set<string>();
  for (const { id } of candidates) {
    const done = await db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(reservations)
        .where(eq(reservations.id, id))
        .for("update", { skipLocked: true });
      if (
        !row ||
        !isExpiredRequest(
          {
            source: row.source,
            status: row.status,
            paidMinor: row.paidTryMinor,
            expiresAt: row.expiresAt,
          },
          now,
        )
      )
        return null;
      await setStatusReason(tx, EXPIRY_REASON);
      await tx
        .update(reservations)
        .set({ status: "rejected", revision: sql`${reservations.revision} + 1` })
        .where(eq(reservations.id, id));
      if (row.email)
        await enqueueMail(tx, {
          template: "reservation.expired",
          to: row.email,
          locale: row.locale,
          entityType: "reservations",
          entityId: row.id,
        });
      await tx.insert(auditEvents).values({
        actorId: null,
        actorEmail: null,
        action: "reservation.expired",
        entityType: "reservations",
        entityId: row.id,
        entityTitle: row.code,
        before: { status: "pending", expiresAt: row.expiresAt?.toISOString() ?? null },
        after: { status: "rejected", reason: EXPIRY_REASON },
        ip: null,
        userAgent: null,
        route: "job expire-pending-requests",
      });
      return row.villaId;
    });
    if (done) {
      expired += 1;
      villas.add(done);
    } else skipped += 1;
  }
  if (villas.size > 0) await bumpCache(redis, ...[...villas].map((v) => `villa:${v}`));
  return { candidates: candidates.length, expired, skipped, more: candidates.length === BATCH };
}

export const expireRequestsJob: JobDefinition = {
  name: "expire-pending-requests",
  description: "48 saatte ödemesi alınmayan bekleyen public talepleri reddeder (KRR-22)",
  schedule: "*/10 * * * *",
  run: expirePendingRequests,
};
