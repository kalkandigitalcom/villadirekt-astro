import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MIGRATIONS_FOLDER, runMigrations } from "../src/migrate.ts";
import {
  createTestDatabase,
  pgErrorCode,
  insertVilla,
  TEST_DATABASE_URL,
  type TestDatabase,
} from "./harness.ts";

describe.skipIf(!TEST_DATABASE_URL)("şema ve migration'lar", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db?.drop());

  it("migration'lar boş veritabanına sıfırdan uygulanır ve tekrar çalıştırmak güvenlidir", async () => {
    await runMigrations(db.url);
    const [row] = await db.sql<
      { count: number }[]
    >`SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations`;
    // Günlükteki her migration bir kez uygulanmış olmalı (Faz 8'den itibaren artımlı migration'lar var).
    const journal = JSON.parse(
      readFileSync(join(MIGRATIONS_FOLDER, "meta/_journal.json"), "utf8"),
    ) as { entries: unknown[] };
    expect(row!.count).toBe(journal.entries.length);
    expect(journal.entries.length).toBeGreaterThanOrEqual(6);
    await runMigrations(db.url); // tekrar: değişiklik yok
    const [again] = await db.sql<
      { count: number }[]
    >`SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations`;
    expect(again!.count).toBe(journal.entries.length);
  });

  it("updated_at kolonu olan HER tabloda güncelleme trigger'ı vardır", async () => {
    const missing = await db.sql<{ tableName: string }[]>`
      SELECT c.table_name
        FROM information_schema.columns c
        JOIN information_schema.tables t ON t.table_name = c.table_name AND t.table_schema = c.table_schema AND t.table_type = 'BASE TABLE'
       WHERE c.table_schema = 'public' AND c.column_name = 'updated_at'
         AND NOT EXISTS (
           SELECT 1 FROM pg_trigger g JOIN pg_class k ON k.oid = g.tgrelid
            WHERE k.relname = c.table_name AND g.tgname = c.table_name || '_set_updated_at'
         )`;
    expect(missing).toEqual([]);
  });

  it("updated_at güncellemede yenilenir", async () => {
    const id = await insertVilla(db.sql);
    await db.sql`UPDATE villas SET updated_at = '2000-01-01' WHERE id = ${id}`;
    const [row] = await db.sql<
      { updatedAt: Date }[]
    >`SELECT updated_at FROM villas WHERE id = ${id}`;
    expect(row!.updatedAt.getUTCFullYear()).toBeGreaterThan(2000);
  });

  it("DEFINER fonksiyon yoktur (yetki uygulamada; VRT-07)", async () => {
    const rows =
      await db.sql`SELECT proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.prosecdef`;
    expect(rows).toEqual([]);
  });

  it("dil referans verisi ve tekil site ayarı yüklenir", async () => {
    const locales = await db.sql<
      { code: string }[]
    >`SELECT code FROM locales WHERE is_enabled ORDER BY sort_order`;
    expect(locales.map((l) => l.code)).toEqual(["tr", "en", "de"]);
    const settings = await db.sql<
      { id: number; maxStayNights: number; defaultLocale: string }[]
    >`SELECT id, max_stay_nights, default_locale FROM site_settings`;
    expect(settings).toEqual([{ id: 1, maxStayNights: 90, defaultLocale: "tr" }]);
  });
});

describe.skipIf(!TEST_DATABASE_URL)("site ayarları ve diller", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db?.drop());

  it("site ayarları tek satırdır (id = 1)", async () => {
    expect(await pgErrorCode(db.sql`INSERT INTO site_settings DEFAULT VALUES`)).toBe("23505");
    expect(await pgErrorCode(db.sql`INSERT INTO site_settings (id) VALUES (2)`)).toBe("23514");
  });

  it("sistem parametreleri sınırlıdır: azami gece 1–365, ön ödeme 1–10000 bp", async () => {
    expect(await pgErrorCode(db.sql`UPDATE site_settings SET max_stay_nights = 0`)).toBe("23514");
    expect(await pgErrorCode(db.sql`UPDATE site_settings SET max_stay_nights = 366`)).toBe("23514");
    expect(await pgErrorCode(db.sql`UPDATE site_settings SET prepayment_rate_bp = 0`)).toBe(
      "23514",
    );
    await db.sql`UPDATE site_settings SET max_stay_nights = 120`;
  });

  it("varsayılan dil kapatılamaz ve silinemez", async () => {
    expect(await pgErrorCode(db.sql`UPDATE locales SET is_enabled = false WHERE code = 'tr'`)).toBe(
      "23514",
    );
    expect(await pgErrorCode(db.sql`DELETE FROM locales WHERE code = 'tr'`)).toBe("23514");
    await db.sql`UPDATE locales SET is_enabled = false WHERE code = 'de'`;
  });

  it("varsayılan dil yalnız aktif bir dile değiştirilebilir", async () => {
    expect(await pgErrorCode(db.sql`UPDATE site_settings SET default_locale = 'de'`)).toBe("23514");
    await db.sql`UPDATE site_settings SET default_locale = 'en'`;
    await db.sql`UPDATE locales SET is_enabled = false WHERE code = 'tr'`;
  });

  it("çeviri yalnız tanımlı bir dilde olabilir (dil listesi tek yerde; VRT-04)", async () => {
    const villaId = await insertVilla(db.sql);
    expect(
      await pgErrorCode(
        db.sql`INSERT INTO villa_translations (villa_id, locale, title, slug) VALUES (${villaId}, 'fr', 'Villa', 'villa')`,
      ),
    ).toBe("23503");
    await db.sql`INSERT INTO locales (code) VALUES ('fr')`;
    await db.sql`INSERT INTO villa_translations (villa_id, locale, title, slug) VALUES (${villaId}, 'fr', 'Villa', 'villa')`;
  });
});

describe.skipIf(!TEST_DATABASE_URL)("denetim kaydı", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db?.drop());

  it("güncellenemez ve silinemez; yalnız saklama işi silebilir", async () => {
    const [row] = await db.sql<
      { id: string }[]
    >`INSERT INTO audit_events (action) VALUES ('villa.update') RETURNING id`;
    expect(
      await pgErrorCode(db.sql`UPDATE audit_events SET action = 'x' WHERE id = ${row!.id}`),
    ).toBe("42501");
    expect(await pgErrorCode(db.sql`DELETE FROM audit_events WHERE id = ${row!.id}`)).toBe("42501");
    await db.sql.begin(async (tx) => {
      await tx`SET LOCAL app.audit_retention = 'on'`;
      await tx`DELETE FROM audit_events WHERE id = ${row!.id}`;
    });
    const left = await db.sql`SELECT 1 FROM audit_events WHERE id = ${row!.id}`;
    expect(left).toEqual([]);
  });
});

describe.skipIf(!TEST_DATABASE_URL)("fiyat ve indirim dönemleri", () => {
  let db: TestDatabase;
  let villaId: string;
  beforeAll(async () => {
    db = await createTestDatabase();
    villaId = await insertVilla(db.sql);
  });
  afterAll(() => db?.drop());

  const price = (period: string, amount = 1_000_000) =>
    db.sql`INSERT INTO villa_prices (villa_id, period, nightly_minor, currency) VALUES (${villaId}, ${period}, ${amount}, 'TRY')`;

  it("aynı villada çakışan fiyat dönemi reddedilir; uç uca dönem kabul edilir (FYT-06)", async () => {
    await price("[2026-10-01,2026-10-11)");
    expect(await pgErrorCode(price("[2026-10-10,2026-10-20)"))).toBe("23P01");
    await price("[2026-10-11,2026-10-20)");
  });

  it("başka villanın aynı dönemi serbesttir", async () => {
    const other = await insertVilla(db.sql);
    await db.sql`INSERT INTO villa_prices (villa_id, period, nightly_minor, currency) VALUES (${other}, '[2026-10-01,2026-10-11)', 1, 'TRY')`;
  });

  it("boş, sonsuz veya negatif tutarlı dönem reddedilir", async () => {
    expect(await pgErrorCode(price("[2026-12-01,2026-12-01)"))).toBe("23514");
    expect(await pgErrorCode(price("[2026-12-01,)"))).toBe("23514");
    expect(await pgErrorCode(price("[2026-12-01,2026-12-05)", -1))).toBe("23514");
  });

  it("indirim biçimi: percent yalnız oran, fixed yalnız tutar + para birimi", async () => {
    const ins = (
      kind: string,
      bp: number | null,
      fixed: number | null,
      cur: string | null,
      period: string,
    ) =>
      db.sql`INSERT INTO villa_discounts (villa_id, period, kind, percent_bp, fixed_minor, fixed_currency)
             VALUES (${villaId}, ${period}, ${kind}, ${bp}, ${fixed}, ${cur})`;
    await ins("percent", 2000, null, null, "[2026-10-01,2026-10-05)");
    await ins("fixed", null, 500_000, "EUR", "[2026-10-05,2026-10-08)");
    expect(await pgErrorCode(ins("percent", 10_001, null, null, "[2026-11-01,2026-11-05)"))).toBe(
      "23514",
    );
    expect(await pgErrorCode(ins("fixed", null, 500_000, null, "[2026-11-01,2026-11-05)"))).toBe(
      "23514",
    );
    expect(await pgErrorCode(ins("percent", 2000, 1, "TRY", "[2026-11-01,2026-11-05)"))).toBe(
      "23514",
    );
    expect(await pgErrorCode(ins("percent", 1000, null, null, "[2026-10-04,2026-10-06)"))).toBe(
      "23P01",
    );
  });

  it("havuz ısıtma ayları yalnız 1–12; komisyon oranı 0–10000 bp", async () => {
    expect(
      await pgErrorCode(
        db.sql`UPDATE villas SET pool_heating_months = '{1,13}' WHERE id = ${villaId}`,
      ),
    ).toBe("23514");
    await db.sql`UPDATE villas SET pool_heating_months = '{1,2,12}' WHERE id = ${villaId}`;
    expect(
      await pgErrorCode(db.sql`UPDATE villas SET commission_rate_bp = 10001 WHERE id = ${villaId}`),
    ).toBe("23514");
  });
});
