import { runMigrations } from "@villa/db";

/**
 * ÜRETİM MIGRATION GİRİŞ NOKTASI: `node dist/migrate.js` — API kapsayıcısı başlamadan önce çalışır.
 * Klasör imajdaki `packages/db/migrations` (MIGRATIONS_DIR ile değiştirilebilir). Uygulanmışlar atlanır;
 * bir migration başarısız olursa geri alınır ve çıkış kodu 1 olur (yeni sürüm açılmaz).
 */
const url = process.env["DATABASE_URL"];
if (!url) {
  console.error("DATABASE_URL tanımlı değil");
  process.exit(2);
}
const folder =
  process.env["MIGRATIONS_DIR"] ??
  new URL("../../../packages/db/migrations", import.meta.url).pathname;
await runMigrations(url, folder);
console.warn(JSON.stringify({ level: "info", msg: "migrations applied", folder }));
