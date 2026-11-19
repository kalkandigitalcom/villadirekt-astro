import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { citext, encrypted, id, timestamps, createdAt } from "./_shared.ts";

/**
 * Admin kullanıcıları. Eski id'ler korunur.
 * Eski sistemden farklar:
 * - E-posta `citext` ile büyük/küçük harf duyarsız benzersiz.
 * - Eski sağlayıcıdan kalan `auth_user_id` taşınmaz.
 * - TOTP secret uygulama anahtarıyla şifreli bayt (eskisi şifreli metindi; ETL çözüp yeniden şifreler).
 * - 2FA zorunlu (GVN-02): `totp_enabled_at` boşsa kullanıcı girişte kuruluma yönlendirilir.
 */
export const adminUsers = pgTable(
  "admin_users",
  {
    id: id(),
    email: citext().notNull(),
    fullName: text(),
    isActive: boolean().notNull().default(true),
    passwordHash: text(),
    passwordChangedAt: timestamp({ withTimezone: true }),
    failedLoginAttempts: integer().notNull().default(0),
    lockedUntil: timestamp({ withTimezone: true }),
    lastLoginAt: timestamp({ withTimezone: true }),
    totpSecret: encrypted(),
    totpEnabledAt: timestamp({ withTimezone: true }),
    totpFailedAttempts: integer().notNull().default(0),
    totpLockedUntil: timestamp({ withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("admin_users_email_key").on(t.email),
    check(
      "admin_users_failed_nonneg",
      sql`${t.failedLoginAttempts} >= 0 AND ${t.totpFailedAttempts} >= 0`,
    ),
    check(
      "admin_users_totp_consistency",
      sql`${t.totpEnabledAt} IS NULL OR ${t.totpSecret} IS NOT NULL`,
    ),
  ],
);

/**
 * İzin kataloğu. Anahtarlar koddaki izin listesiyle migration seed'iyle eşitlenir;
 * kullanıcı izinleri buraya yabancı anahtarla bağlanır (eskisi serbest `text[]` idi).
 */
export const adminPermissions = pgTable("admin_permissions", {
  key: text().primaryKey(),
  description: text().notNull(),
});

export const adminUserPermissions = pgTable(
  "admin_user_permissions",
  {
    adminUserId: uuid()
      .notNull()
      .references(() => adminUsers.id, { onDelete: "cascade" }),
    permission: text()
      .notNull()
      .references(() => adminPermissions.key, { onDelete: "cascade" }),
    grantedAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.adminUserId, t.permission] })],
);

/**
 * Oturumlar. Refresh token yalnız SHA-256 hash olarak saklanır ve her kullanımda döner.
 * Aynı `family_id` içinde eski bir token tekrar kullanılırsa tüm aile iptal edilir
 * (çalınma tespiti — eski sistemde yoktu).
 */
export const adminSessions = pgTable(
  "admin_sessions",
  {
    id: id(),
    adminUserId: uuid()
      .notNull()
      .references(() => adminUsers.id, { onDelete: "cascade" }),
    familyId: uuid().notNull(),
    refreshTokenHash: text().notNull(),
    replacedBySessionId: uuid(),
    rememberMe: boolean().notNull().default(false),
    ip: text(),
    userAgent: text(),
    createdAt: createdAt(),
    lastUsedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    revokedAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    uniqueIndex("admin_sessions_refresh_hash_key").on(t.refreshTokenHash),
    index("admin_sessions_user_idx").on(t.adminUserId),
    index("admin_sessions_family_idx").on(t.familyId),
    index("admin_sessions_expires_idx").on(t.expiresAt),
    check("admin_sessions_expiry_after_create", sql`${t.expiresAt} > ${t.createdAt}`),
  ],
);

export const adminTotpRecoveryCodes = pgTable(
  "admin_totp_recovery_codes",
  {
    id: id(),
    adminUserId: uuid()
      .notNull()
      .references(() => adminUsers.id, { onDelete: "cascade" }),
    codeHash: text().notNull(),
    usedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("admin_totp_recovery_codes_user_idx").on(t.adminUserId)],
);
