import { sessions, users } from "@villa/db/schema";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { randomUUID } from "node:crypto";
import type { Database } from "@villa/db";
import { audit } from "../http/audit.ts";
import type { AppEnv } from "../http/context.ts";
import { single, type Tx } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { randomToken, sha256Hex } from "../security/crypto.ts";
import { loadAuthorization } from "./authorization.ts";

/**
 * OTURUMLAR
 * - Token: 256 bit rastgele; yalnız `__Host-` önekli, HttpOnly, Secure, SameSite=Strict çerezde.
 *   Veritabanında yalnız SHA-256 hash'i durur (sızıntıda oturum ele geçirilemez).
 * - Süreler: mutlak 12 saat (beni hatırla: 14 gün); hareketsizlik 2 saat (beni hatırla: 3 gün).
 * - Token 15 dakikada bir yenilenir. Yenilenen eski token 60 sn daha kabul edilir (aynı anda
 *   giden istekler için); sonra gelirse çalınmış sayılır ve oturum ailesinin tamamı kapatılır.
 * - Her istekte kullanıcının aktifliği ve yetki sürümü veritabanından okunur: pasife alma,
 *   şifre/2FA sıfırlama ve yetki değişikliği anında etkili olur.
 */
export const SESSION_POLICY = {
  absoluteMs: 12 * 3600_000,
  rememberAbsoluteMs: 14 * 24 * 3600_000,
  idleMs: 2 * 3600_000,
  rememberIdleMs: 3 * 24 * 3600_000,
  rotateAfterMs: 15 * 60_000,
  reuseGraceMs: 60_000,
  touchIntervalMs: 60_000,
} as const;

const COOKIE = "villa_session";

export function setSessionCookie(c: Context, token: string, expiresAt: Date, rememberMe: boolean) {
  setCookie(c, COOKIE, token, {
    prefix: "host",
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "Strict",
    ...(rememberMe ? { expires: expiresAt } : {}),
  });
}

export function clearSessionCookie(c: Context) {
  deleteCookie(c, COOKIE, { prefix: "host", path: "/", secure: true });
}

export function readSessionToken(c: Context): string | undefined {
  return getCookie(c, COOKIE, "host");
}

export async function createSession(
  tx: Tx,
  c: Context<AppEnv>,
  input: { userId: string; rememberMe: boolean; familyId?: string; expiresAt?: Date },
) {
  const now = c.get("services").now();
  const token = randomToken();
  const expiresAt =
    input.expiresAt ??
    new Date(
      now.getTime() +
        (input.rememberMe ? SESSION_POLICY.rememberAbsoluteMs : SESSION_POLICY.absoluteMs),
    );
  const row = single(
    await tx
      .insert(sessions)
      .values({
        userId: input.userId,
        familyId: input.familyId ?? randomUUID(),
        refreshTokenHash: sha256Hex(token),
        rememberMe: input.rememberMe,
        ip: c.get("ip"),
        userAgent: c.req.header("user-agent")?.slice(0, 300) ?? null,
        createdAt: now,
        lastUsedAt: now,
        expiresAt,
      })
      .returning({ id: sessions.id, familyId: sessions.familyId }),
  );
  setSessionCookie(c, token, expiresAt, input.rememberMe);
  return { id: row.id, familyId: row.familyId, expiresAt };
}

export async function revokeFamily(db: Database | Tx, familyId: string, at: Date) {
  await db
    .update(sessions)
    .set({ revokedAt: at })
    .where(and(eq(sessions.familyId, familyId), isNull(sessions.revokedAt)));
}

const unauthenticated = () => new AppError("UNAUTHENTICATED", "Oturum açmanız gerekiyor.");

/** Oturumu doğrular, gerekiyorsa token'ı yeniler, yetkileri yükler. Başarısızsa 401. */
export const requireSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  const services = c.get("services");
  const { db } = services;
  const token = readSessionToken(c);
  if (!token) throw unauthenticated();
  const now = services.now();

  const [row] = await db
    .select({
      id: sessions.id,
      familyId: sessions.familyId,
      createdAt: sessions.createdAt,
      lastUsedAt: sessions.lastUsedAt,
      expiresAt: sessions.expiresAt,
      revokedAt: sessions.revokedAt,
      replacedAt: sessions.replacedAt,
      rememberMe: sessions.rememberMe,
      userId: users.id,
      email: users.email,
      fullName: users.fullName,
      isActive: users.isActive,
      authzVersion: users.authzVersion,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.refreshTokenHash, sha256Hex(token)));

  const fail = () => {
    clearSessionCookie(c);
    return unauthenticated();
  };
  if (!row || row.revokedAt || !row.isActive || row.expiresAt <= now) throw fail();

  if (row.replacedAt) {
    if (now.getTime() - row.replacedAt.getTime() > SESSION_POLICY.reuseGraceMs) {
      await db.transaction(async (tx) => {
        await revokeFamily(tx, row.familyId, now);
        await audit(tx, c, {
          action: "auth.session.reuse_detected",
          entityType: "users",
          entityId: row.userId,
          entityTitle: row.email,
          after: { familyId: row.familyId },
        });
      });
      throw fail();
    }
  }

  const idleMs = row.rememberMe ? SESSION_POLICY.rememberIdleMs : SESSION_POLICY.idleMs;
  if (now.getTime() - row.lastUsedAt.getTime() > idleMs) {
    await db.update(sessions).set({ revokedAt: now }).where(eq(sessions.id, row.id));
    throw fail();
  }

  let sessionId = row.id;
  if (!row.replacedAt && now.getTime() - row.createdAt.getTime() > SESSION_POLICY.rotateAfterMs) {
    sessionId = await db.transaction(async (tx) => {
      const newId = randomUUID();
      const claimed = await tx
        .update(sessions)
        .set({ replacedBySessionId: newId, replacedAt: now })
        .where(and(eq(sessions.id, row.id), isNull(sessions.replacedBySessionId)))
        .returning({ id: sessions.id });
      if (claimed.length === 0) return row.id; // aynı anda başka bir istek yeniledi
      const token = randomToken();
      await tx.insert(sessions).values({
        id: newId,
        userId: row.userId,
        familyId: row.familyId,
        refreshTokenHash: sha256Hex(token),
        rememberMe: row.rememberMe,
        ip: c.get("ip"),
        userAgent: c.req.header("user-agent")?.slice(0, 300) ?? null,
        createdAt: now,
        lastUsedAt: now,
        expiresAt: row.expiresAt,
      });
      setSessionCookie(c, token, row.expiresAt, row.rememberMe);
      return newId;
    });
  } else if (now.getTime() - row.lastUsedAt.getTime() > SESSION_POLICY.touchIntervalMs) {
    await db.update(sessions).set({ lastUsedAt: now }).where(eq(sessions.id, row.id));
  }

  const authz = await loadAuthorization(services, row.userId, row.authzVersion);
  c.set("auth", {
    userId: row.userId,
    email: row.email,
    fullName: row.fullName,
    sessionId,
    familyId: row.familyId,
    rememberMe: row.rememberMe,
    authzVersion: row.authzVersion,
    authz,
  });
  await next();
};

/** Süresi dolmuş/iptal edilmiş oturum kayıtlarını temizler (zamanlanmış iş, Faz 6). */
export function purgeExpiredSessions(db: Database, olderThan: Date) {
  return db
    .delete(sessions)
    .where(sql`${sessions.expiresAt} < ${olderThan} OR ${sessions.revokedAt} < ${olderThan}`);
}
