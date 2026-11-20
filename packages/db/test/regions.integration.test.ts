import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createTestDatabase,
  insertRegion,
  insertVilla,
  pgErrorCode,
  TEST_DATABASE_URL,
  type TestDatabase,
} from "./harness.ts";

/**
 * HİYERARŞİK BÖLGELER (ADR 0009). Ağaç bütünlüğü veritabanında zorlanır:
 * path/depth yalnız trigger'larca yazılır, döngü ve 6 seviye sınırı reddedilir,
 * taşımada alt ağacın yolu aynı transaction'da güncellenir.
 */
describe.skipIf(!TEST_DATABASE_URL)("bölge ağacı", () => {
  let db: TestDatabase;
  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(() => db?.drop());

  const pathOf = async (id: string) => {
    const [row] = await db.sql<{ path: string[]; depth: number }[]>`
      SELECT path, depth FROM regions WHERE id = ${id}`;
    return row!;
  };

  it("yol ve derinlik üst bölgeden hesaplanır", async () => {
    const antalya = await insertRegion(db.sql, "Antalya");
    const kas = await insertRegion(db.sql, "Kas", antalya);
    const kalkan = await insertRegion(db.sql, "Kalkan", kas);
    expect(await pathOf(antalya)).toEqual({ path: [antalya], depth: 0 });
    expect(await pathOf(kalkan)).toEqual({ path: [antalya, kas, kalkan], depth: 2 });
  });

  it("yol/derinlik uygulamadan değiştirilemez ve elle verilen değer yok sayılır", async () => {
    const root = await insertRegion(db.sql, "Kok", null, { depth: 3 });
    expect((await pathOf(root)).depth).toBe(0);
    expect(
      await pgErrorCode(
        db.sql`UPDATE regions SET path = ARRAY[gen_random_uuid()] WHERE id = ${root}`,
      ),
    ).toBe("42501");
    expect(await pgErrorCode(db.sql`UPDATE regions SET depth = 1 WHERE id = ${root}`)).toBe(
      "42501",
    );
  });

  it("taşıma tüm alt ağacın yolunu günceller", async () => {
    const a = await insertRegion(db.sql, "A");
    const b = await insertRegion(db.sql, "B");
    const a1 = await insertRegion(db.sql, "A1", a);
    const a11 = await insertRegion(db.sql, "A11", a1);
    await db.sql`UPDATE regions SET parent_id = ${b} WHERE id = ${a1}`;
    expect(await pathOf(a1)).toEqual({ path: [b, a1], depth: 1 });
    expect(await pathOf(a11)).toEqual({ path: [b, a1, a11], depth: 2 });
    await db.sql`UPDATE regions SET parent_id = NULL WHERE id = ${a1}`;
    expect(await pathOf(a11)).toEqual({ path: [a1, a11], depth: 1 });
  });

  it("döngü reddedilir (kendi altına veya kendisine taşınamaz)", async () => {
    const a = await insertRegion(db.sql, "D1");
    const b = await insertRegion(db.sql, "D2", a);
    const c = await insertRegion(db.sql, "D3", b);
    expect(await pgErrorCode(db.sql`UPDATE regions SET parent_id = ${c} WHERE id = ${a}`)).toBe(
      "23514",
    );
    expect(await pgErrorCode(db.sql`UPDATE regions SET parent_id = ${a} WHERE id = ${a}`)).toBe(
      "23514",
    );
  });

  it("en fazla 6 seviye: yeni alt bölge ve alt ağaç taşıması sınırı aşamaz", async () => {
    let parent: string | null = null;
    const chain: string[] = [];
    for (let i = 0; i < 6; i++) {
      parent = await insertRegion(db.sql, `S${i}`, parent);
      chain.push(parent);
    }
    expect(await pgErrorCode(insertRegion(db.sql, "S6", parent))).toBe("23514");
    // 2 seviyeli bir alt ağaç 5. seviyedeki düğümün altına taşınamaz.
    const x = await insertRegion(db.sql, "X");
    await insertRegion(db.sql, "X1", x);
    expect(
      await pgErrorCode(db.sql`UPDATE regions SET parent_id = ${chain[4]!} WHERE id = ${x}`),
    ).toBe("23514");
    await db.sql`UPDATE regions SET parent_id = ${chain[3]!} WHERE id = ${x}`;
  });

  it("olmayan üst bölge reddedilir", async () => {
    expect(
      await pgErrorCode(insertRegion(db.sql, "Yetim", "00000000-0000-0000-0000-000000000000")),
    ).toBe("23503");
  });

  it("varsayılan dilde adı olmayan bölge oluşturulamaz; ad sonradan silinemez", async () => {
    expect(await pgErrorCode(db.sql`INSERT INTO regions (sort_order) VALUES (1)`)).toBe("23514");
    const id = await insertRegion(db.sql, "Adli");
    expect(await pgErrorCode(db.sql`DELETE FROM region_translations WHERE region_id = ${id}`)).toBe(
      "23514",
    );
  });

  it("varsayılan dil, adı eksik bölge varken değiştirilemez", async () => {
    expect(await pgErrorCode(db.sql`UPDATE site_settings SET default_locale = 'en'`)).toBe("23514");
  });

  it("alt bölgesi veya villası olan bölge silinemez", async () => {
    const parent = await insertRegion(db.sql, "Ust");
    const child = await insertRegion(db.sql, "Alt", parent);
    expect(await pgErrorCode(db.sql`DELETE FROM regions WHERE id = ${parent}`)).toBe("23503");
    await insertVilla(db.sql, { regionId: child });
    expect(await pgErrorCode(db.sql`DELETE FROM regions WHERE id = ${child}`)).toBe("23503");
    const leaf = await insertRegion(db.sql, "Yaprak", parent);
    await db.sql`DELETE FROM regions WHERE id = ${leaf}`;
  });

  it("slug her dilde benzersizdir ve biçimi zorlanır", async () => {
    const a = await insertRegion(db.sql, "Slug A");
    const b = await insertRegion(db.sql, "Slug B");
    await db.sql`INSERT INTO region_translations (region_id, locale, name, slug) VALUES (${a}, 'en', 'A', 'same-slug')`;
    expect(
      await pgErrorCode(
        db.sql`INSERT INTO region_translations (region_id, locale, name, slug) VALUES (${b}, 'en', 'B', 'same-slug')`,
      ),
    ).toBe("23505");
    await db.sql`INSERT INTO region_translations (region_id, locale, name, slug) VALUES (${b}, 'de', 'B', 'same-slug')`;
    expect(
      await pgErrorCode(
        db.sql`UPDATE region_translations SET slug = 'Kötü Slug' WHERE region_id = ${b} AND locale = 'de'`,
      ),
    ).toBe("23514");
  });

  it("üst bölge araması alt bölgelerdeki villaları da bulur (GIN path indeksi)", async () => {
    const antalya = await insertRegion(db.sql, "Antalya Ara");
    const kas = await insertRegion(db.sql, "Kas Ara", antalya);
    const kalkan = await insertRegion(db.sql, "Kalkan Ara", kas);
    const kemer = await insertRegion(db.sql, "Kemer Ara", antalya);
    const other = await insertRegion(db.sql, "Mugla Ara");
    const v1 = await insertVilla(db.sql, { regionId: kalkan });
    const v2 = await insertVilla(db.sql, { regionId: kemer });
    const v3 = await insertVilla(db.sql, { regionId: kas });
    await insertVilla(db.sql, { regionId: other });
    const search = async (root: string) =>
      (
        await db.sql<{ id: string }[]>`
          SELECT v.id FROM villas v JOIN regions r ON r.id = v.region_id
           WHERE r.path @> ARRAY[${root}::uuid] ORDER BY v.id`
      ).map((r) => r.id);
    expect(await search(antalya)).toEqual([v1, v2, v3].sort());
    expect(await search(kas)).toEqual([v1, v3].sort());
  });

  it("etkin aktiflik: pasif üst bölgenin altındakiler sitede görünmez", async () => {
    const root = await insertRegion(db.sql, "Pasif Kok");
    const child = await insertRegion(db.sql, "Pasif Alt", root);
    await db.sql`UPDATE regions SET is_active = false WHERE id = ${root}`;
    const [row] = await db.sql<{ effectivelyActive: boolean }[]>`
      SELECT effectively_active FROM regions_effective WHERE id = ${child}`;
    expect(row!.effectivelyActive).toBe(false);
  });

  it("eşzamanlı çapraz taşıma döngü oluşturamaz (ağaç kilidi)", async () => {
    const a = await insertRegion(db.sql, "Es A");
    const b = await insertRegion(db.sql, "Es B");
    const results = await Promise.allSettled([
      db.sql.begin(async (tx) => {
        await tx`UPDATE regions SET parent_id = ${b} WHERE id = ${a}`;
        await tx`SELECT pg_sleep(0.2)`;
      }),
      db.sql.begin(async (tx) => {
        await tx`SELECT pg_sleep(0.05)`;
        await tx`UPDATE regions SET parent_id = ${a} WHERE id = ${b}`;
      }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rows = await db.sql<{ id: string; path: string[] }[]>`
      SELECT id, path FROM regions WHERE id IN (${a}, ${b})`;
    for (const row of rows) expect(row.path.at(-1)).toBe(row.id);
    expect(rows.some((r) => r.path.length === 1)).toBe(true);
  });
});
