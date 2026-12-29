import {
  blogCategories,
  blogCategoryTranslations,
  blogPosts,
  villaImages,
  villas,
} from "@villa/db/schema";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createRegion, createVilla, expectStatus, json, uploadImage } from "./fixtures.ts";
import {
  bootstrapSuperAdmin,
  createTestEnv,
  ensureSession,
  hasInfra,
  type LoggedIn,
  type TestEnv,
} from "./harness.ts";

/**
 * Seçim kartları her villanın KENDİ fotoğrafını ve bölgesini gösterir. (Tek tablolu sorguda `${villas.id}` alt sorgunun
 * içinde öneksiz "id"ye dönüşüp yanlış satıra bağlanabiliyor; iki villa ve iki bölge bunu yakalar.)
 */
describe.skipIf(!hasInfra)("Villa kartlarında fotoğraf ve bölge", () => {
  let env: TestEnv;
  let root: LoggedIn;
  const made: { id: string; name: string; region: string; key: string }[] = [];
  beforeAll(async () => {
    env = await createTestEnv();
    root = await bootstrapSuperAdmin(env);
    for (const [name, region] of [
      ["Villa Bir", "Bodrum"],
      ["Villa İki", "Kalkan"],
    ] as const) {
      const v = await createVilla(root, name, await createRegion(root, region));
      const { imageId } = await uploadImage(env, root, v.id);
      const key = `foto/${region}-800.webp`;
      await env.database.db
        .update(villaImages)
        .set({
          status: "ready",
          isCover: true,
          variants: [{ width: 800, height: 533, key, bytes: 1 }],
        })
        .where(eq(villaImages.id, imageId));
      made.push({ id: v.id, name, region, key });
    }
    await env.database.db.execute(sql`ALTER TABLE villas DISABLE TRIGGER USER`);
    await env.database.db.update(villas).set({ isActive: true });
    await env.database.db.execute(sql`ALTER TABLE villas ENABLE TRIGGER USER`);
  });
  afterAll(() => env?.close());
  beforeEach(() => ensureSession(env, root));

  it("paylaşım listesi araması", async () => {
    type Row = { id: string; regionName: string | null; coverUrl: string | null };
    const found = await json<{ items: Row[] }>(
      await expectStatus(await root.client.get("/shared-lists/search"), 200),
    );
    for (const m of made)
      expect(found.items.find((x) => x.id === m.id)).toMatchObject({
        regionName: m.region,
        coverUrl: expect.stringContaining(m.key),
      });
  });

  it("anasayfa villaları", async () => {
    const saved = await root.client.put("/homepage-villas", {
      mode: "manual",
      villaIds: made.map((m) => m.id),
    });
    expect(saved.status).toBeLessThan(300);
    const text = await (await root.client.get("/homepage-villas")).text();
    for (const m of made) expect(text).toContain(m.key);
    expect(text).toContain('"regionName":"Bodrum"');
    expect(text).toContain('"regionName":"Kalkan"');
  });

  it("yorumda villa adı, blog yazısında kategori adı ve kategorideki yazı sayısı", async () => {
    for (const m of made)
      expect(
        (
          await root.client.post("/reviews", {
            villaId: m.id,
            guestName: `Misafir ${m.name}`,
            rating: 5,
            comment: "Test yorumu",
          })
        ).status,
      ).toBeLessThan(300);
    const { items } = await json<{ items: { guestName: string; villaTitle: string }[] }>(
      await expectStatus(await root.client.get("/reviews?status=approved"), 200),
    );
    expect(items.map((r) => [r.guestName, r.villaTitle]).sort()).toEqual(
      made.map((m) => [`Misafir ${m.name}`, m.name]).sort(),
    );

    const five = await json<{
      total: number;
      items: { villaId: string; villaPhoto: string }[];
      counts: { stars: number[] };
    }>(await expectStatus(await root.client.get("/reviews?status=approved&rating=5"), 200));
    expect(five.counts.stars).toEqual([0, 0, 0, 0, 2]);
    expect(five.total).toBe(2);
    for (const x of five.items)
      expect(x.villaPhoto).toContain(made.find((m) => m.id === x.villaId)!.key);
    const four = await json<{ total: number }>(
      await expectStatus(await root.client.get("/reviews?status=approved&rating=4"), 200),
    );
    expect(four.total).toBe(0);

    const { db } = env.database;
    for (const [name, posts] of [
      ["Gezi", 2],
      ["Rehber", 1],
    ] as const) {
      const [cat] = await db.insert(blogCategories).values({}).returning({ id: blogCategories.id });
      await db
        .insert(blogCategoryTranslations)
        .values({ categoryId: cat!.id, locale: "tr", name, slug: name.toLowerCase() });
      for (let i = 0; i < posts; i++)
        await db.insert(blogPosts).values({ categoryId: cat!.id, author: name });
    }
    const cats = await json<{ items: { name: string; postCount: number }[] }>(
      await expectStatus(await root.client.get("/blog/categories"), 200),
    );
    expect(cats.items.map((c) => [c.name, c.postCount]).sort()).toEqual([
      ["Gezi", 2],
      ["Rehber", 1],
    ]);
    const posts = await json<{ items: { author: string; categoryName: string }[] }>(
      await expectStatus(await root.client.get("/blog/posts"), 200),
    );
    expect(posts.items).toHaveLength(3);
    for (const x of posts.items) expect(x.categoryName).toBe(x.author);
  });
});
