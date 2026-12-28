import {
  regionTranslations,
  urlRedirects,
  villaImages,
  villaTypeLinks,
  villas,
} from "@villa/db/schema";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createRegion, createVilla, expectStatus, json, uploadImage } from "./fixtures.ts";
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

interface TreeNode {
  id: string;
  depth: number;
  villaCount: number;
  subtreeVillaCount: number;
  effectivelyActive: boolean;
  photo: { url: string; largeUrl: string; own: boolean } | null;
  translations: { locale: string; name: string; slug: string; description?: string | null }[];
  children: TreeNode[];
}

describe.skipIf(!hasInfra)("bölgeler ve katalog", () => {
  let env: TestEnv;
  let root: LoggedIn;
  let editor: LoggedIn;
  let viewer: LoggedIn;

  beforeAll(async () => {
    env = await createTestEnv();
    root = await bootstrapSuperAdmin(env);
    editor = await inviteUser(env, root.client, "editor@example.com", ["editor"]);
    viewer = await inviteUser(env, root.client, "viewer@example.com", ["viewer"]);
  });
  afterAll(() => env?.close());
  beforeEach(async () => {
    for (const u of [root, editor, viewer]) await ensureSession(env, u);
  });

  const find = (nodes: TreeNode[], id: string): TreeNode | undefined => {
    for (const n of nodes) {
      if (n.id === id) return n;
      const hit = find(n.children, id);
      if (hit) return hit;
    }
    return undefined;
  };
  const tree = async () => json<TreeNode[]>(await root.client.get("/regions"));

  describe("bölge ağacı", () => {
    it("ağaçta fotoğraf: kapağı yoksa alt bölgedeki yayındaki villanınki; ad düzenlemek açıklamayı silmez", async () => {
      const ust = await createRegion(root, "Foto Üst");
      const alt = await createRegion(root, "Foto Alt", ust);
      const v = await createVilla(root, "Foto Villa", alt);
      const { imageId } = await uploadImage(env, root, v.id);
      const { db } = env.database;
      await db
        .update(villaImages)
        .set({
          status: "ready",
          isCover: true,
          variants: [{ width: 800, height: 533, key: "k/800.webp", bytes: 1 }],
        })
        .where(eq(villaImages.id, imageId));
      expect(find(await tree(), ust)!.photo).toBeNull(); // taslak villa sitede yok
      await db.execute(sql`ALTER TABLE villas DISABLE TRIGGER USER`);
      await db.update(villas).set({ isActive: true }).where(eq(villas.id, v.id));
      await db.execute(sql`ALTER TABLE villas ENABLE TRIGGER USER`);
      expect(find(await tree(), ust)!.photo).toMatchObject({
        own: false,
        url: expect.stringContaining("k/800.webp"),
      });

      const type = await json<{ id: string }>(
        await expectStatus(
          await root.client.post("/villa-types", {
            translations: [{ locale: "tr", name: "Fotoğraflı Tip" }],
          }),
          201,
        ),
      );
      const photoOf = async () =>
        (
          await json<{ id: string; photo: { own: boolean } | null }[]>(
            await root.client.get("/villa-types"),
          )
        ).find((x) => x.id === type.id)?.photo;
      expect(await photoOf()).toBeNull();
      await db.insert(villaTypeLinks).values({ villaId: v.id, typeId: type.id });
      expect(await photoOf()).toMatchObject({ own: false });
      await db.delete(villaTypeLinks).where(eq(villaTypeLinks.typeId, type.id));
      await expectStatus(await root.client.delete(`/villa-types/${type.id}`), 204);

      await db
        .update(regionTranslations)
        .set({ description: "Eski metin" })
        .where(eq(regionTranslations.regionId, ust));
      await expectStatus(
        await root.client.patch(`/regions/${ust}`, {
          translations: [{ locale: "tr", name: "Foto Üst 2" }],
        }),
        200,
      );
      expect(find(await tree(), ust)!.translations[0]).toMatchObject({
        name: "Foto Üst 2",
        description: "Eski metin",
      });
    });

    it("alt bölge oluşturma, ağaç, slug üretimi (Türkçe karakter), alt ağaç villa sayısı", async () => {
      const antalya = await createRegion(editor, "Antalya");
      const kas = await createRegion(editor, "Kaş", antalya);
      const kalkan = await createRegion(editor, "Kalkan", kas);
      await createVilla(root, "Kalkan Villa", kalkan);
      await createVilla(root, "Kaş Villa", kas);
      const node = find(await tree(), antalya)!;
      expect(node.depth).toBe(0);
      expect(node.children[0]!.translations[0]).toMatchObject({ name: "Kaş", slug: "kas" });
      expect(node.subtreeVillaCount).toBe(2);
      expect(find(await tree(), kalkan)!.depth).toBe(2);
    });

    it("aynı dilde aynı ad: slug otomatik numaralanır; elle verilen çakışan slug alan bazlı 409", async () => {
      const a = await createRegion(root, "Patara");
      const b = await createRegion(root, "Patara");
      const [ra, rb] = [
        await json<TreeNode>(await root.client.get(`/regions/${a}`)),
        await json<TreeNode>(await root.client.get(`/regions/${b}`)),
      ];
      expect(ra.translations[0]!.slug).toBe("patara");
      expect(rb.translations[0]!.slug).toBe("patara-2");
      const res = await root.client.patch(`/regions/${b}`, {
        translations: [{ locale: "tr", name: "Patara", slug: "patara" }],
      });
      expect(res.status).toBe(409);
      expect(
        (await json<{ error: { issues: { path: string }[] } }>(res)).error.issues[0]!.path,
      ).toBe("translations.0.slug");
    });

    it("varsayılan dil zorunlu; kapalı dil reddedilir; varsayılan dildeki ad silinemez", async () => {
      expect(
        (await root.client.post("/regions", { translations: [{ locale: "en", name: "Only EN" }] }))
          .status,
      ).toBe(400);
      expect(
        (
          await root.client.post("/regions", {
            translations: [
              { locale: "tr", name: "X" },
              { locale: "fr", name: "X" },
            ],
          })
        ).status,
      ).toBe(400);
      const id = await createRegion(root, "Demre");
      expect((await root.client.patch(`/regions/${id}`, { removeLocales: ["tr"] })).status).toBe(
        400,
      );
      expect(
        (
          await root.client.patch(`/regions/${id}`, {
            translations: [{ locale: "en", name: "Demre", slug: "demre" }],
          })
        ).status,
      ).toBe(200);
      expect((await root.client.patch(`/regions/${id}`, { removeLocales: ["en"] })).status).toBe(
        200,
      );
    });

    it("slug değişince eski adres kalıcı yönlendirmeye eklenir; eski slug'a dönünce yönlendirme kalkar", async () => {
      const id = await createRegion(root, "Finike");
      await expectStatus(
        await root.client.patch(`/regions/${id}`, {
          translations: [{ locale: "tr", name: "Finike", slug: "finike-sahili" }],
        }),
        200,
      );
      const redirects = () =>
        env.database.db
          .select({ oldSlug: urlRedirects.oldSlug, status: urlRedirects.statusCode })
          .from(urlRedirects)
          .where(eq(urlRedirects.entityId, id));
      expect(await redirects()).toEqual([{ oldSlug: "finike", status: 301 }]);
      // Ad değişince slug değişmez (URL kararlı kalır).
      await expectStatus(
        await root.client.patch(`/regions/${id}`, {
          translations: [{ locale: "tr", name: "Finike Merkez" }],
        }),
        200,
      );
      expect(
        (await json<TreeNode>(await root.client.get(`/regions/${id}`))).translations[0]!.slug,
      ).toBe("finike-sahili");
      await expectStatus(
        await root.client.patch(`/regions/${id}`, {
          translations: [{ locale: "tr", name: "Finike", slug: "finike" }],
        }),
        200,
      );
      expect(await redirects()).toEqual([{ oldSlug: "finike-sahili", status: 301 }]);
    });

    it("taşıma alt bölgelerle birlikte; döngü ve 6 seviye sınırı anlaşılır hatayla reddedilir", async () => {
      const a = await createRegion(root, "Muğla");
      const b = await createRegion(root, "Fethiye", a);
      const c1 = await createRegion(root, "Ölüdeniz", b);
      const target = await createRegion(root, "Ege");
      expect((await root.client.post(`/regions/${a}/move`, { parentId: c1 })).status).toBe(409);
      expect((await root.client.post(`/regions/${a}/move`, { parentId: a })).status).toBe(409);
      await expectStatus(await root.client.post(`/regions/${a}/move`, { parentId: target }), 200);
      expect(find(await tree(), c1)!.depth).toBe(3);
      let parent = target;
      for (let i = 0; i < 3; i++) parent = await createRegion(root, `Derin ${i}`, parent);
      // Ege(0) > Derin0(1) > Derin1(2) > Derin2(3); Muğla alt ağacı 3 seviye → 4+2 = 6 > 5
      expect((await root.client.post(`/regions/${a}/move`, { parentId: parent })).status).toBe(409);
      expect(
        (
          await root.client.post(`/regions/${a}/move`, {
            parentId: "00000000-0000-4000-8000-000000000000",
          })
        ).status,
      ).toBe(400);
      expect((await auditActions(env, "region.move")).length).toBe(1);
    });

    it("pasif üst bölgenin altı etkin pasif; kardeş sıralaması tam liste ister", async () => {
      const p = await createRegion(root, "Pasif Üst");
      const c1 = await createRegion(root, "Alt 1", p);
      const c2 = await createRegion(root, "Alt 2", p);
      await expectStatus(await root.client.patch(`/regions/${p}`, { isActive: false }), 200);
      expect(find(await tree(), c1)!.effectivelyActive).toBe(false);
      expect((await root.client.put(`/regions/${p}/children-order`, { ids: [c2] })).status).toBe(
        409,
      );
      expect(
        (await root.client.put(`/regions/${p}/children-order`, { ids: [c2, c1] })).status,
      ).toBe(204);
      const children = find(await tree(), p)!.children.map((x) => x.id);
      expect(children).toEqual([c2, c1]);
    });

    it("alt bölgesi veya villası olan bölge silinemez; Editör hiç silemez", async () => {
      const p = await createRegion(root, "Silinecek Üst");
      const ch = await createRegion(root, "Silinecek Alt", p);
      expect((await editor.client.delete(`/regions/${ch}`)).status).toBe(403);
      expect((await root.client.delete(`/regions/${p}`)).status).toBe(409);
      const v = await createVilla(root, "Bağlı Villa", ch);
      expect((await root.client.delete(`/regions/${ch}`)).status).toBe(409);
      await root.client.delete(`/villas/${v.id}`); // soft delete da bağı korur
      expect((await root.client.delete(`/regions/${ch}`)).status).toBe(409);
      const leaf = await createRegion(root, "Yaprak", p);
      expect((await root.client.delete(`/regions/${leaf}`)).status).toBe(204);
    });

    it("Görüntüleyici ağacı görür ama değiştiremez", async () => {
      expect((await viewer.client.get("/regions")).status).toBe(200);
      expect(
        (await viewer.client.post("/regions", { translations: [{ locale: "tr", name: "X" }] }))
          .status,
      ).toBe(403);
    });
  });

  describe("katalog", () => {
    it("villa tipi: dil bazlı slug; özellik/kural/dahil: ad; sıralama; kullanımdaki kayıt silinemez", async () => {
      const type = await json<{ id: string; translations: { slug: string }[] }>(
        await expectStatus(
          await editor.client.post("/villa-types", {
            translations: [
              { locale: "tr", name: "Muhafazakâr Villa" },
              { locale: "en", name: "Secluded Villa" },
            ],
          }),
          201,
        ),
      );
      expect(type.translations.map((t) => t.slug).sort()).toEqual([
        "muhafazakar-villa",
        "secluded-villa",
      ]);
      const feature = await json<{ id: string }>(
        await expectStatus(
          await editor.client.post("/features", {
            translations: [{ locale: "tr", name: "Jakuzi" }],
          }),
          201,
        ),
      );
      const f2 = await json<{ id: string }>(
        await expectStatus(
          await editor.client.post("/features", {
            translations: [{ locale: "tr", name: "Sauna" }],
          }),
          201,
        ),
      );
      const rule = await json<{ id: string; icon: string | null }>(
        await expectStatus(
          await editor.client.post("/house-rules", {
            translations: [{ locale: "tr", name: "Evcil hayvan yok" }],
            icon: "dog",
          }),
          201,
        ),
      );
      expect(rule.icon).toBe("dog");
      const inc = await json<{ id: string; icon: string | null }>(
        await expectStatus(
          await editor.client.post("/price-inclusions", {
            translations: [{ locale: "tr", name: "Elektrik" }],
          }),
          201,
        ),
      );
      expect(inc.icon).toBeNull();
      expect(
        (await editor.client.patch(`/price-inclusions/${inc.id}`, { icon: "olmayan" })).status,
      ).toBe(400);
      expect(
        (
          await json<{ icon: string | null }>(
            await expectStatus(
              await editor.client.patch(`/price-inclusions/${inc.id}`, { icon: "zap" }),
              200,
            ),
          )
        ).icon,
      ).toBe("zap");
      expect((await editor.client.put("/features/order", { ids: [f2.id] })).status).toBe(409);
      expect(
        (await editor.client.put("/features/order", { ids: [f2.id, feature.id] })).status,
      ).toBe(204);
      expect(
        (await json<{ id: string }[]>(await editor.client.get("/features"))).map((x) => x.id),
      ).toEqual([f2.id, feature.id]);

      const villa = await createVilla(root, "Katalog Villa");
      const detail = await json<Record<string, unknown>>(
        await root.client.get(`/villas/${villa.id}`),
      );
      const { saveBody } = await import("./fixtures.ts");
      await expectStatus(
        await root.client.put(
          `/villas/${villa.id}`,
          saveBody(detail, { featureIds: [feature.id], typeIds: [type.id] }),
        ),
        200,
      );
      expect((await editor.client.delete(`/features/${feature.id}`)).status).toBe(403);
      expect((await root.client.delete(`/features/${feature.id}`)).status).toBe(409);
      expect((await root.client.delete(`/villa-types/${type.id}`)).status).toBe(409);
      expect((await root.client.delete(`/features/${f2.id}`)).status).toBe(204);
    });
  });

  describe("mülk sahipleri (banka verisi)", () => {
    it("IBAN doğrulanır, şifreli saklanır, listede maskeli; detayı görmek denetlenir; Editör erişemez", async () => {
      expect(
        (
          await root.client.post("/owners", {
            firstName: "Ali",
            lastName: "Kaya",
            iban: "TR34 0006 1005 1978 6457 8413 26",
          })
        ).status,
      ).toBe(400);
      const owner = await json<{ id: string; iban: string }>(
        await expectStatus(
          await root.client.post("/owners", {
            firstName: "Ali",
            lastName: "Kaya",
            iban: "tr33 0006 1005 1978 6457 8413 26",
          }),
          201,
        ),
      );
      expect(owner.iban).toBe("TR330006100519786457841326");
      const list = await json<{ iban: string }[]>(await root.client.get("/owners"));
      expect(list[0]!.iban).toBe("TR** **** **** 1326");
      const raw = (await env.database.db.execute(
        "SELECT iban_encrypted FROM property_owners" as never,
      )) as unknown as { iban_encrypted: Buffer }[];
      expect(raw[0]!.iban_encrypted.toString("latin1")).not.toContain("TR33");
      await root.client.get(`/owners/${owner.id}`);
      expect((await auditActions(env, "owner.iban_viewed")).length).toBe(1);
      expect((await editor.client.get("/owners")).status).toBe(403);
      expect((await viewer.client.get("/owners")).status).toBe(403);
      const v = await createVilla(root, "Sahipli Villa");
      const detail = await json<Record<string, unknown>>(await root.client.get(`/villas/${v.id}`));
      const { saveBody } = await import("./fixtures.ts");
      await expectStatus(
        await root.client.put(`/villas/${v.id}`, saveBody(detail, { ownerId: owner.id })),
        200,
      );
      expect((await root.client.delete(`/owners/${owner.id}`)).status).toBe(409);
      // Kartta villası görünür; IBAN gönderilmeden telefon değişir, IBAN durur; null gönderilirse silinir.
      const cards = async () =>
        (
          await json<{ iban: string | null; phone: string | null; villas: { name: string }[] }[]>(
            await root.client.get("/owners"),
          )
        )[0]!;
      expect((await cards()).villas).toEqual([
        { id: v.id, name: "Sahipli Villa", isActive: false, coverUrl: null },
      ]);
      const names = { firstName: "Ali", lastName: "Kaya" };
      await expectStatus(
        await root.client.put(`/owners/${owner.id}`, { ...names, phone: "+905551112233" }),
        200,
      );
      expect(await cards()).toMatchObject({ iban: "TR** **** **** 1326", phone: "+905551112233" });
      const audit = JSON.stringify(
        await env.database.db.execute(
          "SELECT before::text, after::text FROM audit_events WHERE action LIKE 'owner.%'" as never,
        ),
      );
      expect(audit).toContain("TR** **** **** 1326");
      expect(audit).not.toContain("TR330006100519786457841326");
      await expectStatus(
        await root.client.put(`/owners/${owner.id}`, { ...names, iban: null }),
        200,
      );
      expect((await cards()).iban).toBeNull();
    });
  });
});
