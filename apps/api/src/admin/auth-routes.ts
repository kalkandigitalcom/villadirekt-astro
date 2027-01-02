import {
  LoginRequestSchema,
  PasswordChangeRequestSchema,
  PasswordResetRequestSchema,
  ProfileUpdateRequestSchema,
  RecoveryCodesRegenerateRequestSchema,
  TokenPasswordRequestSchema,
  TotpEnableRequestSchema,
  TotpVerifyRequestSchema,
  type LoginResponse,
  type Me,
  type SessionInfo,
} from "@villa/contracts";
import { sessions, siteSettings, totpRecoveryCodes, userTokens, users } from "@villa/db/schema";
import { and, desc, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import type { Context } from "hono";
import {
  computeAuthorization,
  coversAuthorization,
  loadAuthorization,
} from "../auth/authorization.ts";
import {
  endChallenge,
  failChallenge,
  readChallenge,
  saveChallenge,
  startChallenge,
} from "../auth/challenge.ts";
import { enqueueAuthMail } from "../auth/mail.ts";
import { consume, LIMITS, RateLimited } from "../auth/rate-limit.ts";
import { clearSessionCookie, createSession, revokeFamily } from "../auth/sessions.ts";
import { audit } from "../http/audit.ts";
import type { AppEnv, AuthContext } from "../http/context.ts";
import { single, withActor, type Tx } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { parseBody, uuidParam } from "../http/validate.ts";
import {
  generateRecoveryCode,
  normalizeRecoveryCode,
  RECOVERY_CODE_COUNT,
  randomToken,
  sha256Hex,
} from "../security/crypto.ts";
import {
  burnPasswordCheck,
  checkPasswordPolicy,
  hashPassword,
  needsRehash,
  PASSWORD_ISSUE_MESSAGES,
  verifyPassword,
} from "../security/password.ts";
import { base32Encode, generateTotpSecret, otpauthUri, verifyTotp } from "../security/totp.ts";
import { assetViews } from "./assets.ts";
import { paidFeaturesFor } from "./paid-features.ts";
import { access, AdminRouter } from "./router.ts";

export const ACCOUNT_POLICY = {
  /** Art arda bu kadar hatalı şifrede hesap geçici kilitlenir (hız sınırına ek, kalıcı katman). */
  maxFailedLogins: 10,
  loginLockMs: 30 * 60_000,
  maxFailedTotp: 5,
  totpLockMs: 15 * 60_000,
  inviteTtlMs: 72 * 3600_000,
  resetTtlMs: 60 * 60_000,
} as const;

const invalidCredentials = () => new AppError("UNAUTHENTICATED", "E-posta veya şifre hatalı.");
const invalidCode = () => new AppError("UNAUTHENTICATED", "Doğrulama kodu hatalı.");
const invalidLink = () =>
  new AppError("VALIDATION_FAILED", "Bağlantı geçersiz veya süresi dolmuş. Yeni bağlantı isteyin.");

/**
 * Panelin beklediği TAM kullanıcı bilgisi. Giriş, profil ve `/me` aynı cevabı verir: eksik alan, menüde ücretli
 * özelliğin sayfa yenilenene kadar görünmemesine yol açar.
 */
async function fullMe(
  c: Context<AppEnv>,
  user: Parameters<typeof meOf>[0],
  authz: Parameters<typeof meOf>[1],
  authzVersion: number,
): Promise<Me> {
  const services = c.get("services");
  return {
    ...meOf(user, authz, authzVersion),
    siteUrl: services.integrations.publicSiteOrigin,
    mapSatelliteKey: services.integrations.mapSatelliteKey ?? null,
    photoReader: Boolean(services.integrations.geminiKey),
    ...(await paidFeaturesFor(services, authz)),
  };
}

export function meOf(
  user: { id: string; email: string; fullName: string },
  authz: AuthContext["authz"],
  authzVersion: number,
): Me {
  return {
    user: { id: user.id, email: user.email, fullName: user.fullName },
    isSuperAdmin: authz.isSuperAdmin,
    permissions: [...authz.permissions].sort(),
    authzVersion,
  };
}

function assertPasswordPolicy(password: string, email: string) {
  const issues = checkPasswordPolicy(password, { email });
  if (issues.length > 0)
    throw new AppError(
      "VALIDATION_FAILED",
      "Şifre gereksinimleri karşılanmıyor.",
      issues.map((i) => ({ path: "newPassword", message: PASSWORD_ISSUE_MESSAGES[i] })),
    );
}

async function freshRecoveryCodes(tx: Tx, userId: string): Promise<string[]> {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, generateRecoveryCode);
  await tx.delete(totpRecoveryCodes).where(eq(totpRecoveryCodes.userId, userId));
  await tx
    .insert(totpRecoveryCodes)
    .values(codes.map((code) => ({ userId, codeHash: sha256Hex(normalizeRecoveryCode(code)) })));
  return codes;
}

/** TOTP adımını atomik olarak tüketir: aynı kod iki kez (eşzamanlı bile) kabul edilmez. */
async function consumeTotpStep(tx: Tx, userId: string, step: number): Promise<boolean> {
  const rows = await tx
    .update(users)
    .set({ totpLastUsedStep: step, totpFailedAttempts: 0, totpLockedUntil: null })
    .where(
      and(
        eq(users.id, userId),
        or(isNull(users.totpLastUsedStep), lt(users.totpLastUsedStep, step)),
      ),
    )
    .returning({ id: users.id });
  return rows.length === 1;
}

async function recordTotpFailure(c: Context<AppEnv>, userId: string) {
  const { db, now } = c.get("services");
  const at = now();
  await db
    .update(users)
    .set({
      totpFailedAttempts: sql`${users.totpFailedAttempts} + 1`,
      totpLockedUntil: sql`CASE WHEN ${users.totpFailedAttempts} + 1 >= ${ACCOUNT_POLICY.maxFailedTotp}
        THEN ${new Date(at.getTime() + ACCOUNT_POLICY.totpLockMs).toISOString()}::timestamptz ELSE NULL END`,
    })
    .where(eq(users.id, userId));
  await audit(db, c, { action: "auth.totp.failed", entityType: "users", entityId: userId });
}

function lockedUntil(until: Date | null, now: Date): RateLimited | null {
  if (!until || until <= now) return null;
  return new RateLimited(Math.ceil((until.getTime() - now.getTime()) / 1000));
}

async function finishLogin(
  c: Context<AppEnv>,
  tx: Tx,
  user: { id: string; email: string; fullName: string },
  rememberMe: boolean,
  method: string,
) {
  const services = c.get("services");
  await tx
    .update(users)
    .set({ lastLoginAt: services.now(), failedLoginAttempts: 0, lockedUntil: null })
    .where(eq(users.id, user.id));
  await createSession(tx, c, { userId: user.id, rememberMe });
  await audit(tx, c, {
    action: "auth.login.success",
    actorId: user.id,
    entityType: "users",
    entityId: user.id,
    entityTitle: user.email,
    after: { method, rememberMe },
  });
}

async function currentMe(c: Context<AppEnv>, userId: string): Promise<Me> {
  const services = c.get("services");
  const user = single(
    await services.db
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        authzVersion: users.authzVersion,
      })
      .from(users)
      .where(eq(users.id, userId)),
  );
  const authz = await loadAuthorization(services, userId, user.authzVersion);
  return fullMe(c, user, authz, user.authzVersion);
}

/** Tek kullanımlık bağlantı ile şifre belirleme (davet kabulü, şifre sıfırlama). */
async function setPasswordWithToken(c: Context<AppEnv>, purpose: "invite" | "password_reset") {
  const services = c.get("services");
  await consume(services.redis, LIMITS.tokenPerIp(c.get("ip") ?? "unknown"));
  const { token, newPassword } = await parseBody(c, TokenPasswordRequestSchema);
  const now = services.now();
  const [row] = await services.db
    .select({
      id: userTokens.id,
      userId: users.id,
      email: users.email,
      createdBy: userTokens.createdByUserId,
    })
    .from(userTokens)
    .innerJoin(users, eq(users.id, userTokens.userId))
    .where(
      and(
        eq(userTokens.tokenHash, sha256Hex(token)),
        eq(userTokens.purpose, purpose),
        isNull(userTokens.usedAt),
        gt(userTokens.expiresAt, now),
        eq(users.isActive, true),
      ),
    );
  if (!row) throw invalidLink();
  // Daveti yapan bağlantıyı görmüştür. Hesaba sonradan onunkini aşan yetki verildiyse (veya daveti yapan
  // pasife alındıysa) o bağlantıyla hesap açılamaz; yetkili biri yeni davet oluşturur.
  if (purpose === "invite" && row.createdBy) {
    const [inviter] = await services.db
      .select({ isActive: users.isActive })
      .from(users)
      .where(eq(users.id, row.createdBy));
    const actor = await computeAuthorization(
      services.db,
      row.createdBy,
      inviter?.isActive ?? false,
      now,
    );
    const target = await computeAuthorization(services.db, row.userId, true, now);
    if (!coversAuthorization(actor.authz, target.authz)) throw invalidLink();
  }
  assertPasswordPolicy(newPassword, row.email);
  const passwordHash = await hashPassword(newPassword);

  await withActor(services.db, row.userId, async (tx) => {
    const used = await tx
      .update(userTokens)
      .set({ usedAt: now })
      .where(and(eq(userTokens.id, row.id), isNull(userTokens.usedAt)))
      .returning({ id: userTokens.id });
    if (used.length === 0) throw invalidLink();
    await tx
      .update(users)
      .set({ passwordHash, passwordChangedAt: now, failedLoginAttempts: 0, lockedUntil: null })
      .where(eq(users.id, row.userId));
    await audit(tx, c, {
      action: purpose === "invite" ? "auth.invite.accepted" : "auth.password_reset.completed",
      actorId: row.userId,
      entityType: "users",
      entityId: row.userId,
      entityTitle: row.email,
    });
  });
  return c.body(null, 204);
}

export function authRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/auth");

  /**
   * Panel markası (giriş ekranı dahil; oturum gerekmez): ayarlardan yüklenen panel logosu ve sekme simgesi.
   * Yalnız herkese açık görsel adresleri döner; yüklenmemişse null (panel varsayılan yazı/simgeyi kullanır).
   */
  r.on("GET", "/branding", access.public, async (c) => {
    const services = c.get("services");
    const [s] = await services.db
      .select({
        logo: siteSettings.adminLogoAssetId,
        logoLight: siteSettings.adminLogoLightAssetId,
        icon: siteSettings.adminIconAssetId,
      })
      .from(siteSettings);
    const views = await assetViews(services, [s?.logo, s?.logoLight, s?.icon]);
    const ready = (id: string | null | undefined) => {
      const v = id ? views.get(id) : undefined;
      return v && v.status === "ready" && v.url ? v : null;
    };
    const logoOf = (id: string | null | undefined) => {
      const v = ready(id);
      return v ? { url: v.url, width: v.width, height: v.height } : null;
    };
    const icon = ready(s?.icon);
    c.header("Cache-Control", "no-cache");
    return c.json({
      logo: logoOf(s?.logo),
      logoLight: logoOf(s?.logoLight),
      icons: icon ? icon.variants.map((v) => ({ size: v.width, url: v.url })) : [],
    });
  });

  /* ─── 1. adım: şifre ─── */
  r.on("POST", "/login", access.public, async (c) => {
    const services = c.get("services");
    const { db, redis } = services;
    const { email, password, rememberMe } = await parseBody(c, LoginRequestSchema);
    await consume(redis, LIMITS.loginPerIp(c.get("ip") ?? "unknown"));
    await consume(redis, LIMITS.loginPerEmail(email));
    const now = services.now();

    const [user] = await db
      .select({
        id: users.id,
        email: users.email,
        isActive: users.isActive,
        passwordHash: users.passwordHash,
        failedLoginAttempts: users.failedLoginAttempts,
        lockedUntil: users.lockedUntil,
        totpEnabledAt: users.totpEnabledAt,
        totpLockedUntil: users.totpLockedUntil,
      })
      .from(users)
      .where(eq(users.email, email));

    const fail = async (reason: string) => {
      await audit(db, c, {
        action: "auth.login.failed",
        entityType: "users",
        ...(user ? { entityId: user.id } : {}),
        entityTitle: email,
        after: { reason },
      });
      return invalidCredentials();
    };

    if (!user || !user.passwordHash || !user.isActive) {
      await burnPasswordCheck(password);
      throw await fail(!user ? "unknown_email" : !user.isActive ? "inactive" : "no_password");
    }
    const locked = lockedUntil(user.lockedUntil, now);
    if (locked) {
      await burnPasswordCheck(password);
      await fail("locked");
      throw locked;
    }
    if (!(await verifyPassword(password, user.passwordHash))) {
      const attempts = user.failedLoginAttempts + 1;
      await db
        .update(users)
        .set({
          failedLoginAttempts: attempts,
          lockedUntil:
            attempts >= ACCOUNT_POLICY.maxFailedLogins
              ? new Date(now.getTime() + ACCOUNT_POLICY.loginLockMs)
              : null,
        })
        .where(eq(users.id, user.id));
      throw await fail("wrong_password");
    }

    if (needsRehash(user.passwordHash)) {
      const upgraded = await hashPassword(password);
      await withActor(db, user.id, (tx) =>
        tx.update(users).set({ passwordHash: upgraded }).where(eq(users.id, user.id)),
      );
    }
    await db
      .update(users)
      .set({ failedLoginAttempts: 0, lockedUntil: null })
      .where(eq(users.id, user.id));

    const next: LoginResponse["next"] = user.totpEnabledAt ? "totp" : "totp_setup";
    if (next === "totp") {
      const totpLocked = lockedUntil(user.totpLockedUntil, now);
      if (totpLocked) throw totpLocked;
    }
    await startChallenge(c, { userId: user.id, purpose: next, rememberMe, attempts: 0 });
    return c.json<LoginResponse>({ next });
  });

  /* ─── 2a. adım: 2FA kodu veya kurtarma kodu ─── */
  r.on("POST", "/totp/verify", access.public, async (c) => {
    const services = c.get("services");
    const { db, cipher } = services;
    const { token, challenge } = await readChallenge(c, "totp");
    const input = await parseBody(c, TotpVerifyRequestSchema);
    const now = services.now();

    const [user] = await db
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        isActive: users.isActive,
        totpSecret: users.totpSecret,
        totpEnabledAt: users.totpEnabledAt,
        totpLastUsedStep: users.totpLastUsedStep,
        totpLockedUntil: users.totpLockedUntil,
      })
      .from(users)
      .where(eq(users.id, challenge.userId));
    const totpSecret = user?.totpSecret;
    if (!user || !user.isActive || !totpSecret || !user.totpEnabledAt) {
      await endChallenge(c, token);
      throw invalidCredentials();
    }
    const locked = lockedUntil(user.totpLockedUntil, now);
    if (locked) {
      await endChallenge(c, token);
      throw locked;
    }

    let remainingRecoveryCodes: number | undefined;
    const ok = await db.transaction(async (tx) => {
      if ("code" in input) {
        const step = verifyTotp(
          cipher.decrypt(totpSecret),
          input.code,
          now.getTime(),
          user.totpLastUsedStep,
        );
        if (step === null || !(await consumeTotpStep(tx, user.id, step))) return false;
      } else {
        const used = await tx
          .update(totpRecoveryCodes)
          .set({ usedAt: now })
          .where(
            and(
              eq(totpRecoveryCodes.userId, user.id),
              eq(totpRecoveryCodes.codeHash, sha256Hex(normalizeRecoveryCode(input.recoveryCode))),
              isNull(totpRecoveryCodes.usedAt),
            ),
          )
          .returning({ id: totpRecoveryCodes.id });
        if (used.length === 0) return false;
        remainingRecoveryCodes = single(
          await tx
            .select({ n: sql<number>`count(*)::int` })
            .from(totpRecoveryCodes)
            .where(and(eq(totpRecoveryCodes.userId, user.id), isNull(totpRecoveryCodes.usedAt))),
        ).n;
        await audit(tx, c, {
          action: "auth.recovery_code.used",
          actorId: user.id,
          entityType: "users",
          entityId: user.id,
          after: { remaining: remainingRecoveryCodes },
        });
      }
      await finishLogin(
        c,
        tx,
        user,
        challenge.rememberMe,
        "code" in input ? "totp" : "recovery_code",
      );
      return true;
    });

    if (!ok) {
      await recordTotpFailure(c, user.id);
      await failChallenge(c, token, challenge);
      throw invalidCode();
    }
    await endChallenge(c, token);
    const me = await currentMe(c, user.id);
    return c.json(remainingRecoveryCodes === undefined ? { me } : { me, remainingRecoveryCodes });
  });

  /* ─── 2b. adım: 2FA kurulumu (2FA zorunlu; kurulmadan oturum açılmaz) ─── */
  r.on("POST", "/totp/setup", access.public, async (c) => {
    const { cipher, totpIssuer, db } = c.get("services");
    const { token, challenge } = await readChallenge(c, "totp_setup");
    const [user] = await db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, challenge.userId));
    if (!user) throw invalidCredentials();
    const secret = generateTotpSecret();
    await saveChallenge(c, token, {
      ...challenge,
      pendingSecret: cipher.encrypt(secret).toString("base64"),
    });
    return c.json({
      secret: base32Encode(secret),
      otpauthUri: otpauthUri(secret, user.email, totpIssuer),
    });
  });

  r.on("POST", "/totp/enable", access.public, async (c) => {
    const services = c.get("services");
    const { db, cipher, redis } = services;
    const { token, challenge } = await readChallenge(c, "totp_setup");
    const { code } = await parseBody(c, TotpEnableRequestSchema);
    await consume(redis, LIMITS.totpSetupPerUser(challenge.userId));
    if (!challenge.pendingSecret)
      throw new AppError("VALIDATION_FAILED", "Önce 2FA kurulumunu başlatın.");
    const encrypted = Buffer.from(challenge.pendingSecret, "base64");
    const now = services.now();
    const step = verifyTotp(cipher.decrypt(encrypted), code, now.getTime(), null);
    if (step === null) {
      await failChallenge(c, token, challenge);
      throw invalidCode();
    }

    const [user] = await db
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        isActive: users.isActive,
      })
      .from(users)
      .where(eq(users.id, challenge.userId));
    if (!user?.isActive) {
      await endChallenge(c, token);
      throw invalidCredentials();
    }
    const recoveryCodes = await withActor(db, user.id, async (tx) => {
      await tx
        .update(users)
        .set({
          totpSecret: encrypted,
          totpEnabledAt: now,
          totpLastUsedStep: step,
          totpFailedAttempts: 0,
          totpLockedUntil: null,
        })
        .where(eq(users.id, user.id));
      const codes = await freshRecoveryCodes(tx, user.id);
      await audit(tx, c, {
        action: "auth.totp.enabled",
        actorId: user.id,
        entityType: "users",
        entityId: user.id,
        entityTitle: user.email,
      });
      await finishLogin(c, tx, user, challenge.rememberMe, "totp_setup");
      return codes;
    });
    await endChallenge(c, token);
    return c.json({ me: await currentMe(c, user.id), recoveryCodes });
  });

  r.on("POST", "/logout", access.session, async (c) => {
    const { db, now } = c.get("services");
    const auth = c.get("auth");
    await db.transaction(async (tx) => {
      await revokeFamily(tx, auth.familyId, now());
      await audit(tx, c, {
        action: "auth.logout",
        actorId: auth.userId,
        entityType: "users",
        entityId: auth.userId,
      });
    });
    clearSessionCookie(c);
    return c.body(null, 204);
  });

  /* ─── Şifremi unuttum (yanıt her durumda aynı: e-postanın kayıtlı olup olmadığı anlaşılmaz) ─── */
  r.on("POST", "/password-reset/request", access.public, async (c) => {
    const services = c.get("services");
    const { db, redis } = services;
    const { email } = await parseBody(c, PasswordResetRequestSchema);
    await consume(redis, LIMITS.resetPerIp(c.get("ip") ?? "unknown"));
    await consume(redis, LIMITS.resetPerEmail(email));
    const now = services.now();
    const [user] = await db
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        isActive: users.isActive,
        isSuperAdmin: sql<boolean>`user_has_super_admin_role(${users.id})`,
      })
      .from(users)
      .where(eq(users.email, email));

    if (user?.isActive) {
      await withActor(db, user.id, async (tx) => {
        if (user.isSuperAdmin) {
          // KRR-20: Super Admin şifresini yalnız başka bir Super Admin sıfırlatabilir.
          await enqueueAuthMail(tx, {
            template: "auth.password_reset_super_admin_denied",
            to: user.email,
            userId: user.id,
            payload: { fullName: user.fullName },
          });
        } else {
          await tx
            .update(userTokens)
            .set({ usedAt: now })
            .where(
              and(
                eq(userTokens.userId, user.id),
                eq(userTokens.purpose, "password_reset"),
                isNull(userTokens.usedAt),
              ),
            );
          const token = randomToken();
          const expiresAt = new Date(now.getTime() + ACCOUNT_POLICY.resetTtlMs);
          await tx.insert(userTokens).values({
            userId: user.id,
            purpose: "password_reset",
            tokenHash: sha256Hex(token),
            expiresAt,
            createdAt: now,
          });
          await enqueueAuthMail(tx, {
            template: "auth.password_reset",
            to: user.email,
            userId: user.id,
            payload: {
              fullName: user.fullName,
              link: `${services.adminOrigin}/sifre-sifirla#${token}`,
              expiresAt: expiresAt.toISOString(),
            },
          });
        }
        await audit(tx, c, {
          action: "auth.password_reset.requested",
          entityType: "users",
          entityId: user.id,
          entityTitle: user.email,
          after: { superAdmin: user.isSuperAdmin },
        });
      });
    }
    return c.body(null, 202);
  });

  r.on("POST", "/password-reset/confirm", access.public, (c) =>
    setPasswordWithToken(c, "password_reset"),
  );
  r.on("POST", "/invite/accept", access.public, (c) => setPasswordWithToken(c, "invite"));

  return r;
}

/* ───────────── Kendi hesabı ───────────── */
export function meRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/me");

  r.on("GET", "/", access.session, async (c) => {
    const auth = c.get("auth");
    return c.json(
      await fullMe(
        c,
        { id: auth.userId, email: auth.email, fullName: auth.fullName },
        auth.authz,
        auth.authzVersion,
      ),
    );
  });

  r.on("PATCH", "/", access.session, async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const { fullName } = await parseBody(c, ProfileUpdateRequestSchema);
    await withActor(db, auth.userId, (tx) =>
      tx.update(users).set({ fullName }).where(eq(users.id, auth.userId)),
    );
    return c.json(await currentMe(c, auth.userId));
  });

  r.on("POST", "/password", access.session, async (c) => {
    const services = c.get("services");
    const auth = c.get("auth");
    await consume(services.redis, LIMITS.passwordChange(auth.userId));
    const { currentPassword, newPassword } = await parseBody(c, PasswordChangeRequestSchema);
    const [user] = await services.db
      .select({ passwordHash: users.passwordHash, email: users.email, fullName: users.fullName })
      .from(users)
      .where(eq(users.id, auth.userId));
    if (!user?.passwordHash || !(await verifyPassword(currentPassword, user.passwordHash)))
      throw new AppError("VALIDATION_FAILED", "Mevcut şifre hatalı.", [
        { path: "currentPassword", message: "Mevcut şifre hatalı." },
      ]);
    assertPasswordPolicy(newPassword, user.email);
    if (await verifyPassword(newPassword, user.passwordHash))
      throw new AppError("VALIDATION_FAILED", "Yeni şifre eskisiyle aynı olamaz.", [
        { path: "newPassword", message: "Yeni şifre eskisiyle aynı olamaz." },
      ]);
    const passwordHash = await hashPassword(newPassword);
    const now = services.now();
    await withActor(services.db, auth.userId, async (tx) => {
      // Trigger tüm oturumları kapatır; bu cihaz için yeni oturum açılır.
      await tx
        .update(users)
        .set({ passwordHash, passwordChangedAt: now })
        .where(eq(users.id, auth.userId));
      await createSession(tx, c, { userId: auth.userId, rememberMe: auth.rememberMe });
      await enqueueAuthMail(tx, {
        template: "auth.password_changed",
        to: user.email,
        userId: auth.userId,
        payload: { fullName: user.fullName, at: now.toISOString() },
      });
      await audit(tx, c, {
        action: "auth.password.changed",
        actorId: auth.userId,
        entityType: "users",
        entityId: auth.userId,
      });
    });
    return c.body(null, 204);
  });

  r.on("GET", "/sessions", access.session, async (c) => {
    const { db, now } = c.get("services");
    const auth = c.get("auth");
    const rows = await db
      .select()
      .from(sessions)
      .where(
        and(
          eq(sessions.userId, auth.userId),
          isNull(sessions.revokedAt),
          isNull(sessions.replacedBySessionId),
          gt(sessions.expiresAt, now()),
        ),
      )
      .orderBy(desc(sessions.lastUsedAt));
    return c.json(
      rows.map((s): SessionInfo => ({
        id: s.id,
        current: s.familyId === auth.familyId,
        createdAt: s.createdAt.toISOString(),
        lastUsedAt: s.lastUsedAt.toISOString(),
        expiresAt: s.expiresAt.toISOString(),
        ip: s.ip,
        userAgent: s.userAgent,
      })),
    );
  });

  r.on("DELETE", "/sessions/:id", access.session, async (c) => {
    const { db, now } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const [s] = await db
      .select({ familyId: sessions.familyId })
      .from(sessions)
      .where(and(eq(sessions.id, id), eq(sessions.userId, auth.userId)));
    if (!s) throw new AppError("NOT_FOUND", "Oturum bulunamadı.");
    await db.transaction(async (tx) => {
      await revokeFamily(tx, s.familyId, now());
      await audit(tx, c, {
        action: "auth.session.revoked",
        actorId: auth.userId,
        entityType: "users",
        entityId: auth.userId,
        after: { sessionId: id },
      });
    });
    if (s.familyId === auth.familyId) clearSessionCookie(c);
    return c.body(null, 204);
  });

  /** Yeni kurtarma kodları: güncel 2FA kodu ister; eski kodların hepsi geçersiz olur. */
  r.on("POST", "/recovery-codes", access.session, async (c) => {
    const services = c.get("services");
    const auth = c.get("auth");
    const { code } = await parseBody(c, RecoveryCodesRegenerateRequestSchema);
    const [user] = await services.db
      .select({
        totpSecret: users.totpSecret,
        totpLastUsedStep: users.totpLastUsedStep,
        totpLockedUntil: users.totpLockedUntil,
      })
      .from(users)
      .where(eq(users.id, auth.userId));
    const locked = lockedUntil(user?.totpLockedUntil ?? null, services.now());
    if (locked) throw locked;
    const step = user?.totpSecret
      ? verifyTotp(
          services.cipher.decrypt(user.totpSecret),
          code,
          services.now().getTime(),
          user.totpLastUsedStep,
        )
      : null;
    const codes = await withActor(services.db, auth.userId, async (tx) => {
      if (step === null || !(await consumeTotpStep(tx, auth.userId, step))) return null;
      const fresh = await freshRecoveryCodes(tx, auth.userId);
      await audit(tx, c, {
        action: "auth.recovery_codes.regenerated",
        actorId: auth.userId,
        entityType: "users",
        entityId: auth.userId,
      });
      return fresh;
    });
    if (!codes) {
      await recordTotpFailure(c, auth.userId);
      throw invalidCode();
    }
    return c.json({ recoveryCodes: codes });
  });

  return r;
}
