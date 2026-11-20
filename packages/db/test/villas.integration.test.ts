import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createTestDatabase,
  insertVilla,
  pgErrorCode,
  TEST_DATABASE_URL,
  type TestDatabase,
} from "./harness.ts";

/** Villa yayını ve görsel dosyaları (ADR 0012) — veritabanı garantileri. */
describe.skipIf(!TEST_DATABASE_URL)("villa yayını ve görseller", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db?.drop());

  const translate = (villaId: string, locale: string, slug: string) =>
    db.sql`INSERT INTO villa_translations (villa_id, locale, title, slug) VALUES (${villaId}, ${locale}, 'Villa', ${slug})`;

  it("yeni villa taslak (pasif) başlar", async () => {
    const id = await insertVilla(db.sql);
    const [row] = await db.sql<{ isActive: boolean; revision: number }[]>`
      SELECT is_active, revision FROM villas WHERE id = ${id}`;
    expect(row).toEqual({ isActive: false, revision: 1 });
  });

  it("varsayılan dilde başlığı olmayan villa yayına alınamaz; yayındaki villanın o çevirisi silinemez", async () => {
    const id = await insertVilla(db.sql);
    await translate(id, "en", "only-english");
    expect(await pgErrorCode(db.sql`UPDATE villas SET is_active = true WHERE id = ${id}`)).toBe(
      "23514",
    );
    await translate(id, "tr", "turkce-villa");
    await db.sql`UPDATE villas SET is_active = true WHERE id = ${id}`;
    expect(
      await pgErrorCode(
        db.sql`DELETE FROM villa_translations WHERE villa_id = ${id} AND locale = 'tr'`,
      ),
    ).toBe("23514");
    await db.sql`DELETE FROM villa_translations WHERE villa_id = ${id} AND locale = 'en'`;
  });

  it("silinmiş (soft delete) villa aktif olamaz", async () => {
    const id = await insertVilla(db.sql);
    expect(
      await pgErrorCode(
        db.sql`UPDATE villas SET deleted_at = now(), is_active = true WHERE id = ${id}`,
      ),
    ).toBe("23514");
  });

  it("yalnız hazır görsel kapak olabilir; hazır görselin dosya bilgileri zorunlu; villa başına tek kapak", async () => {
    const villa = await insertVilla(db.sql);
    expect(
      await pgErrorCode(
        db.sql`INSERT INTO villa_images (villa_id, file_base, is_cover) VALUES (${villa}, 'v-0001', true)`,
      ),
    ).toBe("23514");
    expect(
      await pgErrorCode(
        db.sql`INSERT INTO villa_images (villa_id, file_base, status) VALUES (${villa}, 'v-0001', 'ready')`,
      ),
    ).toBe("23514");
    const ready = (n: number, cover: boolean) => db.sql`
      INSERT INTO villa_images (villa_id, file_base, status, original_key, variants, width, height, is_cover)
      VALUES (${villa}, ${`v-000${n}`}, 'ready', ${`originals/${n}`}, '[{"width":800,"key":"villas/x/800.webp"}]', 1600, 1000, ${cover})`;
    await ready(1, true);
    expect(await pgErrorCode(ready(2, true))).toBe("23505");
  });

  it("görsel silinince dosyaları silme kuyruğuna girer (villa ile birlikte silinince de)", async () => {
    const villa = await insertVilla(db.sql);
    const [img] = await db.sql<{ id: string }[]>`
      INSERT INTO villa_images (villa_id, file_base, status, original_key, variants, width, height)
      VALUES (${villa}, 'q-0001', 'ready', 'originals/villas/q/1',
              '[{"width":800,"key":"villas/q/1/q-0001-800.webp"},{"width":400,"key":"villas/q/1/q-0001-400.webp"}]', 1600, 1000)
      RETURNING id`;
    await db.sql`INSERT INTO villa_images (villa_id, file_base) VALUES (${villa}, 'q-0002')`;
    await db.sql`DELETE FROM villa_images WHERE id = ${img!.id}`;
    const queued = await db.sql<{ bucket: string; key: string }[]>`
      SELECT bucket, key FROM storage_deletions WHERE key LIKE '%q-0001%' OR key = ${`uploads/${img!.id}`} OR key = 'originals/villas/q/1' ORDER BY key`;
    expect(queued).toEqual([
      { bucket: "private", key: "originals/villas/q/1" },
      { bucket: "private", key: `uploads/${img!.id}` },
      { bucket: "public", key: "villas/q/1/q-0001-400.webp" },
      { bucket: "public", key: "villas/q/1/q-0001-800.webp" },
    ]);
    await db.sql`DELETE FROM villas WHERE id = ${villa}`;
    const [pending] = await db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM storage_deletions WHERE key LIKE 'uploads/%'`;
    expect(pending!.n).toBe(2);
  });

  it("şifreleme anahtarı tablosunda anahtar değil yalnız parmak izi; kimlik 1–255", async () => {
    await db.sql`INSERT INTO encryption_keys (key_id, fingerprint) VALUES (1, 'abc')`;
    expect(
      await pgErrorCode(db.sql`INSERT INTO encryption_keys (key_id, fingerprint) VALUES (0, 'x')`),
    ).toBe("23514");
  });
});
