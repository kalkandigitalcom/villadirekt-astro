/**
 * BEKLEYEN PUBLIC TALEBİN SÜRESİ (KRR-22, karar 2026-11-20).
 *
 * Ödemesi alınmamış, bekleyen ve PUBLIC kanaldan gelen talep, oluşturulmasından 48 saat sonra otomatik
 * olarak reddedilir; takvim bloğu aynı işlemde kalkar ve misafire bilgilendirme maili gider.
 * Admin talep bazında son tarihi uzatabilir (denetlenir). Admin kayıtları, onaylı ve ödemesi alınmış
 * talepler etkilenmez.
 */
export const PUBLIC_REQUEST_TTL_HOURS = 48;
/** Uzatmanın üst sınırı: bugünden en fazla 30 gün sonrası (unutulmuş süresiz blokları önler). */
export const MAX_EXPIRY_EXTENSION_DAYS = 30;

export function publicRequestExpiry(createdAt: Date): Date {
  return new Date(createdAt.getTime() + PUBLIC_REQUEST_TTL_HOURS * 3_600_000);
}

export interface ExpiryCandidate {
  readonly source: "public" | "admin";
  readonly status: "pending" | "confirmed" | "rejected" | "cancelled";
  readonly paidMinor: number;
  readonly expiresAt: Date | null;
}

/** Talep şu anda otomatik reddedilmeli mi? (İş bunu kilitli satırda TEKRAR sorar → idempotent.) */
export function isExpiredRequest(r: ExpiryCandidate, now: Date): boolean {
  return (
    r.source === "public" &&
    r.status === "pending" &&
    r.paidMinor === 0 &&
    r.expiresAt !== null &&
    r.expiresAt.getTime() <= now.getTime()
  );
}

export type ExtendRejection = "NOT_EXTENDABLE" | "NOT_LATER" | "IN_PAST" | "TOO_FAR";

/** Son tarihi uzatma: yalnız süresi işleyen talepte, mevcut tarihten sonraya, ≤ 30 gün ileri. */
export function planExpiryExtension(
  r: ExpiryCandidate,
  until: Date,
  now: Date,
): { ok: true } | { ok: false; reason: ExtendRejection } {
  if (r.source !== "public" || r.status !== "pending" || r.paidMinor !== 0 || r.expiresAt === null)
    return { ok: false, reason: "NOT_EXTENDABLE" };
  if (until.getTime() <= now.getTime()) return { ok: false, reason: "IN_PAST" };
  if (until.getTime() <= r.expiresAt.getTime()) return { ok: false, reason: "NOT_LATER" };
  if (until.getTime() > now.getTime() + MAX_EXPIRY_EXTENSION_DAYS * 86_400_000)
    return { ok: false, reason: "TOO_FAR" };
  return { ok: true };
}
