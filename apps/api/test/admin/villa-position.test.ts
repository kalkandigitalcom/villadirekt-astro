import { villas } from "@villa/db/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createVilla, expectStatus, json, saveBody } from "./fixtures.ts";
import {
  auditActions,
  bootstrapSuperAdmin,
  createTestEnv,
  ensureSession,
  hasInfra,
  type LoggedIn,
  type TestEnv,
} from "./harness.ts";

/** Villa sırası: yer değiştirme, araya koyma, numaralar hep 1..N ve tek. */
describe.skipIf(!hasInfra)("Villa sırası", () => {
  let env: TestEnv;
  let root: LoggedIn;
  beforeAll(async () => {
    env = await createTestEnv();
    root = await bootstrapSuperAdmin(env);
  });
  afterAll(() => env?.close());
  beforeEach(() => ensureSession(env, root));

  const list = async () => {
    const r = await json<{
      positions: number;
      items: { id: string; realTitle: string; position: number | null }[];
    }>(await expectStatus(await root.client.get("/villas?status=all&sort=manual&limit=50"), 200));
    expect(r.items.map((v) => v.position)).toEqual(r.items.map((_, i) => i + 1));
    expect(r.positions).toBe(r.items.length);
    return r.items.map((v) => v.realTitle).join("");
  };

  it("yeni villa sona eklenir; yer değiştirme ötekileri oynatmaz; araya koyma kaydırır; geri alınır", async () => {
    const v: Record<string, { id: string }> = {};
    for (const n of ["A", "B", "C", "D", "E"]) v[n] = await createVilla(root, n);
    expect(await list()).toBe("ABCDE");
    const go = async (n: string, position: number, mode: string, status = 200) =>
      expectStatus(
        await root.client.post(`/villas/${v[n]!.id}/position`, { position, mode }),
        status,
      );

    const row = async (id: string) =>
      (await env.database.db.select().from(villas).where(eq(villas.id, id)))[0]!;
    const before = await row(v["E"]!.id);
    expect(await json(await go("E", 2, "swap"))).toEqual({ from: 5, to: 2 });
    expect(await list()).toBe("AECDB");
    // İçerik değişmedi: son güncelleme ve revizyon aynı kalır.
    const after = await row(v["E"]!.id);
    expect(after.updatedAt).toEqual(before.updatedAt);
    expect(after.revision).toBe(before.revision);

    await go("E", 5, "swap");
    expect(await list()).toBe("ABCDE");
    await go("E", 2, "insert");
    expect(await list()).toBe("AEBCD");
    await go("E", 5, "insert");
    expect(await list()).toBe("ABCDE");
    await go("A", 6, "swap", 400);
    await go("A", 0, "swap", 400);

    // Eski kayıtlarda numaralar eşitti (hepsi 0): yine tek ve ardışık numara verilir.
    await env.database.db.update(villas).set({ sortOrder: 0 });
    await list();
    await go("C", 1, "swap");
    expect((await list())[0]).toBe("C");

    // Açık kalmış eski form (sortOrder gönderir) sırayı geri çevirmez.
    const doc = await json<Record<string, unknown>>(await root.client.get(`/villas/${v["C"]!.id}`));
    await expectStatus(
      await root.client.put(`/villas/${v["C"]!.id}`, saveBody(doc, { sortOrder: 4 })),
      200,
    );
    expect((await list())[0]).toBe("C");
    expect((await row(v["C"]!.id)).updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());

    await expectStatus(await root.client.delete(`/villas/${v["C"]!.id}`), 204);
    expect(await list()).toHaveLength(4);
    await go("C", 1, "swap", 404);
    expect((await auditActions(env, "villa.position"))[0]?.entity_id).toBe(v["E"]!.id);
  });
});
