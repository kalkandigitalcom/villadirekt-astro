import type { WhatsappList, WhatsappSetup } from "@villa/contracts";
import { villaBlocks } from "@villa/db/schema";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createVilla, expectStatus, json } from "./fixtures.ts";
import {
  bootstrapSuperAdmin,
  createTestEnv,
  ensureSession,
  hasInfra,
  inviteUser,
  type LoggedIn,
  type TestEnv,
} from "./harness.ts";

/** WhatsApp villa gruplarından takvim kapatma: cihaz ucu, onay, çakışma, açma, geri alma, kilit. */
describe.skipIf(!hasInfra)("WhatsApp kapatmaları", () => {
  let env: TestEnv;
  let root: LoggedIn;
  let viewer: LoggedIn;
  let villa = "";
  let token = "";
  const JID = "120363000000000001@g.us";
  const OTHER = "120363000000000002@g.us";
  let seq = 0;

  const year = () => new Date(env.clock.ms).getUTCFullYear();
  const sync = (body: unknown, key = token) =>
    env.app.request("/admin/v1/whatsapp/device/sync", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: env.services.adminOrigin,
        ...(key ? { authorization: `Bearer ${key}` } : {}),
      },
      body: JSON.stringify(body),
    });
  const msg = (text: string, extra: object = {}) => ({
    id: `m${++seq}`,
    groupId: JID,
    sender: "Ahmet",
    text,
    sentAt: new Date(env.clock.ms + 1000).toISOString(),
    ...extra,
  });
  const list = async (status = "pending") =>
    json<WhatsappList>(
      await expectStatus(await root.client.get(`/whatsapp/requests?status=${status}`), 200),
    );
  const setup = async () =>
    json<WhatsappSetup>(await expectStatus(await root.client.get("/whatsapp/setup"), 200));
  const blocks = async () =>
    (
      await env.database.db
        .select({ period: villaBlocks.period })
        .from(villaBlocks)
        .where(eq(villaBlocks.villaId, villa))
        .orderBy(asc(villaBlocks.period))
    ).map((b) => b.period);

  beforeAll(async () => {
    env = await createTestEnv();
    root = await bootstrapSuperAdmin(env);
    viewer = await inviteUser(env, root.client, "viewer-wa@example.com", ["viewer"]);
    villa = (await createVilla(root, "Villa Mavi")).id;
  });
  afterAll(() => env?.close());
  beforeEach(async () => {
    await ensureSession(env, root);
    await ensureSession(env, viewer);
  });

  it("kilitliyken Super Admin dışındakilere kapalı; cihaz anahtarsız giremez", async () => {
    expect((await viewer.client.get("/whatsapp/requests")).status).toBe(403);
    expect((await sync({}, "")).status).toBe(401);
    expect((await sync({}, `vwa_${"a".repeat(43)}`)).status).toBe(401);
  });

  it("cihaz grupları bildirir, panel villayı önerir; eşleşmeyen grubun mesajı saklanmaz", async () => {
    const d = await json<{ token: string }>(
      await expectStatus(await root.client.post("/whatsapp/devices", { name: "Ofis Mac" }), 201),
    );
    token = d.token;
    await expectStatus(
      await sync({
        groups: [
          { id: JID, name: "VİLLA MAVİ doluluk 🏖" },
          { id: OTHER, name: "Aile" },
        ],
      }),
      200,
    );
    const s = await setup();
    expect(JSON.stringify(s)).not.toContain(token);
    expect(s.devices).toMatchObject([{ name: "Ofis Mac", kind: "mac", online: true }]);
    const g = s.groups.find((x) => x.name.includes("MAVİ"))!;
    expect(g).toMatchObject({ villaId: null, suggestedVillaId: villa });
    expect(s.groups.find((x) => x.name === "Aile")?.suggestedVillaId).toBeNull();
    expect(await json(await sync({ messages: [msg("5-10 temmuz kapatalım")] }))).toEqual({
      added: 0,
      watch: [],
    });
    await expectStatus(await root.client.put(`/whatsapp/groups/${g.id}`, { villaId: villa }), 200);
    const r = await json<{ watch: { id: string }[] }>(await sync({}));
    expect(r.watch.map((w) => w.id)).toEqual([JID]);
  });

  it("mesajlar takvime dokunmadan öneri olur; aynı mesaj iki kez gelmez, eski mesaj alınmaz", async () => {
    const close = msg("5-10 Temmuz kapatalım");
    const messages = [
      close,
      msg("20-25 temmuz ve 1-4 ağustos dolu"),
      msg("12-19 dolu"),
      msg("5-10 Temmuz müsait mi?"),
      msg("1-5 eylül dolu", { sentAt: new Date(env.clock.ms - 86_400_000).toISOString() }),
      msg("1-5 eylül dolu", { groupId: OTHER }),
    ];
    expect(await json(await sync({ messages }))).toMatchObject({ added: 5 });
    expect(await json(await sync({ messages: [close] }))).toMatchObject({ added: 0 });
    // Mac ve telefon birlikte: aynı mesaj başka kimlikle gelse de bir kez yazılır.
    expect(
      await json(await sync({ messages: [{ ...close, id: "telefon-1", sender: "Ahmet T." }] })),
    ).toMatchObject({ added: 0 });
    const l = await list();
    expect(l.counts).toEqual({ pending: 4, done: 0, ignored: 1 });
    expect(l.items.map((x) => [x.kind, x.firstNight?.slice(5), x.nights, x.calendar])).toEqual([
      ["close", "07-05", 5, "free"],
      ["close", "07-20", 5, "free"],
      ["close", "08-01", 3, "free"],
      ["unclear", undefined, null, null],
    ]);
    expect(l.items[0]).toMatchObject({ villaTitle: "Villa Mavi", sender: "Ahmet", sure: true });
    expect(await blocks()).toEqual([]);
  });

  it("toplu onay, belirsizi elle tamamlama, açmada yalnız istenen günler, geri alma", async () => {
    const y = year();
    const all = (await list()).items;
    expect(
      await json(
        await root.client.post("/whatsapp/requests/apply-all", { ids: all.map((x) => x.id) }),
      ),
    ).toEqual({ applied: 3, left: 1 });
    expect(await blocks()).toEqual([
      `[${y}-07-05,${y}-07-10)`,
      `[${y}-07-20,${y}-07-25)`,
      `[${y}-08-01,${y}-08-04)`,
    ]);
    const unclear = (await list()).items[0]!;
    // 8-14 Temmuz: ilk iki gece zaten kapalı, yalnız kalanı kapanır
    await expectStatus(
      await root.client.post(`/whatsapp/requests/${unclear.id}/apply`, {
        action: "close",
        firstNight: `${y}-07-08`,
        checkOut: `${y}-07-14`,
      }),
      200,
    );
    expect(await blocks()).toContain(`[${y}-07-10,${y}-07-14)`);
    await expectStatus(await root.client.post(`/whatsapp/requests/${unclear.id}/undo`, {}), 200);
    expect((await list()).items).toMatchObject([
      { id: unclear.id, firstNight: `${y}-07-08`, checkOut: `${y}-07-14`, calendar: "partly" },
    ]);
    await expectStatus(await root.client.post(`/whatsapp/requests/${unclear.id}/dismiss`, {}), 200);
    expect(await blocks()).not.toContain(`[${y}-07-10,${y}-07-14)`);

    await sync({ messages: [msg("21-23 temmuz iptal")] });
    const open = (await list()).items[0]!;
    expect(open).toMatchObject({ kind: "open", calendar: "closed" });
    expect(
      await json(await root.client.post("/whatsapp/requests/apply-all", { ids: [open.id] })),
    ).toEqual({ applied: 0, left: 1 });
    await expectStatus(
      await root.client.post(`/whatsapp/requests/${open.id}/apply`, {
        action: "open",
        firstNight: open.firstNight,
        checkOut: open.checkOut,
      }),
      200,
    );
    expect(await blocks()).toEqual([
      `[${y}-07-05,${y}-07-10)`,
      `[${y}-07-20,${y}-07-21)`,
      `[${y}-07-23,${y}-07-25)`,
      `[${y}-08-01,${y}-08-04)`,
    ]);
    expect((await list("done")).items.find((x) => x.kind === "open")?.canUndo).toBe(false);
  });

  it("yapıştırma ve geçme; cihaz silinince anahtarı çalışmaz", async () => {
    expect(
      await json(
        await root.client.post("/whatsapp/paste", {
          villaId: villa,
          text: "[01.01.2027 12:30] Ayşe: 5-10 ekim dolu\n[01.01.2027 12:31] Can: selam",
        }),
      ),
    ).toEqual({ added: 2 });
    const row = (await list()).items[0]!;
    expect(row).toMatchObject({ sender: "Ayşe", groupName: null, kind: "close" });
    await expectStatus(await root.client.post(`/whatsapp/requests/${row.id}/dismiss`, {}), 200);
    expect((await list()).counts.pending).toBe(0);
    await expectStatus(await root.client.post(`/whatsapp/requests/${row.id}/undo`, {}), 200);
    expect((await list()).counts.pending).toBe(1);
    await expectStatus(await root.client.delete(`/whatsapp/requests/${row.id}`), 204);
    expect((await list()).counts.pending).toBe(0);
    const grouped = (await list("done")).items[0]!;
    expect(grouped.pasted).toBe(false);
    expect((await root.client.delete(`/whatsapp/requests/${grouped.id}`)).status).toBe(409);
    const device = (await setup()).devices[0]!;
    await expectStatus(await root.client.delete(`/whatsapp/devices/${device.id}`), 204);
    expect((await sync({})).status).toBe(401);
  });

  it("son bilgisayar gidince bağsız grup adı kalmaz; temizleme takvime dokunmaz", async () => {
    const s = await setup();
    expect(s.groups).toHaveLength(1);
    expect(s.groups[0]?.villaId).toBe(villa);
    expect(s.messages).toBeGreaterThan(0);
    const before = await blocks();
    const d = await json<{ id: string }>(
      await root.client.post("/whatsapp/devices", { name: "x" }),
    );
    expect((await root.client.delete("/whatsapp/data")).status).toBe(409);
    await expectStatus(await root.client.delete(`/whatsapp/devices/${d.id}`), 204);
    await expectStatus(await root.client.delete("/whatsapp/data"), 204);
    expect(await setup()).toEqual({ devices: [], groups: [], messages: 0 });
    expect(before.length).toBeGreaterThan(0);
    expect(await blocks()).toEqual(before);
  });
});
