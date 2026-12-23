import { sharedFavoriteLists, villas } from "@villa/db/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cleanup } from "../../src/jobs/maintenance.ts";
import { createVilla, expectStatus, json } from "./fixtures.ts";
import {
  bootstrapSuperAdmin,
  createTestEnv,
  ensureSession,
  hasInfra,
  type LoggedIn,
  type TestEnv,
} from "./harness.ts";

/** Misafir favorileri: kart listesi ve paylaşım bağlantısı. */
describe.skipIf(!hasInfra)("Favoriler — kartlar ve paylaşım", () => {
  let env: TestEnv;
  let root: LoggedIn;

  beforeAll(async () => {
    env = await createTestEnv();
    root = await bootstrapSuperAdmin(env);
  });
  afterAll(() => env?.close());
  beforeEach(() => ensureSession(env, root));

  const ip = { "x-real-ip": "198.51.100.21" };
  const pub = (path: string) => env.app.request(`/public/v1${path}`, { headers: ip });
  const share = (villaIds: unknown) =>
    env.app.request("/public/v1/favorite-lists", {
      method: "POST",
      headers: { ...ip, "content-type": "application/json" },
      body: JSON.stringify({ villaIds }),
    });

  async function publishVilla(title: string) {
    const v = await createVilla(root, title);
    await env.database.db.update(villas).set({ isActive: true }).where(eq(villas.id, v.id));
    return v.id;
  }

  it("kartlar verilen sırayla döner; yayında olmayan ve bilinmeyen villalar düşer; biçimsiz liste 400", async () => {
    const a = await publishVilla("Favori A");
    const b = await publishVilla("Favori B");
    const draft = (await createVilla(root, "Favori Taslak")).id;
    const unknown = "00000000-0000-4000-8000-000000000000";
    const res = await expectStatus(
      await pub(`/favorites/tr/villas?ids=${[b, draft, unknown, a, b].join(",")}`),
      200,
    );
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const body = await json<{ villas: { title: string; path: string }[] }>(res);
    expect(body.villas.map((v) => v.title)).toEqual(["Favori B", "Favori A"]);
    expect(body.villas[0]!.path).toMatch(/^\/tr\/villa\//);
    expect(await json(await pub("/favorites/tr/villas?ids="))).toEqual({ villas: [] });
    expect((await pub("/favorites/tr/villas?ids=bozuk")).status).toBe(400);
    expect((await pub(`/favorites/xx/villas?ids=${a}`)).status).toBe(404);
  });

  it("paylaşım: yalnız yayındaki villalar, sıra korunur, token hash'li saklanır; 30 gün sonra 404 ve temizlik siler", async () => {
    const a = await publishVilla("Paylaşım A");
    const b = await publishVilla("Paylaşım B");
    const draft = (await createVilla(root, "Paylaşım Taslak")).id;
    expect((await share([])).status).toBe(400);
    expect((await share([draft])).status).toBe(400);
    expect((await share(Array.from({ length: 51 }, () => a))).status).toBe(400);

    const created = await json<{ token: string; count: number; expiresAt: string }>(
      await expectStatus(await share([b, draft, a, b]), 201),
    );
    expect(created.count).toBe(2);
    const [row] = await env.database.db.select().from(sharedFavoriteLists);
    expect(row!.token).not.toBe(created.token);
    expect(row!.villaIds).toEqual([b, a]);

    const list = await json<{ total: number; villas: { title: string }[] }>(
      await expectStatus(await pub(`/favorite-lists/tr/${created.token}`), 200),
    );
    expect(list.total).toBe(2);
    expect(list.villas.map((v) => v.title)).toEqual(["Paylaşım B", "Paylaşım A"]);
    expect((await pub("/favorite-lists/tr/bozuk!token")).status).toBe(404);
    expect((await pub(`/favorite-lists/tr/${"x".repeat(43)}`)).status).toBe(404);

    // Paylaşımdan sonra yayından kalkan villa listede görünmez.
    await env.database.db.update(villas).set({ isActive: false }).where(eq(villas.id, a));
    const after = await json<{ total: number; villas: { title: string }[] }>(
      await pub(`/favorite-lists/tr/${created.token}`),
    );
    expect(after.villas.map((v) => v.title)).toEqual(["Paylaşım B"]);

    env.clock.advance(31 * 86_400_000);
    expect((await pub(`/favorite-lists/tr/${created.token}`)).status).toBe(404);
    const result = await cleanup(env.services);
    expect(result["favoriteLists"]).toBe(1);
    expect(await env.database.db.select().from(sharedFavoriteLists)).toHaveLength(0);
  });
});
