import { createDatabase, type Database } from "@villa/db";
import { encryptionKeys } from "@villa/db/schema";
import { EncryptionEnvSchema } from "./env.ts";
import { DataCipher } from "./security/crypto.ts";
import { verifyEncryptionKeys } from "./security/key-check.ts";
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
 *   node dist/cli.js verify-encryption
 *       Anahtar parmak izlerini ve tüm şifreli değerlerin çözülebildiğini kontrol eder (yedek geri yükleme sonrası).
 *
 *   node dist/cli.js rotate-encryption-key
 *       Eski anahtarla şifrelenmiş değerleri geçerli anahtarla yeniden şifreler (bkz. docs/sifreleme-anahtari.md).
 *
 *   node dist/cli.js purge-unreadable-encrypted-data --confirm
 *       Son çare: anahtar kalıcı kaybedildiyse okunamayan değerleri temizler (2FA'lar sıfırlanır).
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

/**
 * ŞİFRELİ ALANLAR — yeni bir şifreli kolon eklendiğinde buraya da eklenir
 * (doğrulama ve anahtar değişimi bu listeyi kullanır; test listenin şemayla eşleştiğini kontrol eder).
 */
export const ENCRYPTED_COLUMNS = [
  { table: "users", column: "totp_secret" },
  { table: "property_owners", column: "iban_encrypted" },
  { table: "reservations", column: "identity_number_encrypted" },
  { table: "villa_ical_exports", column: "token_encrypted" },
] as const;

export interface EncryptionReport {
  table: string;
  column: string;
  total: number;
  byKey: Record<string, number>;
  unreadable: number;
}

/** Tüm şifreli değerleri çözmeyi dener: hangi anahtarla kaç kayıt var, okunamayan var mı. */
export async function verifyEncryptedData(
  db: Database,
  cipher: DataCipher,
): Promise<EncryptionReport[]> {
  const reports: EncryptionReport[] = [];
  for (const { table, column } of ENCRYPTED_COLUMNS) {
    const rows = (await db.execute(
      sql`SELECT ${sql.identifier(column)} AS value FROM ${sql.identifier(table)} WHERE ${sql.identifier(column)} IS NOT NULL`,
    )) as unknown as { value: Buffer }[];
    const report: EncryptionReport = {
      table,
      column,
      total: rows.length,
      byKey: {},
      unreadable: 0,
    };
    for (const { value } of rows) {
      const keyId = String(DataCipher.keyIdOf(value) ?? "?");
      report.byKey[keyId] = (report.byKey[keyId] ?? 0) + 1;
      try {
        cipher.decrypt(value);
      } catch {
        report.unreadable++;
      }
    }
    reports.push(report);
  }
  return reports;
}

/**
 * Anahtar değişimi: geçerli anahtarla şifrelenmemiş her değeri yeniden şifreler (tek transaction;
 * yarıda kalırsa hiçbir şey değişmez). Okunamayan değer varsa hiç başlamaz. Sonunda artık
 * kullanılmayan eski anahtarlar `retired_at` ile işaretlenir.
 */
export async function rotateEncryptedData(
  db: Database,
  cipher: DataCipher,
  now: Date,
): Promise<number> {
  const before = await verifyEncryptedData(db, cipher);
  const broken = before.filter((r) => r.unreadable > 0);
  if (broken.length > 0)
    throw new Error(
      `Okunamayan şifreli değer var (${broken.map((r) => `${r.table}.${r.column}: ${r.unreadable}`).join(", ")}). ` +
        "Eksik önceki anahtarı DATA_ENCRYPTION_PREVIOUS_KEYS'e ekleyin.",
    );
  return asSystem(db, async (tx) => {
    let count = 0;
    for (const { table, column } of ENCRYPTED_COLUMNS) {
      const rows = (await tx.execute(
        sql`SELECT ctid::text AS ref, ${sql.identifier(column)} AS value FROM ${sql.identifier(table)}
             WHERE ${sql.identifier(column)} IS NOT NULL AND get_byte(${sql.identifier(column)}, 0) <> ${cipher.currentKeyId}
             FOR UPDATE`,
      )) as unknown as { ref: string; value: Buffer }[];
      for (const row of rows) {
        const fresh = cipher.encrypt(cipher.decrypt(row.value));
        await tx.execute(
          sql`UPDATE ${sql.identifier(table)} SET ${sql.identifier(column)} = ${fresh} WHERE ctid = ${row.ref}::tid`,
        );
        count++;
      }
    }
    for (const keyId of cipher.keyIds.filter((id) => id !== cipher.currentKeyId))
      await tx
        .update(encryptionKeys)
        .set({ retiredAt: now })
        .where(and(eq(encryptionKeys.keyId, keyId), isNull(encryptionKeys.retiredAt)));
    await tx.insert(auditEvents).values({
      action: "cli.encryption.rotated",
      after: { reencrypted: count, currentKeyId: cipher.currentKeyId },
    });
    return count;
  });
}

/**
 * SON ÇARE (anahtar kalıcı olarak kaybedildiyse): okunamayan şifreli değerleri temizler.
 * 2FA'sı okunamayan kullanıcıların 2FA'sı sıfırlanır (bir sonraki girişte yeniden kurar, oturumları kapanır);
 * okunamayan IBAN/kimlik numaraları boşaltılır ve yeniden girilmesi gerekir; okunamayan iCal dışa aktarma
 * bağlantısı silinir (yönetici takvim ekranından yenisini oluşturur). Geri alınamaz; denetlenir.
 */
export async function purgeUnreadableEncryptedData(
  db: Database,
  cipher: DataCipher,
): Promise<Record<string, number>> {
  return asSystem(db, async (tx) => {
    const result: Record<string, number> = {};
    for (const { table, column } of ENCRYPTED_COLUMNS) {
      const rows = (await tx.execute(
        sql`SELECT ctid::text AS ref, ${sql.identifier(column)} AS value FROM ${sql.identifier(table)} WHERE ${sql.identifier(column)} IS NOT NULL FOR UPDATE`,
      )) as unknown as { ref: string; value: Buffer }[];
      let purged = 0;
      for (const row of rows) {
        try {
          cipher.decrypt(row.value);
          continue;
        } catch {
          purged++;
        }
        if (table === "villa_ical_exports")
          await tx.execute(sql`DELETE FROM villa_ical_exports WHERE ctid = ${row.ref}::tid`);
        else if (table === "users")
          await tx.execute(
            sql`UPDATE users SET totp_secret = NULL, totp_enabled_at = NULL, totp_last_used_step = NULL WHERE ctid = ${row.ref}::tid`,
          );
        else
          await tx.execute(
            sql`UPDATE ${sql.identifier(table)} SET ${sql.identifier(column)} = NULL WHERE ctid = ${row.ref}::tid`,
          );
      }
      result[`${table}.${column}`] = purged;
    }
    await tx
      .insert(auditEvents)
      .values({ action: "cli.encryption.purged_unreadable", after: result });
    return result;
  });
}

function cipherFromEnv(): DataCipher {
  const env = EncryptionEnvSchema.parse(process.env);
  return new DataCipher(Buffer.from(env.DATA_ENCRYPTION_KEY, "base64"), {
    keyId: env.DATA_ENCRYPTION_KEY_ID,
    previous: env.DATA_ENCRYPTION_PREVIOUS_KEYS,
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
    else if (command === "purge-unreadable-encrypted-data") {
      if (!rest.includes("--confirm")) {
        console.error(
          "Geri alınamaz. Emin iseniz --confirm ile çalıştırın (bkz. docs/sifreleme-anahtari.md, senaryo D).",
        );
        process.exitCode = 2;
        return;
      }
      const cipher = cipherFromEnv();
      await verifyEncryptionKeys(database.db, cipher);
      console.warn(JSON.stringify(await purgeUnreadableEncryptedData(database.db, cipher)));
      return;
    } else if (command === "verify-encryption" || command === "rotate-encryption-key") {
      const cipher = cipherFromEnv();
      await verifyEncryptionKeys(database.db, cipher);
      if (command === "rotate-encryption-key") {
        const count = await rotateEncryptedData(database.db, cipher, new Date());
        console.warn(`${count} değer anahtar ${cipher.currentKeyId} ile yeniden şifrelendi.`);
      }
      const reports = await verifyEncryptedData(database.db, cipher);
      for (const r of reports)
        console.warn(
          `${r.table}.${r.column}: ${r.total} kayıt, anahtar dağılımı ${JSON.stringify(r.byKey)}, okunamayan ${r.unreadable}`,
        );
      if (reports.some((r) => r.unreadable > 0)) process.exitCode = 1;
      return;
    } else if (command === "recover-super-admin" && values.email)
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
