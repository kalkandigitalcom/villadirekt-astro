import { afterAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { createDatabase } from "../src/index.ts";

/**
 * Gerçek PostgreSQL'e karşı çalışan entegrasyon testi.
 * TEST_DATABASE_URL tanımlı değilse atlanır; CI'da her zaman tanımlıdır.
 */
const url = process.env["TEST_DATABASE_URL"];

describe.skipIf(!url)("createDatabase (PostgreSQL entegrasyonu)", () => {
  const handle = createDatabase({ url: url ?? "", applicationName: "villa-test" });

  afterAll(() => handle.close());

  it("veritabanına bağlanır", async () => {
    expect(await handle.ping()).toBe(true);
  });

  it("date kolonlarını saat diliminden bağımsız 'YYYY-MM-DD' metni olarak döndürür", async () => {
    const rows = await handle.db.execute<{ d: unknown }>(sql`select '2026-03-29'::date as d`);
    expect(rows[0]?.d).toBe("2026-03-29");
  });

  it("btree_gist eklentisi kurulabilir (rezervasyon çakışma kısıtı için gerekli)", async () => {
    await handle.db.execute(sql`create extension if not exists btree_gist`);
    const rows = await handle.db.execute<{ ok: boolean }>(
      sql`select exists(select 1 from pg_extension where extname = 'btree_gist') as ok`,
    );
    expect(rows[0]?.ok).toBe(true);
  });
});
