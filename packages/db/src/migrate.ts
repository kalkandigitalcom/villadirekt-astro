import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

export const MIGRATIONS_FOLDER = fileURLToPath(new URL("../migrations", import.meta.url));

/**
 * Migration'ları sırayla uygular. Uygulananlar `drizzle.__drizzle_migrations`
 * tablosunda tutulur (eski sistemde ledger yoktu); tekrar çalıştırmak güvenlidir.
 * Bir migration başarısız olursa o migration geri alınır ve hata fırlatılır —
 * deploy durur, yeni sürüm açılmaz.
 */
export async function runMigrations(
  url: string,
  folder: string = MIGRATIONS_FOLDER,
): Promise<void> {
  const client = postgres(url, { max: 1, onnotice: () => undefined });
  try {
    await migrate(drizzle(client), { migrationsFolder: folder });
  } finally {
    await client.end({ timeout: 5 });
  }
}
