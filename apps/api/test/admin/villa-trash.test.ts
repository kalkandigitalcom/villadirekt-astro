import { storageDeletions, villaImages, villas } from "@villa/db/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createVilla, expectStatus, json, uploadImage } from "./fixtures.ts";
import {
  auditActions,
  bootstrapSuperAdmin,
  createTestEnv,
  ensureSession,
  hasInfra,
  inviteUser,
  type LoggedIn,
  type TestEnv,
} from "./harness.ts";

interface TrashRow {
  id: string;
  realTitle: string | null;
  deletedAt: string;
  deletedBy: string | null;
  imageCount: number;
  reservationCount: number;
  canPurge: boolean;
}

/** Villa çöp kutusu: liste, geri yükleme, kalıcı silme (rezervasyonu olan silinemez). */
describe.skipIf(!hasInfra)("Villa çöp kutusu", () => {
  let env: TestEnv;
  let root: LoggedIn;
  let editor: LoggedIn;

  beforeAll(async () => {
    env = await createTestEnv();
    root = await bootstrapSuperAdmin(env);
    editor = await inviteUser(env, root.client, "editor-cop@example.com", ["editor"]);
  });
  afterAll(() => env?.close());
  beforeEach(async () => {
    for (const u of [root, editor]) await ensureSession(env, u);
  });

  const trash = async () =>
    (
      await json<{ items: TrashRow[] }>(
        await expectStatus(await root.client.get("/villas/trash"), 200),
      )
    ).items;

  it("silinen villa listede; geri yüklenince taslak olarak döner ve listeden çıkar", async () => {
    const v = await createVilla(root, "Çöp Villa");
    expect(await trash()).toEqual([]);
    await expectStatus(await root.client.delete(`/villas/${v.id}`), 204);
    const [row] = await trash();
    expect(row).toMatchObject({
      id: v.id,
      realTitle: "Çöp Villa",
      deletedBy: "Kök Yönetici",
      canPurge: true,
    });
    await expectStatus(await root.client.post(`/villas/${v.id}/restore`), 200);
    expect((await trash()).map((r) => r.id)).not.toContain(v.id);
    const [back] = await env.database.db.select().from(villas).where(eq(villas.id, v.id));
    expect(back).toMatchObject({ deletedAt: null, isActive: false });
  });

  it("kalıcı silme: yalnız çöp kutusundan, görseller silme kuyruğuna girer, denetlenir; Editör silemez", async () => {
    const v = await createVilla(root, "Kalıcı Villa");
    const { imageId } = await uploadImage(env, root, v.id);
    expect((await root.client.delete(`/villas/${v.id}/permanent`)).status).toBe(409); // çöpte değil
    await expectStatus(await root.client.delete(`/villas/${v.id}`), 204);
    expect((await editor.client.delete(`/villas/${v.id}/permanent`)).status).toBe(403);
    await expectStatus(await root.client.delete(`/villas/${v.id}/permanent`), 204);
    expect(await env.database.db.select().from(villas).where(eq(villas.id, v.id))).toHaveLength(0);
    expect(
      await env.database.db.select().from(villaImages).where(eq(villaImages.id, imageId)),
    ).toHaveLength(0);
    // Dosyalar silindi (kuyruk boşaltıldı) — depoda bu villaya ait nesne kalmadı.
    expect([...env.storage.objects.keys()].some((k) => k.includes(v.id))).toBe(false);
    expect(await env.database.db.select().from(storageDeletions)).toHaveLength(0);
    expect((await auditActions(env, "villa.purge")).map((a) => a.entity_id)).toContain(v.id);
    expect((await root.client.delete(`/villas/${v.id}/permanent`)).status).toBe(404);
  });

  it("rezervasyonu olan villa kalıcı silinemez (kayıtlar korunur)", async () => {
    const v = await createVilla(root, "Rezervasyonlu Villa");
    await env.database.db.update(villas).set({ maxGuests: 6 }).where(eq(villas.id, v.id));
    await expectStatus(
      await root.client.post(`/villas/${v.id}/prices`, {
        firstNight: "2027-01-01",
        lastNight: "2027-12-30",
        nightlyAmount: "5000",
        currency: "TRY",
      }),
      201,
    );
    await expectStatus(
      await root.client.post("/reservations", {
        villaId: v.id,
        checkIn: "2027-08-10",
        checkOut: "2027-08-15",
        guestName: "Kayıtlı Misafir",
        phone: "+90 532 999 00 77",
        email: "kayitli@example.com",
        guests: 2,
      }),
      201,
    );
    await expectStatus(await root.client.delete(`/villas/${v.id}`), 204);
    const row = (await trash()).find((r) => r.id === v.id);
    expect(row).toMatchObject({ reservationCount: 1, canPurge: false });
    const res = await root.client.delete(`/villas/${v.id}/permanent`);
    expect(res.status).toBe(409);
    expect(await env.database.db.select().from(villas).where(eq(villas.id, v.id))).toHaveLength(1);
  });
});
