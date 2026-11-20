import { createDatabase, type Database } from "@villa/db";
import {
  roles,
  userRoles,
  userTokens,
  users,
  auditEvents,
  totpRecoveryCodes,
} from "@villa/db/schema";
import { and, eq, isNull, sql } from "drizzle-orm";
import { parseArgs } from "node:util";
import { z } from "zod";
import { single, type Tx } from "./http/db.ts";
import { randomToken, sha256Hex } from "./security/crypto.ts";

/**
 * YÖNETİM KOMUTLARI (sunucu kabuğu erişimi gerektirir; HTTP'ye açık değildir).
 *
 *   node dist/cli.js create-super-admin --email a@b.com --name "Ad Soyad"
 *       İlk kurulum: aktif Super Admin yoksa oluşturur ve tek kullanımlık davet bağlantısını yazdırır.
 *       Aktif bir Super Admin varsa reddeder (sonrakiler panelden davet edilir).
 *
 *   node dist/cli.js recover-super-admin --email a@b.com [--reset-mfa]
 *       Acil erişim: bir Super Admin şifresini ve/veya 2FA'sını unuttuysa ve başka Super Admin yoksa.
 *       Şifre sıfırlama bağlantısı yazdırır; tüm oturumları kapatır. Denetim kaydına "cli." olarak yazılır.
 */
const ADMIN_ORIGIN = z.url().transform((v) => new URL(v).origin);

export interface CliResult {
  link: string;
  userId: string;
}

async function asSystem<T>(db: Database, fn: (tx: Tx) => Promise<T>) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.authz_system', 'on', true)`);
    return fn(tx);
  });
}

export async function createSuperAdmin(
  db: Database,
  input: { email: string; fullName: string; adminOrigin: string; now: Date },
): Promise<CliResult> {
  const email = z.email().parse(input.email.trim().toLowerCase());
  const fullName = z.string().trim().min(1).max(120).parse(input.fullName);
  return asSystem(db, async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended('authz_super_admins', 0))`);
    const [{ active }] = (await tx.execute(
      sql`SELECT count(*)::int AS active FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE r.grants_all AND u.is_active`,
    )) as unknown as [{ active: number }];
    if (active > 0)
      throw new Error("Aktif bir Super Admin zaten var. Yeni yöneticileri panelden davet edin.");
    const [role] = await tx.select({ id: roles.id }).from(roles).where(eq(roles.grantsAll, true));
    if (!role) throw new Error("Super Admin rolü bulunamadı (migration'lar uygulanmış mı?).");
    const user = single(
      await tx.insert(users).values({ email, fullName }).returning({ id: users.id }),
    );
    await tx.insert(userRoles).values({ userId: user.id, roleId: role.id });
    const token = randomToken();
    await tx.insert(userTokens).values({
      userId: user.id,
      purpose: "invite",
      tokenHash: sha256Hex(token),
      createdAt: input.now,
      expiresAt: new Date(input.now.getTime() + 24 * 3600_000),
    });
    await tx.insert(auditEvents).values({
      action: "cli.super_admin.created",
      entityType: "users",
      entityId: user.id,
      entityTitle: email,
    });
    return { userId: user.id, link: `${input.adminOrigin}/davet#${token}` };
  });
}

export async function recoverSuperAdmin(
  db: Database,
  input: { email: string; resetMfa: boolean; adminOrigin: string; now: Date },
): Promise<CliResult> {
  const email = input.email.trim().toLowerCase();
  return asSystem(db, async (tx) => {
    const [user] = await tx
      .select({ id: users.id, isSuperAdmin: sql<boolean>`user_has_super_admin_role(${users.id})` })
      .from(users)
      .where(eq(users.email, email));
    if (!user?.isSuperAdmin) throw new Error("Bu e-postayla bir Super Admin bulunamadı.");
    await tx
      .update(userTokens)
      .set({ usedAt: input.now })
      .where(and(eq(userTokens.userId, user.id), isNull(userTokens.usedAt)));
    await tx
      .update(users)
      .set({
        isActive: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        totpFailedAttempts: 0,
        totpLockedUntil: null,
        // Şifre değişmiş gibi işaretlenir: trigger tüm oturumları kapatır.
        passwordChangedAt: input.now,
        ...(input.resetMfa
          ? { totpSecret: null, totpEnabledAt: null, totpLastUsedStep: null }
          : {}),
      })
      .where(eq(users.id, user.id));
    if (input.resetMfa)
      await tx.delete(totpRecoveryCodes).where(eq(totpRecoveryCodes.userId, user.id));
    const token = randomToken();
    await tx.insert(userTokens).values({
      userId: user.id,
      purpose: "password_reset",
      tokenHash: sha256Hex(token),
      createdAt: input.now,
      expiresAt: new Date(input.now.getTime() + 3600_000),
    });
    await tx.insert(auditEvents).values({
      action: "cli.super_admin.recovered",
      entityType: "users",
      entityId: user.id,
      entityTitle: email,
      after: { resetMfa: input.resetMfa },
    });
    return { userId: user.id, link: `${input.adminOrigin}/sifre-sifirla#${token}` };
  });
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const { values } = parseArgs({
    args: rest,
    options: {
      email: { type: "string" },
      name: { type: "string" },
      "reset-mfa": { type: "boolean" },
    },
  });
  const url = z.string().min(1).parse(process.env["DATABASE_URL"]);
  const adminOrigin = ADMIN_ORIGIN.parse(process.env["ADMIN_ORIGIN"]);
  const database = createDatabase({ url, maxConnections: 1, applicationName: "villa-cli" });
  try {
    let result: CliResult;
    if (command === "create-super-admin" && values.email && values.name)
      result = await createSuperAdmin(database.db, {
        email: values.email,
        fullName: values.name,
        adminOrigin,
        now: new Date(),
      });
    else if (command === "recover-super-admin" && values.email)
      result = await recoverSuperAdmin(database.db, {
        email: values.email,
        resetMfa: values["reset-mfa"] ?? false,
        adminOrigin,
        now: new Date(),
      });
    else {
      console.error(
        "Kullanım: create-super-admin --email E --name AD | recover-super-admin --email E [--reset-mfa]",
      );
      process.exitCode = 2;
      return;
    }
    // Bağlantı yalnız bu terminale yazılır; hiçbir yerde saklanmaz (veritabanında yalnız hash'i var).
    console.warn(`Tek kullanımlık bağlantı (kullanıcıya güvenli kanaldan iletin):\n${result.link}`);
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  } finally {
    await database.close();
  }
}

if (process.argv[1]?.endsWith("cli.js") || process.argv[1]?.endsWith("cli.ts")) await main();
