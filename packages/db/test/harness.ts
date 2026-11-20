import { randomUUID } from "node:crypto";
import postgres, { type Sql, type TransactionSql } from "postgres";
import { runMigrations } from "../src/migrate.ts";

/**
 * Her test dosyası için migration'ları SIFIRDAN uygulanmış geçici bir veritabanı.
 * TEST_DATABASE_URL'deki sunucuda oluşturulur, dosya bitince silinir.
 */
export const TEST_DATABASE_URL = process.env["TEST_DATABASE_URL"];

export interface TestDatabase {
  url: string;
  sql: Sql;
  drop(): Promise<void>;
}

export async function createTestDatabase(): Promise<TestDatabase> {
  if (!TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL tanımlı değil");
  const name = `villa_t_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const admin = postgres(TEST_DATABASE_URL, { max: 1, onnotice: () => undefined });
  await admin.unsafe(`CREATE DATABASE ${name}`);
  const url = new URL(TEST_DATABASE_URL);
  url.pathname = `/${name}`;
  await runMigrations(url.toString());
  const sql = postgres(url.toString(), {
    max: 4,
    transform: postgres.camel,
    onnotice: () => undefined,
    types: {
      date: { to: 1082, from: [1082], serialize: (v: string) => v, parse: (v: string) => v },
    },
  });
  return {
    url: url.toString(),
    sql,
    async drop() {
      await sql.end({ timeout: 5 });
      await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.end({ timeout: 5 });
    },
  };
}

/** PostgreSQL hata kodunu yakalar (ör. 23P01 çakışma). */
export async function pgErrorCode(promise: Promise<unknown>): Promise<string | null> {
  try {
    await promise;
    return null;
  } catch (error) {
    return (error as { code?: string }).code ?? "UNKNOWN";
  }
}

/** Testler için en az alanla villa ve rezervasyon üretir. */
type Row = Record<string, string | number | boolean | null>;

export async function insertVilla(sql: Sql, values: Row = {}): Promise<string> {
  const row: Row = { realTitle: "Test Villa", ...values };
  const [inserted] = await sql<{ id: string }[]>`INSERT INTO villas ${sql(row)} RETURNING id`;
  return inserted!.id;
}

export async function insertReservation(
  sql: Sql,
  villaId: string,
  stay: string,
  values: Row = {},
): Promise<string> {
  const row: Row = {
    villaId,
    stay,
    source: "admin",
    guestName: "Misafir",
    phone: "+905321234567",
    quoteCurrency: "TRY",
    accommodationTryMinor: 1_000_000,
    totalTryMinor: 1_000_000,
    ...values,
  };
  const [inserted] = await sql<{ id: string }[]>`INSERT INTO reservations ${sql(row)} RETURNING id`;
  return inserted!.id;
}

/** Varsayılan dilde (tr) adıyla birlikte bölge oluşturur; ikisi aynı transaction'da olmalıdır. */
export async function insertRegion(
  sql: Sql,
  name: string,
  parentId: string | null = null,
  values: Row = {},
): Promise<string> {
  const slug = `${name.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}-${randomUUID().slice(0, 8)}`;
  return sql.begin(async (tx) => {
    const [region] = await tx<{ id: string }[]>`
      INSERT INTO regions ${tx({ parentId, ...values })} RETURNING id`;
    await tx`INSERT INTO region_translations (region_id, locale, name, slug) VALUES (${region!.id}, 'tr', ${name}, ${slug})`;
    return region!.id;
  });
}

/** İşlemi yapan kullanıcı adına transaction (API'nin her yazma işleminde yaptığı gibi). */
export async function asActor<T>(
  sql: Sql,
  actorId: string,
  fn: (tx: TransactionSql) => Promise<T>,
): Promise<T> {
  return sql.begin(async (tx) => {
    await tx`SELECT set_config('app.actor_id', ${actorId}, true)`;
    return fn(tx);
  }) as Promise<T>;
}

/** Kurulum/CLI modu: yetki tablolarına işlemi yapan olmadan yazılabilir (son Super Admin kuralı yine geçerli). */
export async function asSystem<T>(sql: Sql, fn: (tx: TransactionSql) => Promise<T>): Promise<T> {
  return sql.begin(async (tx) => {
    await tx`SELECT set_config('app.authz_system', 'on', true)`;
    return fn(tx);
  }) as Promise<T>;
}

export async function insertUser(
  sql: Sql,
  email: string,
  fullName = "Test Kullanıcı",
): Promise<string> {
  return asSystem(sql, async (tx) => {
    const [row] = await tx<{ id: string }[]>`
      INSERT INTO users (email, full_name) VALUES (${email}, ${fullName}) RETURNING id`;
    return row!.id;
  });
}

/** Ödeme defterine kayıt (rezervasyonun alınan tutarı yalnız defterden değişir). */
export async function recordPayment(
  sql: Sql,
  reservationId: string,
  amountTryMinor: number,
  kind:
    "payment" | "refund" | "deposit_received" | "deposit_returned" | "deposit_withheld" = "payment",
): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    INSERT INTO reservation_payments (reservation_id, kind, amount_try_minor, received_on)
    VALUES (${reservationId}, ${kind}, ${amountTryMinor}, CURRENT_DATE) RETURNING id`;
  return row!.id;
}
