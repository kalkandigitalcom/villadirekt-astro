import {
  OverrideRequestSchema,
  UserCreateRequestSchema,
  UserListQuerySchema,
  UserRolesRequestSchema,
  UserUpdateRequestSchema,
  type UserDetail,
  type UserInvite,
  type UserSummary,
} from "@villa/contracts";
import {
  canChangeUserRole,
  canManageAccount,
  canSetUserOverride,
  isPermissionKey,
  type AccountAction,
  type AuthzDecision,
} from "@villa/domain";
import {
  mailOutbox,
  rolePermissions,
  roles,
  sessions,
  totpRecoveryCodes,
  userPermissionOverrides,
  userRoles,
  userTokens,
  users,
} from "@villa/db/schema";
import { and, asc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import type { Context } from "hono";
import { computeAuthorization, coversAuthorization } from "../auth/authorization.ts";
import { enqueueAuthMail } from "../auth/mail.ts";
import { audit } from "../http/audit.ts";
import type { AppEnv } from "../http/context.ts";
import { single, withActor, type Tx } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { parseBody, parseQuery, uuidParam } from "../http/validate.ts";
import { randomToken, sha256Hex } from "../security/crypto.ts";
import { ACCOUNT_POLICY } from "./auth-routes.ts";
import { access, AdminRouter } from "./router.ts";

const DENIAL_MESSAGES: Record<Exclude<AuthzDecision, { ok: true }>["reason"], string> = {
  MISSING_PERMISSION: "Bu işlem için yetkiniz yok.",
  SELF_MODIFICATION: "Kendi hesabınızı veya yetkilerinizi bu yolla değiştiremezsiniz.",
  SUPER_ADMIN_ONLY: "Bu işlemi yalnız bir Super Admin yapabilir.",
  ESCALATION: "Sahip olmadığınız bir yetkiyi veremez veya kaldıramazsınız.",
  PROTECTED_ROLE: "Super Admin rolü değiştirilemez.",
  DENY_ON_SUPER_ADMIN: "Super Admin'e kısıtlama tanımlanamaz.",
};

/** Domain ön kontrolü: kullanıcıya anlaşılır hata verir. Aynı kurallar DB'de de zorlanır. */
export function enforce(decision: AuthzDecision) {
  if (!decision.ok)
    throw new AppError(
      decision.reason === "DENY_ON_SUPER_ADMIN" ? "CONFLICT" : "FORBIDDEN",
      DENIAL_MESSAGES[decision.reason],
    );
}

const rolesOf = sql<{ id: string; key: string; name: string; grantsAll: boolean }[]>`coalesce((
  SELECT json_agg(json_build_object('id', r.id, 'key', r.key, 'name', r.name, 'grantsAll', r.grants_all) ORDER BY r.name)
    FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = "users"."id"), '[]'::json)`;

const summaryColumns = {
  id: users.id,
  email: users.email,
  fullName: users.fullName,
  isActive: users.isActive,
  totpEnabled: sql<boolean>`${users.totpEnabledAt} IS NOT NULL`,
  invitationPending: sql<boolean>`${users.passwordHash} IS NULL`,
  lastLoginAt: users.lastLoginAt,
  createdAt: users.createdAt,
  roles: rolesOf,
};

type SummaryRow = {
  id: string;
  email: string;
  fullName: string;
  isActive: boolean;
  totpEnabled: boolean;
  invitationPending: boolean;
  lastLoginAt: Date | null;
  roles: { id: string; key: string; name: string; grantsAll: boolean }[];
};

function toSummary(row: SummaryRow): UserSummary {
  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    isActive: row.isActive,
    isSuperAdmin: row.roles.some((r) => r.grantsAll),
    totpEnabled: row.totpEnabled,
    invitationPending: row.invitationPending,
    lastLoginAt: row.lastLoginAt ? new Date(row.lastLoginAt).toISOString() : null,
    roles: row.roles.map(({ id, key, name }) => ({ id, key, name })),
  };
}

async function loadTarget(executor: Tx | AppEnv["Variables"]["services"]["db"], id: string) {
  const [row] = await executor.select(summaryColumns).from(users).where(eq(users.id, id));
  if (!row) throw new AppError("NOT_FOUND", "Kullanıcı bulunamadı.");
  return row as SummaryRow & { createdAt: Date };
}

async function detail(c: Context<AppEnv>, id: string): Promise<UserDetail> {
  const { db, now } = c.get("services");
  const row = await loadTarget(db, id);
  const overrides = await db
    .select({
      permission: userPermissionOverrides.permissionKey,
      effect: userPermissionOverrides.effect,
      reason: userPermissionOverrides.reason,
      expiresAt: userPermissionOverrides.expiresAt,
      grantedBy: users.email,
    })
    .from(userPermissionOverrides)
    .leftJoin(users, eq(users.id, userPermissionOverrides.grantedByUserId))
    .where(eq(userPermissionOverrides.userId, id))
    .orderBy(asc(userPermissionOverrides.permissionKey));
  const { authz } = await computeAuthorization(db, id, row.isActive, now());
  return {
    ...toSummary(row),
    overrides: overrides.map((o) => ({ ...o, expiresAt: o.expiresAt?.toISOString() ?? null })),
    effectivePermissions: [...authz.permissions].sort(),
    createdAt: row.createdAt.toISOString(),
  };
}

function targetRef(row: SummaryRow) {
  return { userId: row.id, isSuperAdmin: row.roles.some((r) => r.grantsAll) };
}

function guardAccount(c: Context<AppEnv>, row: SummaryRow, action: AccountAction) {
  enforce(canManageAccount(c.get("auth").authz, targetRef(row), action));
}

async function issueToken(
  c: Context<AppEnv>,
  tx: Tx,
  user: { id: string; email: string; fullName: string },
  purpose: "invite" | "password_reset",
  options: { createdBy?: string; mail?: boolean } = {},
) {
  const services = c.get("services");
  const now = services.now();
  await tx
    .update(userTokens)
    .set({ usedAt: now })
    .where(
      and(
        eq(userTokens.userId, user.id),
        eq(userTokens.purpose, purpose),
        isNull(userTokens.usedAt),
      ),
    );
  const token = randomToken();
  const expiresAt = new Date(
    now.getTime() + (purpose === "invite" ? ACCOUNT_POLICY.inviteTtlMs : ACCOUNT_POLICY.resetTtlMs),
  );
  await tx.insert(userTokens).values({
    userId: user.id,
    purpose,
    tokenHash: sha256Hex(token),
    createdByUserId: options.createdBy ?? null,
    expiresAt,
    createdAt: now,
  });
  const path = purpose === "invite" ? "davet" : "sifre-sifirla";
  const template = purpose === "invite" ? "auth.invite" : "auth.password_reset";
  const link = `${services.adminOrigin}/${path}#${token}`;
  // Bekleyen eski mailin bağlantısı artık geçersiz: sonradan gidip kullanıcıyı yanıltmasın.
  await tx
    .delete(mailOutbox)
    .where(
      and(
        eq(mailOutbox.entityType, "users"),
        eq(mailOutbox.entityId, user.id),
        eq(mailOutbox.template, template),
        inArray(mailOutbox.status, ["pending", "failed"]),
      ),
    );
  if (options.mail !== false)
    await enqueueAuthMail(tx, {
      template,
      to: user.email,
      userId: user.id,
      payload: { fullName: user.fullName, link, expiresAt: expiresAt.toISOString() },
    });
  return { link, expiresAt: expiresAt.toISOString() };
}

/**
 * Davet: bağlantı daveti yapana da döner (WhatsApp vb. ile iletebilsin). Mail sağlayıcısı bağlı değilse
 * kuyruğa yazılmaz: mail açıldığında süresi dolmuş davet gitmesin. Daveti yapan kaydedilir; kabul anında
 * hesabın yetkisi onunkini aşıyorsa bağlantı reddedilir (bkz. `setPasswordWithToken`).
 */
async function issueInvite(
  c: Context<AppEnv>,
  tx: Tx,
  user: { id: string; email: string; fullName: string },
): Promise<UserInvite> {
  const emailed = c.get("services").mailer.name !== "paused";
  const issued = await issueToken(c, tx, user, "invite", {
    createdBy: c.get("auth").userId,
    mail: emailed,
  });
  return { ...issued, emailed };
}

async function assertEmailFree(c: Context<AppEnv>, email: string, exceptId?: string) {
  const [existing] = await c
    .get("services")
    .db.select({ id: users.id })
    .from(users)
    .where(eq(users.email, email));
  if (existing && existing.id !== exceptId)
    throw new AppError("CONFLICT", "Bu e-posta adresiyle kayıtlı bir kullanıcı var.");
}

async function rolesByIds(c: Context<AppEnv>, ids: readonly string[]) {
  if (ids.length === 0) return [];
  const { db } = c.get("services");
  const rows = await db
    .select({
      id: roles.id,
      key: roles.key,
      grantsAll: roles.grantsAll,
      permissions: sql<
        string[]
      >`coalesce(array_agg(${rolePermissions.permissionKey}) FILTER (WHERE ${rolePermissions.permissionKey} IS NOT NULL), '{}')`,
    })
    .from(roles)
    .leftJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
    .where(inArray(roles.id, [...ids]))
    .groupBy(roles.id);
  if (rows.length !== new Set(ids).size)
    throw new AppError("VALIDATION_FAILED", "Rollerden biri bulunamadı.", [
      { path: "roleIds", message: "Geçersiz rol" },
    ]);
  return rows;
}

export function usersRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/users");

  r.on("GET", "/", access.permission("users.view"), async (c) => {
    const { db } = c.get("services");
    const q = parseQuery(c, UserListQuerySchema);
    const filters: SQL[] = [];
    if (q.status !== "all") filters.push(eq(users.isActive, q.status === "active"));
    if (q.search) {
      const term = `%${q.search.replaceAll(/[\\%_]/g, (m) => `\\${m}`)}%`;
      const match = or(ilike(users.fullName, term), ilike(users.email, term));
      if (match) filters.push(match);
    }
    const rows = await db
      .select(summaryColumns)
      .from(users)
      .where(and(...filters))
      .orderBy(asc(users.fullName), asc(users.id))
      .limit(q.limit)
      .offset(q.offset);
    return c.json(rows.map((row) => toSummary(row as SummaryRow)));
  });

  r.on("GET", "/:id", access.permission("users.view"), async (c) =>
    c.json(await detail(c, uuidParam(c, "id"))),
  );

  /** Davet: kullanıcı e-postadaki veya elden iletilen bağlantıyla şifresini belirler, ilk girişte 2FA kurar. */
  r.on("POST", "/", access.permission("users.create"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const input = await parseBody(c, UserCreateRequestSchema);
    await assertEmailFree(c, input.email);
    const roleRows = await rolesByIds(c, input.roleIds);
    for (const role of roleRows) enforce(canChangeUserRole(auth.authz, "(yeni)", role));

    const { id, invite } = await withActor(db, auth.userId, async (tx) => {
      const created = single(
        await tx
          .insert(users)
          .values({ email: input.email, fullName: input.fullName })
          .returning({ id: users.id, email: users.email, fullName: users.fullName }),
      );
      for (const role of roleRows)
        await tx.insert(userRoles).values({ userId: created.id, roleId: role.id });
      return { id: created.id, invite: await issueInvite(c, tx, created) };
    });
    return c.json({ ...(await detail(c, id)), invite }, 201);
  });

  r.on("PATCH", "/:id", access.permission("users.update"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const input = await parseBody(c, UserUpdateRequestSchema);
    const row = await loadTarget(db, id);
    const newEmail =
      input.email !== undefined && input.email !== row.email.toLowerCase() ? input.email : null;
    guardAccount(c, row, newEmail ? "update_email" : "update_profile");
    if (newEmail) await assertEmailFree(c, newEmail, id);
    await withActor(db, auth.userId, (tx) =>
      tx
        .update(users)
        .set({
          ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
          ...(newEmail ? { email: newEmail } : {}),
        })
        .where(eq(users.id, id)),
    );
    return c.json(await detail(c, id));
  });

  for (const [path, isActive] of [
    ["/:id/deactivate", false],
    ["/:id/activate", true],
  ] as const) {
    r.on("POST", path, access.permission("users.deactivate"), async (c) => {
      const { db } = c.get("services");
      const auth = c.get("auth");
      const id = uuidParam(c, "id");
      guardAccount(c, await loadTarget(db, id), "deactivate");
      await withActor(db, auth.userId, (tx) =>
        tx.update(users).set({ isActive }).where(eq(users.id, id)),
      );
      return c.json(await detail(c, id));
    });
  }

  r.on("DELETE", "/:id", access.permission("users.delete"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    guardAccount(c, await loadTarget(db, id), "delete");
    await withActor(db, auth.userId, async (tx) => {
      // Silinen kişinin gönderdiği, henüz kullanılmamış davet bağlantıları da geçersiz olur.
      await tx
        .update(userTokens)
        .set({ usedAt: c.get("services").now() })
        .where(and(eq(userTokens.createdByUserId, id), isNull(userTokens.usedAt)));
      await tx.delete(users).where(eq(users.id, id));
    });
    return c.body(null, 204);
  });

  /** Rolleri verilen listeye eşitler. Her ekleme/çıkarma yükseltme kuralına tabidir. */
  r.on("PUT", "/:id/roles", access.permission("users.assign_roles"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const { roleIds } = await parseBody(c, UserRolesRequestSchema);
    const row = await loadTarget(db, id);
    const current = new Set(row.roles.map((x) => x.id));
    const wanted = new Set(roleIds);
    const added = [...wanted].filter((x) => !current.has(x));
    const removed = [...current].filter((x) => !wanted.has(x));
    for (const role of await rolesByIds(c, [...added, ...removed]))
      enforce(canChangeUserRole(auth.authz, id, role));
    await withActor(db, auth.userId, async (tx) => {
      for (const roleId of added) await tx.insert(userRoles).values({ userId: id, roleId });
      if (removed.length > 0)
        await tx
          .delete(userRoles)
          .where(and(eq(userRoles.userId, id), inArray(userRoles.roleId, removed)));
    });
    return c.json(await detail(c, id));
  });

  r.on(
    "PUT",
    "/:id/overrides/:permission",
    access.permission("users.manage_permissions"),
    async (c) => {
      const { db } = c.get("services");
      const auth = c.get("auth");
      const id = uuidParam(c, "id");
      const permission = c.req.param("permission");
      if (!isPermissionKey(permission)) throw new AppError("NOT_FOUND", "İzin bulunamadı.");
      const input = await parseBody(c, OverrideRequestSchema);
      const row = await loadTarget(db, id);
      enforce(
        canSetUserOverride(auth.authz, id, permission, {
          targetIsSuperAdmin: targetRef(row).isSuperAdmin,
          effect: input.effect,
        }),
      );
      const now = c.get("services").now();
      const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
      if (expiresAt && expiresAt <= now)
        throw new AppError("VALIDATION_FAILED", "Bitiş zamanı gelecekte olmalı.", [
          { path: "expiresAt", message: "Bitiş zamanı gelecekte olmalı." },
        ]);
      await withActor(db, auth.userId, (tx) =>
        tx
          .insert(userPermissionOverrides)
          .values({
            userId: id,
            permissionKey: permission,
            effect: input.effect,
            reason: input.reason,
            expiresAt,
            createdAt: now,
          })
          .onConflictDoUpdate({
            target: [userPermissionOverrides.userId, userPermissionOverrides.permissionKey],
            set: { effect: input.effect, reason: input.reason, expiresAt, createdAt: now },
          }),
      );
      return c.json(await detail(c, id));
    },
  );

  r.on(
    "DELETE",
    "/:id/overrides/:permission",
    access.permission("users.manage_permissions"),
    async (c) => {
      const { db } = c.get("services");
      const auth = c.get("auth");
      const id = uuidParam(c, "id");
      const permission = c.req.param("permission");
      if (!isPermissionKey(permission)) throw new AppError("NOT_FOUND", "İzin bulunamadı.");
      const row = await loadTarget(db, id);
      enforce(
        canSetUserOverride(auth.authz, id, permission, {
          targetIsSuperAdmin: targetRef(row).isSuperAdmin,
          effect: "grant",
        }),
      );
      await withActor(db, auth.userId, (tx) =>
        tx
          .delete(userPermissionOverrides)
          .where(
            and(
              eq(userPermissionOverrides.userId, id),
              eq(userPermissionOverrides.permissionKey, permission),
            ),
          ),
      );
      return c.json(await detail(c, id));
    },
  );

  r.on("POST", "/:id/invite", access.permission("users.create"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const row = await loadTarget(db, id);
    if (!row.invitationPending || !row.isActive)
      throw new AppError("CONFLICT", "Bu kullanıcı daveti zaten kabul etmiş veya pasif.");
    // Bağlantıyı gören kişi hesabı açabilir: kendisinden yetkili bir hesap için bağlantı alamaz.
    const { authz } = await computeAuthorization(db, id, true, c.get("services").now());
    if (!coversAuthorization(auth.authz, authz))
      enforce({ ok: false, reason: authz.isSuperAdmin ? "SUPER_ADMIN_ONLY" : "ESCALATION" });
    const invite = await withActor(db, auth.userId, async (tx) => {
      const issued = await issueInvite(c, tx, row);
      await audit(tx, c, {
        action: "user.invite.resent",
        actorId: auth.userId,
        entityType: "users",
        entityId: id,
        entityTitle: row.email,
      });
      return issued;
    });
    return c.json(invite);
  });

  r.on("POST", "/:id/password-reset", access.permission("users.reset_credentials"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const row = await loadTarget(db, id);
    guardAccount(c, row, "reset_credentials");
    if (!row.isActive) throw new AppError("CONFLICT", "Pasif kullanıcının şifresi sıfırlanamaz.");
    // Posta kapalıyken "gönderildi" denmez: bağlantı kimseye ulaşmaz.
    if (c.get("services").mailer.name === "paused")
      throw new AppError(
        "CONFLICT",
        "E-posta gönderimi henüz açık değil, şifre sıfırlama bağlantısı gidemez.",
      );
    await withActor(db, auth.userId, async (tx) => {
      await issueToken(c, tx, row, row.invitationPending ? "invite" : "password_reset");
      await audit(tx, c, {
        action: "user.password_reset.sent",
        actorId: auth.userId,
        entityType: "users",
        entityId: id,
        entityTitle: row.email,
      });
    });
    return c.body(null, 202);
  });

  /** 2FA sıfırlama: kullanıcının tüm oturumları kapanır; bir sonraki girişte 2FA'yı yeniden kurar. */
  r.on("POST", "/:id/mfa-reset", access.permission("users.reset_credentials"), async (c) => {
    const { db } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const row = await loadTarget(db, id);
    guardAccount(c, row, "reset_credentials");
    await withActor(db, auth.userId, async (tx) => {
      await tx
        .update(users)
        .set({
          totpSecret: null,
          totpEnabledAt: null,
          totpLastUsedStep: null,
          totpFailedAttempts: 0,
          totpLockedUntil: null,
        })
        .where(eq(users.id, id));
      await tx.delete(totpRecoveryCodes).where(eq(totpRecoveryCodes.userId, id));
      await enqueueAuthMail(tx, {
        template: "auth.mfa_reset",
        to: row.email,
        userId: id,
        payload: { fullName: row.fullName },
      });
      await audit(tx, c, {
        action: "user.mfa_reset",
        actorId: auth.userId,
        entityType: "users",
        entityId: id,
        entityTitle: row.email,
      });
    });
    return c.json(await detail(c, id));
  });

  r.on("POST", "/:id/sessions/revoke", access.permission("users.reset_credentials"), async (c) => {
    const { db, now } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const row = await loadTarget(db, id);
    guardAccount(c, row, "reset_credentials");
    await db.transaction(async (tx) => {
      await tx
        .update(sessions)
        .set({ revokedAt: now() })
        .where(and(eq(sessions.userId, id), isNull(sessions.revokedAt)));
      await audit(tx, c, {
        action: "user.sessions.revoked",
        actorId: auth.userId,
        entityType: "users",
        entityId: id,
        entityTitle: row.email,
      });
    });
    return c.body(null, 204);
  });

  return r;
}
