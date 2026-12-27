import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { citext, createdAt, encrypted, id, timestamps } from "./_shared.ts";

/*
 * KİMLİK VE YETKİLENDİRME (RBAC) — ADR 0010
 *
 *   users ──< user_roles >── roles ──< role_permissions >── permissions
 *     └──< user_permission_overrides >──────────────────────────┘
 *
 * Etkin izinler = rollerin izinleri ∪ kullanıcıya özel ek izinler − kullanıcıya özel kısıtlamalar.
 * Super Admin rolü (`grants_all`) tüm izinleri verir ve değiştirilemez.
 * Veritabanı ayrıca şunları ZORLAR (migration 0001, bölüm 9):
 *   - son aktif Super Admin silinemez, pasife alınamaz, rolü alınamaz
 *   - yetki tablolarına yazan kişi, verdiği yetkiye kendisi sahip olmalı (yükseltme engeli)
 *   - kimse kendi yetkisini değiştiremez
 *   - her yetki değişikliği denetim kaydına düşer ve kullanıcının yetki sürümünü artırır
 */

/** Panel kullanıcıları (personel). */
export const users = pgTable(
  "users",
  {
    id: id(),
    email: citext().notNull(),
    fullName: text().notNull(),
    isActive: boolean().notNull().default(true),
    passwordHash: text(),
    passwordChangedAt: timestamp({ withTimezone: true }),
    failedLoginAttempts: integer().notNull().default(0),
    lockedUntil: timestamp({ withTimezone: true }),
    lastLoginAt: timestamp({ withTimezone: true }),
    /** TOTP secret: uygulama anahtarıyla şifreli. 2FA zorunlu: boşsa ilk girişte kuruluma yönlendirilir. */
    totpSecret: encrypted(),
    totpEnabledAt: timestamp({ withTimezone: true }),
    totpFailedAttempts: integer().notNull().default(0),
    totpLockedUntil: timestamp({ withTimezone: true }),
    /** Son kabul edilen TOTP zaman adımı: aynı kod ikinci kez kullanılamaz (tekrar oynatma koruması). */
    totpLastUsedStep: integer(),
    /**
     * Yetki sürümü: kullanıcının rolleri, ek izinleri veya rollerinin izinleri her değiştiğinde
     * trigger artırır. API'nin yetki önbelleği bu sürümle geçersiz kılınır; değişiklik anında etkili olur.
     */
    authzVersion: integer().notNull().default(1),
    deactivatedAt: timestamp({ withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("users_email_key").on(t.email),
    check(
      "users_failed_nonneg",
      sql`${t.failedLoginAttempts} >= 0 AND ${t.totpFailedAttempts} >= 0`,
    ),
    check("users_totp_consistency", sql`${t.totpEnabledAt} IS NULL OR ${t.totpSecret} IS NOT NULL`),
    check("users_full_name", sql`char_length(btrim(${t.fullName})) BETWEEN 1 AND 120`),
  ],
);

/**
 * İzin kataloğu. Kayıtlar migration ile domain'deki `PERMISSION_DEFINITIONS` listesine eşitlenir;
 * eşitlik testle korunur. Anahtar `modül.işlem`.
 */
export const permissions = pgTable(
  "permissions",
  {
    key: text().primaryKey(),
    module: text().notNull(),
    action: text().notNull(),
    description: text().notNull(),
    isCritical: boolean().notNull().default(false),
  },
  (t) => [
    uniqueIndex("permissions_module_action_key").on(t.module, t.action),
    check(
      "permissions_key_format",
      sql`${t.key} ~ '^[a-z][a-z_]*\\.[a-z][a-z_]*$' AND ${t.key} = ${t.module} || '.' || ${t.action}`,
    ),
  ],
);

/**
 * Roller. Super Admin dışındaki tüm roller (başlangıç rolleri dahil) düzenlenebilir ve silinebilir.
 * `grants_all` yalnız sistem rolünde olabilir ve tektir.
 */
export const roles = pgTable(
  "roles",
  {
    id: id(),
    key: text().notNull(),
    name: text().notNull(),
    description: text(),
    isSystem: boolean().notNull().default(false),
    grantsAll: boolean().notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("roles_key_unique").on(t.key),
    uniqueIndex("roles_single_grants_all")
      .on(t.grantsAll)
      .where(sql`${t.grantsAll}`),
    check("roles_key_format", sql`${t.key} ~ '^[a-z][a-z0-9_]{1,49}$'`),
    check("roles_name_length", sql`char_length(btrim(${t.name})) BETWEEN 1 AND 80`),
    check("roles_grants_all_is_system", sql`NOT ${t.grantsAll} OR ${t.isSystem}`),
  ],
);

export const rolePermissions = pgTable(
  "role_permissions",
  {
    roleId: uuid()
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permissionKey: text()
      .notNull()
      .references(() => permissions.key, { onDelete: "cascade" }),
    grantedByUserId: uuid().references(() => users.id, { onDelete: "set null" }),
    grantedAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.roleId, t.permissionKey] }),
    index("role_permissions_permission_idx").on(t.permissionKey),
  ],
);

/** Bir kullanıcıya birden fazla rol atanabilir. */
export const userRoles = pgTable(
  "user_roles",
  {
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleId: uuid()
      .notNull()
      .references(() => roles.id, { onDelete: "restrict" }),
    grantedByUserId: uuid().references(() => users.id, { onDelete: "set null" }),
    grantedAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.roleId] }), index("user_roles_role_idx").on(t.roleId)],
);

export const overrideEffect = pgEnum("permission_override_effect", ["grant", "deny"]);

/**
 * Kullanıcıya özel ek izin (grant) veya kısıtlama (deny). Kısıtlama her zaman kazanır.
 * Gerekçe zorunludur; süreli tanımlanabilir. Super Admin'e kısıtlama tanımlanamaz.
 */
export const userPermissionOverrides = pgTable(
  "user_permission_overrides",
  {
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    permissionKey: text()
      .notNull()
      .references(() => permissions.key, { onDelete: "cascade" }),
    effect: overrideEffect().notNull(),
    reason: text().notNull(),
    grantedByUserId: uuid().references(() => users.id, { onDelete: "set null" }),
    expiresAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.permissionKey] }),
    check("user_permission_overrides_reason", sql`char_length(btrim(${t.reason})) >= 3`),
    check(
      "user_permission_overrides_expiry",
      sql`${t.expiresAt} IS NULL OR ${t.expiresAt} > ${t.createdAt}`,
    ),
  ],
);

/**
 * Oturumlar. Oturum token'ı yalnız SHA-256 hash olarak saklanır ve belirli aralıklarla yenilenir
 * (her yenilemede aynı `family_id` ile yeni satır). Yenilenmiş eski bir token süre aşımından sonra
 * tekrar gelirse tüm aile iptal edilir (çalınma tespiti).
 */
export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    familyId: uuid().notNull(),
    refreshTokenHash: text().notNull(),
    replacedBySessionId: uuid(),
    /** Token yenilendiği an. Eski token kısa bir süre (eşzamanlı istekler) geçerlidir; sonrası çalınma sayılır. */
    replacedAt: timestamp({ withTimezone: true }),
    rememberMe: boolean().notNull().default(false),
    ip: text(),
    userAgent: text(),
    createdAt: createdAt(),
    lastUsedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    revokedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    uniqueIndex("sessions_refresh_hash_key").on(t.refreshTokenHash),
    index("sessions_user_idx").on(t.userId),
    index("sessions_family_idx").on(t.familyId),
    index("sessions_expires_idx").on(t.expiresAt),
    check("sessions_expiry_after_create", sql`${t.expiresAt} > ${t.createdAt}`),
  ],
);

/**
 * Tek kullanımlık e-posta bağlantıları (davet, şifre sıfırlama). Token yalnız SHA-256 hash
 * olarak saklanır; kullanıldığında veya yenisi üretildiğinde geçersiz olur.
 */
export const userTokenPurpose = pgEnum("user_token_purpose", ["invite", "password_reset"]);

export const userTokens = pgTable(
  "user_tokens",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    purpose: userTokenPurpose().notNull(),
    tokenHash: text().notNull(),
    createdByUserId: uuid().references(() => users.id, { onDelete: "set null" }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    usedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("user_tokens_hash_key").on(t.tokenHash),
    index("user_tokens_user_idx").on(t.userId, t.purpose),
    check("user_tokens_expiry_after_create", sql`${t.expiresAt} > ${t.createdAt}`),
  ],
);

/** Panel bildirimleri: kullanıcının zili son açtığı an (sonrası "yeni" sayılır). */
export const userNotificationState = pgTable("user_notification_state", {
  userId: uuid()
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  seenAt: timestamp({ withTimezone: true }).notNull(),
});

export const totpRecoveryCodes = pgTable(
  "totp_recovery_codes",
  {
    id: id(),
    userId: uuid()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeHash: text().notNull(),
    usedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("totp_recovery_codes_user_idx").on(t.userId)],
);
