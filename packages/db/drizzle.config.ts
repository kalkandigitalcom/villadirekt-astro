import { defineConfig } from "drizzle-kit";

const url = process.env["DATABASE_URL"];
if (!url) {
  throw new Error("DATABASE_URL tanımlı değil (drizzle-kit için gerekli).");
}

/**
 * Migration'lar `drizzle-kit generate` ile şemadan ÜRETİLİR, gözden geçirilir
 * ve repoya commit edilir. Üretimde elle SQL çalıştırılmaz; deploy adımı
 * `pnpm db:migrate` ile uygular. Drizzle'ın ifade edemediği nesneler
 * (EXCLUDE constraint, trigger) `drizzle-kit generate --custom` ile
 * oluşturulan SQL migration'larına yazılır. Bkz. docs/veritabani-tasarimi.md.
 */
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema/index.ts",
  out: "./migrations",
  dbCredentials: { url },
  casing: "snake_case",
  strict: true,
  verbose: true,
});
