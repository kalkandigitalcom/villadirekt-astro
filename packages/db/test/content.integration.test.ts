import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createTestDatabase,
  pgErrorCode,
  TEST_DATABASE_URL,
  type TestDatabase,
} from "./harness.ts";

/** Faz 8 içerik ve medya kuralları (migration 0005, ADR 0016). */
describe.skipIf(!TEST_DATABASE_URL)("içerik ve medya kuralları", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db?.drop());

  it("medya varlığı silinince tüm dosyaları silme kuyruğuna girer; kayda bağlıysa bağ kopar", async () => {
    const [a] = await db.sql<{ id: string }[]>`
      INSERT INTO media_assets (purpose, status, file_base, original_key, variants, width, height)
      VALUES ('site_logo', 'ready', 'logo', 'originals/assets/x', '[{"key":"site/x/logo-320.webp","width":320,"height":80}]', 320, 80)
      RETURNING id`;
    await db.sql`UPDATE site_settings SET site_logo_asset_id = ${a!.id}`;
    await db.sql`DELETE FROM media_assets WHERE id = ${a!.id}`;
    const queued = await db.sql<
      { bucket: string; key: string }[]
    >`SELECT bucket, key FROM storage_deletions ORDER BY key`;
    expect(queued).toEqual(
      [
        { bucket: "private", key: "originals/assets/x" },
        { bucket: "public", key: "site/x/logo-320.webp" },
        { bucket: "private", key: `uploads/${a!.id}` },
      ].sort((x, y) => x.key.localeCompare(y.key)),
    );
    const [s] = await db.sql<
      { logo: string | null }[]
    >`SELECT site_logo_asset_id AS logo FROM site_settings`;
    expect(s!.logo).toBeNull();
  });

  it("hazır varlık biçimi zorunlu; yanlış amaç enum'u reddedilir", async () => {
    expect(
      await pgErrorCode(
        db.sql`INSERT INTO media_assets (purpose, status, file_base) VALUES ('page_cover', 'ready', 'x')`,
      ),
    ).toBe("23514");
    expect(
      await pgErrorCode(
        db.sql`INSERT INTO media_assets (purpose, file_base) VALUES ('bilinmeyen', 'x')`,
      ),
    ).toBe("22P02");
  });

  it("menü: blog kaynağı kayıtsız, diğer kaynaklar kayıtlı olmalı; en fazla iki seviye; kaynak silinince öğe kalkar", async () => {
    await db.sql`INSERT INTO menu_items (source_type) VALUES ('blog')`;
    expect(await pgErrorCode(db.sql`INSERT INTO menu_items (source_type) VALUES ('page')`)).toBe(
      "23514",
    );
    expect(
      await pgErrorCode(db.sql`INSERT INTO menu_items (source_type, href) VALUES ('custom', NULL)`),
    ).toBe("23514");

    const [page] = await db.sql<{ id: string }[]>`INSERT INTO pages DEFAULT VALUES RETURNING id`;
    const [root] = await db.sql<
      { id: string }[]
    >`INSERT INTO menu_items (source_type, href) VALUES ('custom', '/tr/') RETURNING id`;
    const [child] = await db.sql<{ id: string }[]>`
      INSERT INTO menu_items (parent_id, source_type, source_id) VALUES (${root!.id}, 'page', ${page!.id}) RETURNING id`;
    expect(
      await pgErrorCode(
        db.sql`INSERT INTO menu_items (parent_id, source_type) VALUES (${child!.id}, 'blog')`,
      ),
    ).toBe("23514");
    // Alt öğesi olan kök başka öğenin altına taşınamaz (üçüncü seviye oluşurdu)
    const [other] = await db.sql<
      { id: string }[]
    >`INSERT INTO menu_items (source_type) VALUES ('blog') RETURNING id`;
    expect(
      await pgErrorCode(
        db.sql`UPDATE menu_items SET parent_id = ${other!.id} WHERE id = ${root!.id}`,
      ),
    ).toBe("23514");

    await db.sql`DELETE FROM pages WHERE id = ${page!.id}`;
    const left = await db.sql`SELECT 1 FROM menu_items WHERE id = ${child!.id}`;
    expect(left).toHaveLength(0);
  });

  it("blog kategorisi silinince yazı kategorisiz kalır, menü öğesi kalkar; slug dil içinde benzersiz ve biçimli", async () => {
    const [cat] = await db.sql<
      { id: string }[]
    >`INSERT INTO blog_categories DEFAULT VALUES RETURNING id`;
    await db.sql`INSERT INTO blog_category_translations (category_id, locale, name, slug) VALUES (${cat!.id}, 'tr', 'Rehber', 'rehber')`;
    expect(
      await pgErrorCode(
        db.sql`INSERT INTO blog_category_translations (category_id, locale, name, slug) VALUES (${cat!.id}, 'en', 'Guide', 'Kötü Slug')`,
      ),
    ).toBe("23514");
    const [cat2] = await db.sql<
      { id: string }[]
    >`INSERT INTO blog_categories DEFAULT VALUES RETURNING id`;
    expect(
      await pgErrorCode(
        db.sql`INSERT INTO blog_category_translations (category_id, locale, name, slug) VALUES (${cat2!.id}, 'tr', 'X', 'rehber')`,
      ),
    ).toBe("23505");
    const [post] = await db.sql<
      { id: string }[]
    >`INSERT INTO blog_posts (category_id) VALUES (${cat!.id}) RETURNING id`;
    const [item] = await db.sql<
      { id: string }[]
    >`INSERT INTO menu_items (source_type, source_id) VALUES ('blog_category', ${cat!.id}) RETURNING id`;
    await db.sql`DELETE FROM blog_categories WHERE id = ${cat!.id}`;
    const [p] = await db.sql<
      { categoryId: string | null }[]
    >`SELECT category_id FROM blog_posts WHERE id = ${post!.id}`;
    expect(p!.categoryId).toBeNull();
    expect(await db.sql`SELECT 1 FROM menu_items WHERE id = ${item!.id}`).toHaveLength(0);
  });

  it("paylaşım listesi token hash'i benzersiz; düz token kolonu yok", async () => {
    await db.sql`INSERT INTO shared_villa_lists (token_hash, villa_ids) VALUES ('h1', ARRAY[gen_random_uuid()])`;
    expect(
      await pgErrorCode(
        db.sql`INSERT INTO shared_villa_lists (token_hash, villa_ids) VALUES ('h1', ARRAY[gen_random_uuid()])`,
      ),
    ).toBe("23505");
    const cols = await db.sql<
      { column_name: string }[]
    >`SELECT column_name FROM information_schema.columns WHERE table_name = 'shared_villa_lists'`;
    expect(cols.map((c) => c.column_name)).not.toContain("token");
  });
});
