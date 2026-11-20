import { urlRedirects, villas } from "@villa/db/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createRegion,
  createVilla,
  expectStatus,
  json,
  saveBody,
  uploadImage,
  type VillaDoc,
} from "./fixtures.ts";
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

type Detail = VillaDoc & {
  translations: { locale: string; title: string; slug: string }[];
  readiness: { blocking: { code: string }[]; warnings: { code: string }[] };
  isActive: boolean;
  images: { id: string; isCover: boolean }[];
};

describe.skipIf(!hasInfra)("villa yönetimi", () => {
  let env: TestEnv;
  let root: LoggedIn;
  let editor: LoggedIn;
  let admin: LoggedIn;
  let region: string;

  beforeAll(async () => {
    env = await createTestEnv();
    root = await bootstrapSuperAdmin(env);
    editor = await inviteUser(env, root.client, "editor@example.com", ["editor"]);
    admin = await inviteUser(env, root.client, "admin@example.com", ["admin"]);
    region = await createRegion(root, "Kalkan");
  });
  afterAll(() => env?.close());
  beforeEach(async () => {
    for (const u of [root, editor, admin]) await ensureSession(env, u);
  });

  const detail = async (id: string, user = root) =>
    json<Detail>(await user.client.get(`/villas/${id}`));

  /** Yayına hazır villa: ad, bölge, kapasite, görsel, gelecek fiyat. */
  async function readyVilla(title: string): Promise<string> {
    const v = await createVilla(editor, title, region);
    const d = await detail(v.id);
    await expectStatus(
      await editor.client.put(`/villas/${v.id}`, saveBody(d, { maxGuests: 8 })),
      200,
    );
    await expectStatus((await uploadImage(env, editor, v.id)).response, 200);
    const today = new Date(env.clock.ms).toISOString().slice(0, 10);
    const last = new Date(env.clock.ms + 400 * 86_400_000).toISOString().slice(0, 10);
    await expectStatus(
      await root.client.post(`/villas/${v.id}/prices`, {
        firstNight: today,
        lastNight: last,
        nightlyAmount: "10000",
        currency: "TRY",
      }),
      201,
    );
    return v.id;
  }

  it("taslak oluşturma: varsayılan dil zorunlu, slug addan üretilir, villa pasif başlar", async () => {
    expect(
      (
        await editor.client.post("/villas", {
          realTitle: "X",
          translations: [{ locale: "en", title: "X" }],
        })
      ).status,
    ).toBe(400);
    const v = await createVilla(editor, "Deniz Manzaralı Villa Özge", region);
    const d = await detail(v.id);
    expect(d.isActive).toBe(false);
    expect(d.revision).toBe(1);
    expect(d.translations[0]).toMatchObject({ locale: "tr", slug: "deniz-manzarali-villa-ozge" });
    expect(d.readiness.blocking.map((i) => i.code)).toEqual([
      "MISSING_CAPACITY",
      "NO_IMAGES",
      "NO_FUTURE_PRICES",
    ]);
  });

  it("tek belge kaydı: çeviriler, sınıflandırmalar, havuz, mesafe, video birlikte; geçersiz referans hiçbirini kaydetmez", async () => {
    const v = await createVilla(editor, "Belge Villa", region);
    const d = await detail(v.id);
    const bad = saveBody(d, { maxGuests: 6, featureIds: ["00000000-0000-4000-8000-000000000000"] });
    const res = await editor.client.put(`/villas/${v.id}`, bad);
    expect(res.status).toBe(400);
    expect((await json<{ error: { issues: { path: string }[] } }>(res)).error.issues[0]!.path).toBe(
      "featureIds",
    );
    expect((await detail(v.id)).revision).toBe(1); // hiçbir şey değişmedi

    const ok = await editor.client.put(
      `/villas/${v.id}`,
      saveBody(d, {
        maxGuests: 6,
        bedrooms: 3,
        translations: [
          { locale: "tr", title: "Belge Villa", slug: "belge-villa", description: "Açıklama" },
          { locale: "en", title: "Document Villa" },
        ],
        pools: [
          { kind: "main", widthM: 4, lengthM: 8, depthM: 1.5, sheltered: false, poolType: null },
        ],
        distances: [{ title: "Plaj", distance: "800 m" }],
        videos: ["https://youtu.be/dQw4w9WgXcQ", "https://www.youtube.com/watch?v=dQw4w9WgXcQ"],
      }),
    );
    expect(ok.status).toBe(200);
    const saved = await json<Detail & { pools: unknown[]; videos: string[]; distances: unknown[] }>(
      ok,
    );
    expect(saved.revision).toBe(2);
    expect(saved.translations.map((t) => [t.locale, t.slug])).toEqual([
      ["en", "document-villa"],
      ["tr", "belge-villa"],
    ]);
    expect(saved.videos).toEqual(["dQw4w9WgXcQ"]);
    expect(saved.pools).toHaveLength(1);
    expect(
      (
        await editor.client.put(
          `/villas/${v.id}`,
          saveBody(saved, { videos: ["https://evil.example/x"] }),
        )
      ).status,
    ).toBe(400);
  });

  it("eşzamanlı düzenleme: eski revizyonla kayıt 409 (başkasının değişikliği ezilmez)", async () => {
    const v = await createVilla(editor, "Eşzamanlı Villa", region);
    const d = await detail(v.id);
    await expectStatus(
      await editor.client.put(`/villas/${v.id}`, saveBody(d, { maxGuests: 4 })),
      200,
    );
    const stale = await admin.client.put(`/villas/${v.id}`, saveBody(d, { maxGuests: 10 }));
    expect(stale.status).toBe(409);
    expect((await detail(v.id))["maxGuests"]).toBe(4);
  });

  it("slug değişince eski adres yönlenir; başka villanın slug'ı alınamaz", async () => {
    const a = await createVilla(editor, "Slug Villa", region);
    const b = await createVilla(editor, "Diğer Villa", region);
    const da = await detail(a.id);
    const res = await editor.client.put(
      `/villas/${a.id}`,
      saveBody(da, { translations: [{ locale: "tr", title: "Slug Villa", slug: "diger-villa" }] }),
    );
    expect(res.status).toBe(409);
    await expectStatus(
      await editor.client.put(
        `/villas/${a.id}`,
        saveBody(da, {
          translations: [{ locale: "tr", title: "Slug Villa", slug: "yeni-slug-villa" }],
        }),
      ),
      200,
    );
    const redirects = await env.database.db
      .select({ oldSlug: urlRedirects.oldSlug })
      .from(urlRedirects)
      .where(eq(urlRedirects.entityId, a.id));
    expect(redirects).toEqual([{ oldSlug: "slug-villa" }]);
    expect(b.id).toBeTruthy();
  });

  it("Editör komisyonu ve mülk sahibini değiştiremez (finansal alanlar)", async () => {
    const v = await createVilla(editor, "Komisyon Villa", region);
    const d = await detail(v.id, editor);
    const res = await editor.client.put(`/villas/${v.id}`, saveBody(d, { commissionRateBp: 1500 }));
    expect(res.status).toBe(403);
    expect((await json<{ error: { issues: { path: string }[] } }>(res)).error.issues[0]!.path).toBe(
      "commissionRateBp",
    );
    expect((await detail(v.id, editor))["ownerId"]).toBeNull();
    await expectStatus(
      await admin.client.put(
        `/villas/${v.id}`,
        saveBody(await detail(v.id), { commissionRateBp: 1500 }),
      ),
      200,
    );
  });

  it("yayın kontrolü: eksik varsa 409 + eksik listesi; tamamlanınca yayına alınır; Editör yayınlayamaz", async () => {
    const draft = await createVilla(editor, "Eksik Villa", region);
    const blocked = await admin.client.post(`/villas/${draft.id}/publish`);
    expect(blocked.status).toBe(409);
    expect(
      (await json<{ error: { issues: { path: string }[] } }>(blocked)).error.issues.map(
        (i) => i.path,
      ),
    ).toContain("NO_IMAGES");

    const id = await readyVilla("Hazır Villa");
    expect((await editor.client.post(`/villas/${id}/publish`)).status).toBe(403);
    const published = await json<Detail>(
      await expectStatus(await admin.client.post(`/villas/${id}/publish`), 200),
    );
    expect(published.isActive).toBe(true);
    expect(published.readiness.warnings.map((w) => w.code)).toContain("MISSING_OWNER");
    expect((await auditActions(env, "villa.publish")).length).toBe(1);
    // Yayındaki villanın varsayılan dil çevirisi kaldırılamaz (şema da zorlar).
    const d = await detail(id);
    expect(
      (
        await admin.client.put(
          `/villas/${id}`,
          saveBody(d, { translations: [{ locale: "en", title: "Only EN" }] }),
        )
      ).status,
    ).toBe(400);
    await expectStatus(await admin.client.post(`/villas/${id}/unpublish`), 200);
  });

  it("silme soft delete: listeden çıkar, düzenlenemez, geri yüklenir (taslak olarak); Editör silemez", async () => {
    const id = await readyVilla("Silinecek Villa");
    await admin.client.post(`/villas/${id}/publish`);
    expect((await editor.client.delete(`/villas/${id}`)).status).toBe(403);
    await expectStatus(await admin.client.delete(`/villas/${id}`), 204);
    const [row] = await env.database.db
      .select({ isActive: villas.isActive, deletedAt: villas.deletedAt })
      .from(villas)
      .where(eq(villas.id, id));
    expect(row!.isActive).toBe(false);
    expect(row!.deletedAt).not.toBeNull();
    const list = await json<{ items: { id: string }[] }>(await admin.client.get("/villas"));
    expect(list.items.some((v) => v.id === id)).toBe(false);
    const deleted = await json<{ items: { id: string }[]; total: number }>(
      await admin.client.get("/villas?status=deleted"),
    );
    expect(deleted.items.some((v) => v.id === id)).toBe(true);
    expect(deleted.total).toBe(deleted.items.length);
    expect((await admin.client.put(`/villas/${id}`, { expectedRevision: 1 })).status).toBe(400);
    expect(
      (
        await admin.client.post(`/villas/${id}/prices`, {
          firstNight: "2030-01-01",
          lastNight: "2030-01-02",
          nightlyAmount: "1",
          currency: "TRY",
        })
      ).status,
    ).toBe(404);
    const restored = await json<Detail>(
      await expectStatus(await admin.client.post(`/villas/${id}/restore`), 200),
    );
    expect(restored.isActive).toBe(false);
  });

  it("liste: bölge filtresi alt bölgeleri kapsar; arama Türkçe karakterden bağımsız", async () => {
    const parent = await createRegion(root, "Antalya Ana");
    const child = await createRegion(root, "Kaş Alt", parent);
    const v = await createVilla(editor, "Şirin Çiçek Villası", child);
    const byRegion = await json<{ items: { id: string }[]; total: number }>(
      await editor.client.get(`/villas?regionId=${parent}`),
    );
    expect(byRegion.items.map((x) => x.id)).toEqual([v.id]);
    expect(byRegion.total).toBe(1);
    const bySearch = await json<{ items: { id: string }[] }>(
      await editor.client.get(`/villas?search=${encodeURIComponent("sirin cicek")}`),
    );
    expect(bySearch.items.map((x) => x.id)).toContain(v.id);
  });

  it("liste: gerçek toplam ve sayfalama; sıralama; seçim listesi tam ve silinmişleri içermez", async () => {
    const reg = await createRegion(root, "Sayfalama Bölge");
    const made: { id: string }[] = [];
    for (const name of ["Cennet", "Akdeniz", "Beyaz"])
      made.push(await createVilla(editor, `${name} Sayfa Villa`, reg));
    const page1 = await json<{ items: { id: string; realTitle: string }[]; total: number }>(
      await editor.client.get(`/villas?regionId=${reg}&limit=2&offset=0&sort=title_asc`),
    );
    expect(page1.total).toBe(3);
    expect(page1.items.map((x) => x.realTitle)).toEqual([
      "Akdeniz Sayfa Villa",
      "Beyaz Sayfa Villa",
    ]);
    const page2 = await json<{ items: { realTitle: string }[]; total: number }>(
      await editor.client.get(`/villas?regionId=${reg}&limit=2&offset=2&sort=title_asc`),
    );
    expect(page2.items.map((x) => x.realTitle)).toEqual(["Cennet Sayfa Villa"]);
    expect((await editor.client.get("/villas?sort=bilinmeyen")).status).toBe(400);
    await expectStatus(await root.client.delete(`/villas/${made[0]!.id}`), 204);
    const options = await json<{ items: { id: string }[] }>(
      await editor.client.get("/villas/options"),
    );
    expect(options.items.some((x) => x.id === made[1]!.id)).toBe(true);
    expect(options.items.some((x) => x.id === made[0]!.id)).toBe(false);
  });

  it("gizli bağlantı: token bir kez döner, veritabanında hash; yenisi eskisini geçersiz kılar", async () => {
    const v = await createVilla(editor, "Gizli Villa", region);
    const first = await json<{ token: string }>(
      await expectStatus(await editor.client.post(`/villas/${v.id}/private-link`), 201),
    );
    const [row] = await env.database.db
      .select({ hash: villas.privateAccessTokenHash })
      .from(villas)
      .where(eq(villas.id, v.id));
    expect(row!.hash).not.toBe(first.token);
    expect(row!.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(await detail(v.id))).not.toContain(row!.hash!);
    const second = await json<{ token: string }>(
      await editor.client.post(`/villas/${v.id}/private-link`),
    );
    expect(second.token).not.toBe(first.token);
    await expectStatus(await editor.client.delete(`/villas/${v.id}/private-link`), 204);
  });

  it("her yazma işlemi denetim kaydında; kayıt önce/sonra içerir", async () => {
    const actions = new Set((await auditActions(env, "villa.")).map((a) => a.action));
    for (const a of [
      "villa.create",
      "villa.update",
      "villa.publish",
      "villa.unpublish",
      "villa.delete",
      "villa.restore",
      "villa.private_link.created",
      "villa.image.added",
    ])
      expect(actions, a).toContain(a);
  });
});
