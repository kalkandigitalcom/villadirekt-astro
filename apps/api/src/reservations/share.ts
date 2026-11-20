import { reservationShareLinks } from "@villa/db/schema";
import type { Database } from "@villa/db";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { Tx } from "../http/db.ts";
import { randomToken, sha256Hex } from "../security/crypto.ts";

/**
 * REZERVASYON PAYLAŞIM BAĞLANTISI (misafirin "rezervasyon kontrol" / voucher sayfası).
 * Token yüksek entropili, yalnız bağlantıda (URL fragment'ı) bulunur; veritabanında SHA-256 hash'i saklanır.
 * Geçerlilik: çıkış gününden 3 gün sonrasına kadar (en az 1 gün).
 */
export const SHARE_LINK_GRACE_DAYS = 3;

export function shareLinkExpiry(checkOut: string, now: Date): Date {
  const end = new Date(`${checkOut}T21:00:00Z`); // İstanbul gece yarısı
  end.setUTCDate(end.getUTCDate() + SHARE_LINK_GRACE_DAYS);
  const min = new Date(now.getTime() + 86_400_000);
  return end > min ? end : min;
}

export async function createShareLink(
  db: Database | Tx,
  input: { reservationId: string; checkOut: string; actorId: string | null; now: Date },
): Promise<string> {
  const token = randomToken();
  await db.insert(reservationShareLinks).values({
    reservationId: input.reservationId,
    tokenHash: sha256Hex(token),
    createdByUserId: input.actorId,
    expiresAt: shareLinkExpiry(input.checkOut, input.now),
    createdAt: input.now,
  });
  return token;
}

/** Token → rezervasyon kimliği (geçerli, iptal edilmemiş bağlantı). Geçersizse null (ayrıntı verilmez). */
export async function resolveShareToken(
  db: Database | Tx,
  token: string,
  now: Date,
): Promise<string | null> {
  const [link] = await db
    .select({ reservationId: reservationShareLinks.reservationId })
    .from(reservationShareLinks)
    .where(
      and(
        eq(reservationShareLinks.tokenHash, sha256Hex(token)),
        isNull(reservationShareLinks.revokedAt),
        gt(reservationShareLinks.expiresAt, now),
      ),
    );
  return link?.reservationId ?? null;
}

export async function revokeShareLinks(db: Database | Tx, reservationId: string, now: Date) {
  return (
    await db
      .update(reservationShareLinks)
      .set({ revokedAt: now })
      .where(
        and(
          eq(reservationShareLinks.reservationId, reservationId),
          isNull(reservationShareLinks.revokedAt),
        ),
      )
      .returning({ id: reservationShareLinks.id })
  ).length;
}
