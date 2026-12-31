import { shortCode } from "@villa/domain";
import {
  mediaAssets,
  regions,
  siteSettings,
  siteSettingsTranslations,
  storageDeletions,
  villaTranslations,
  urlRedirects,
  villaDistances,
  villaImages,
  villaTypeLinks,
  villaTypeTranslations,
  villaTypes,
  villas,
} from "@villa/db/schema";
import { similarVillas } from "../../src/public/content.ts";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { bumpCache } from "../../src/http/cache.ts";
import { cleanup } from "../../src/jobs/maintenance.ts";
import { createRegion, createVilla, expectStatus, json, saveBody } from "./fixtures.ts";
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

/**
 * FAZ 8 — içerik yönetimi ve public okuma uçları (ADR 0016).
 */
describe.skipIf(!hasInfra)("Faz 8 — içerik, medya, menü, public site API'si", () => {
  let env: TestEnv;
  let root: LoggedIn;
  let editor: LoggedIn;
  let viewer: LoggedIn;
  let rm: LoggedIn;

  beforeAll(async () => {
    env = await createTestEnv();
    root = await bootstrapSuperAdmin(env);
    editor = await inviteUser(env, root.client, "editor8@example.com", ["editor"]);
    viewer = await inviteUser(env, root.client, "viewer8@example.com", ["viewer"]);
    rm = await inviteUser(env, root.client, "rm8@example.com", ["reservation_manager"]);
  });
  afterAll(() => env?.close());
  beforeEach(async () => {
    for (const u of [root, editor, viewer, rm]) await ensureSession(env, u);
  });

  const pub = (path: string) =>
    env.app.request(`/public/v1${path}`, { headers: { "x-real-ip": "198.51.100.7" } });

  async function png(width: number, height: number) {
    return sharp({
      create: { width, height, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 0.5 } },
    })
      .png()
      .toBuffer();
  }

  async function uploadAsset(
    user: LoggedIn,
    purpose: string,
    file: Buffer,
    contentType = "image/png",
  ) {
    const res = await user.client.post("/assets/uploads", {
      purpose,
      contentType,
      byteSize: file.length,
      name: "Test Görsel",
    });
    if (res.status !== 201) return { status: res.status, id: null as string | null };
    const { assetId, upload } = await json<{ assetId: string; upload: { url: string } }>(res);
    env.storage.simulateUpload(upload.url, file, contentType);
    const done = await user.client.post(`/assets/${assetId}/complete`);
    return {
      status: done.status,
      id: assetId,
      body:
        done.status === 200
          ? await json<{ url: string; variants: { width: number }[] }>(done)
          : null,
    };
  }

  async function publishVilla(title: string, regionId: string | null = null) {
    const v = await createVilla(root, title, regionId);
    await env.database.db
      .update(villas)
      .set({ isActive: true, maxGuests: 6, bedrooms: 3 })
      .where(eq(villas.id, v.id));
    const detail = await json<{ translations: { locale: string; slug: string }[] }>(
      await root.client.get(`/villas/${v.id}`),
    );
    return { id: v.id, slug: detail.translations.find((t) => t.locale === "tr")!.slug };
  }

  describe("site görselleri (medya varlıkları)", () => {
    it("amaç izni: Editör logo yükleyemez; küçük görsel reddedilir; logo bağlanır, değişince eskisi silinir", async () => {
      expect((await uploadAsset(editor, "site_logo", await png(400, 120))).status).toBe(403);
      expect((await uploadAsset(root, "site_logo", await png(20, 20))).status).toBe(400);
      const first = await uploadAsset(root, "site_logo", await png(400, 120));
      expect(first.status).toBe(200);
      expect(first.body!.variants.map((v) => v.width)).toEqual([400, 320]); // büyütülmez; orijinal genişlik korunur
      await expectStatus(
        await root.client.put("/settings/images", { siteLogoAssetId: first.id }),
        200,
      );
      const site = await json<{ logo: { src: string } | null }>(
        await expectStatus(await pub("/site/tr"), 200),
      );
      expect(site.logo?.src).toContain(`/site/test-gorsel-${shortCode(first.id!)}/`);

      // Yanlış amaçlı görsel başka alana bağlanamaz
      const cover = await uploadAsset(root, "page_cover", await png(1200, 800));
      expect(
        (await root.client.put("/settings/images", { siteLogoAssetId: cover.id })).status,
      ).toBe(400);

      const second = await uploadAsset(root, "site_logo", await png(500, 150));
      await expectStatus(
        await root.client.put("/settings/images", { siteLogoAssetId: second.id }),
        200,
      );
      const [old] = await env.database.db
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.id, first.id!));
      expect(old).toBeUndefined(); // bırakılan varlık silindi; dosyaları kuyruktan silindi
      expect(await env.database.db.select().from(storageDeletions)).toEqual([]);
      const after = await json<{ logo: { src: string } | null }>(await pub("/site/tr"));
      expect(after.logo?.src).toContain(`/site/test-gorsel-${shortCode(second.id!)}/`); // önbellek geçersiz kılındı
      expect(await auditActions(env, "settings.images")).toHaveLength(2);
    });

    it("hiçbir kayda bağlanmamış eski varlık temizlik işiyle silinir; bağlı olan kalır", async () => {
      const orphan = await uploadAsset(root, "page_cover", await png(1200, 800));
      const [logo] = await env.database.db
        .select({ id: siteSettings.siteLogoAssetId })
        .from(siteSettings);
      env.clock.advance(2 * 86_400_000);
      const result = await cleanup(env.services);
      expect(result["orphanAssets"]).toBeGreaterThanOrEqual(1);
      expect(
        await env.database.db.select().from(mediaAssets).where(eq(mediaAssets.id, orphan.id!)),
      ).toEqual([]);
      expect(
        await env.database.db.select().from(mediaAssets).where(eq(mediaAssets.id, logo!.id!)),
      ).toHaveLength(1);
      expect(result["storagePending"]).toBe(0);
    });
  });

  describe("sayfalar", () => {
    it("Editör taslak oluşturur ama yayınlayamaz/silemez; HTML temizlenir; ayrılmış ve çakışan slug reddedilir", async () => {
      const body = {
        isActive: false,
        translations: [
          {
            locale: "tr",
            title: "Hakkımızda",
            body: '<h1>Biz</h1><p onclick="x()">Merhaba <script>alert(1)</script><a href="javascript:alert(1)">kötü</a> <a href="https://ornek.com" target="_blank">iyi</a></p><img src="https://iz.example/p.gif">',
          },
        ],
      };
      const created = await json<{ id: string; translations: { slug: string; body: string }[] }>(
        await expectStatus(await editor.client.post("/pages", body), 201),
      );
      const html = created.translations[0]!.body;
      expect(created.translations[0]!.slug).toBe("hakkimizda");
      expect(html).not.toMatch(/script|onclick|javascript|<img|<h1/);
      expect(html).toContain(
        '<a href="https://ornek.com" target="_blank" rel="noopener noreferrer">iyi</a>',
      );
      expect(html).toContain("<h2>Biz</h2>");

      expect((await editor.client.post("/pages", { ...body, isActive: true })).status).toBe(403);
      expect((await viewer.client.post("/pages", body)).status).toBe(403);
      expect(
        (
          await root.client.post("/pages", {
            translations: [{ locale: "tr", title: "Blog", slug: "blog" }],
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await root.client.post("/pages", {
            translations: [{ locale: "tr", title: "X", slug: "hakkimizda" }],
          })
        ).status,
      ).toBe(409);
      expect((await editor.client.delete(`/pages/${created.id}`)).status).toBe(403);
    });

    it("yayın, public görünürlük, dil, slug değişince 301, iyimser kilit, silme", async () => {
      const page = await json<{ id: string; updatedAt: string }>(
        await expectStatus(
          await root.client.post("/pages", {
            isActive: false,
            translations: [
              { locale: "tr", title: "Kiralama Koşulları", seoDescription: "Koşullar" },
            ],
          }),
          201,
        ),
      );
      expect((await pub("/pages/tr/kiralama-kosullari")).status).toBe(404); // taslak
      const published = await json<{ updatedAt: string }>(
        await expectStatus(
          await root.client.put(`/pages/${page.id}`, {
            expectedUpdatedAt: page.updatedAt,
            isActive: true,
            translations: [
              { locale: "tr", title: "Kiralama Koşulları", seoDescription: "Koşullar" },
            ],
          }),
          200,
        ),
      );
      const p = await json<{ title: string; alternates: { locale: string; path: string }[] }>(
        await expectStatus(await pub("/pages/tr/kiralama-kosullari"), 200),
      );
      expect(p.title).toBe("Kiralama Koşulları");
      expect(p.alternates).toEqual([{ locale: "tr", path: "/tr/kiralama-kosullari" }]);
      expect((await pub("/pages/en/kiralama-kosullari")).status).toBe(404);

      // Eski sürümle kayıt: 409
      expect(
        (
          await root.client.put(`/pages/${page.id}`, {
            expectedUpdatedAt: page.updatedAt,
            isActive: true,
            translations: [{ locale: "tr", title: "Y" }],
          })
        ).status,
      ).toBe(409);
      await expectStatus(
        await root.client.put(`/pages/${page.id}`, {
          expectedUpdatedAt: published.updatedAt,
          isActive: true,
          translations: [{ locale: "tr", title: "Kiralama Koşulları", slug: "kosullar" }],
        }),
        200,
      );
      const redirect = await json<{ path: string; statusCode: number }>(
        await expectStatus(await pub("/redirects/tr/page/kiralama-kosullari"), 200),
      );
      expect(redirect).toEqual({ path: "/tr/kosullar", statusCode: 301 });

      // Menüdeki sayfa listede ve ayrıntıda işaretlenir.
      type Used = { id: string; uses: string[] };
      const used = async () =>
        (await json<{ items: Used[] }>(await root.client.get("/pages?limit=100"))).items.find(
          (x) => x.id === page.id,
        )?.uses;
      expect(await used()).toEqual([]);
      await expectStatus(
        await root.client.post("/menu", {
          sourceType: "page",
          sourceId: page.id,
          translations: [{ locale: "tr", name: "Koşullar" }],
        }),
        201,
      );
      expect(await used()).toEqual(["menu"]);
      expect((await json<Used>(await root.client.get(`/pages/${page.id}`))).uses).toEqual(["menu"]);

      await expectStatus(await root.client.delete(`/pages/${page.id}`), 204);
      expect((await pub("/pages/tr/kosullar")).status).toBe(404);
      expect((await pub("/redirects/tr/page/kiralama-kosullari")).status).toBe(404);
      expect(
        await env.database.db.select().from(urlRedirects).where(eq(urlRedirects.entityId, page.id)),
      ).toEqual([]);
      const actions = (await auditActions(env, "page.")).map((a) => a.action);
      expect(actions).toEqual(
        expect.arrayContaining(["page.create", "page.publish", "page.update", "page.delete"]),
      );
    });

    it("kapalı dilin çevirisi kayıtta silinmez; açık dil formdan çıkarılınca silinir", async () => {
      await expectStatus(await root.client.patch("/settings/locales/en", { isEnabled: true }), 200);
      const tr = { locale: "tr", title: "Dil Testi" };
      const en = { locale: "en", title: "Language Test" };
      const created = await json<{ id: string; updatedAt: string }>(
        await expectStatus(
          await root.client.post("/pages", { isActive: false, translations: [tr, en] }),
          201,
        ),
      );
      await expectStatus(
        await root.client.patch("/settings/locales/en", { isEnabled: false }),
        200,
      );
      const saved = await json<{ updatedAt: string; translations: { locale: string }[] }>(
        await expectStatus(
          await root.client.put(`/pages/${created.id}`, {
            expectedUpdatedAt: created.updatedAt,
            isActive: false,
            translations: [tr],
          }),
          200,
        ),
      );
      expect(saved.translations.map((t) => t.locale).sort()).toEqual(["en", "tr"]);
      await expectStatus(await root.client.patch("/settings/locales/en", { isEnabled: true }), 200);
      const removed = await json<{ translations: { locale: string }[] }>(
        await expectStatus(
          await root.client.put(`/pages/${created.id}`, {
            expectedUpdatedAt: saved.updatedAt,
            isActive: false,
            translations: [tr],
          }),
          200,
        ),
      );
      expect(removed.translations.map((t) => t.locale)).toEqual(["tr"]);
      await expectStatus(await root.client.delete(`/pages/${created.id}`), 204);
    });
  });

  describe("blog", () => {
    it("kategori, yayın, planlı yazı, kategori filtresi, ilgili yazılar, pasif kategori", async () => {
      const cat = await json<{ id: string }>(
        await expectStatus(
          await root.client.post("/blog/categories", {
            translations: [{ locale: "tr", name: "Kalkan Rehberi" }],
          }),
          201,
        ),
      );
      const make = (title: string, extra: Record<string, unknown> = {}) =>
        root.client.post("/blog/posts", {
          categoryId: cat.id,
          isActive: true,
          translations: [{ locale: "tr", title, excerpt: `${title} özeti` }],
          ...extra,
        });
      await expectStatus(await make("Kalkan'da Plajlar"), 201);
      await expectStatus(await make("Kaş Restoranları"), 201);
      const future = new Date(env.services.now().getTime() + 30 * 86_400_000).toISOString();
      await expectStatus(await make("Gelecek Yazı", { publishedAt: future }), 201);
      await expectStatus(
        await root.client.post("/blog/posts", {
          isActive: false,
          translations: [{ locale: "tr", title: "Taslak Yazı" }],
        }),
        201,
      );

      const list = await json<{
        total: number;
        items: { title: string; category: { path: string } | null }[];
      }>(await expectStatus(await pub("/blog/tr"), 200));
      expect(list.total).toBe(2);
      expect(list.items.map((x) => x.title).sort()).toEqual([
        "Kalkan'da Plajlar",
        "Kaş Restoranları",
      ]);
      expect(list.items[0]!.category?.path).toBe("/tr/blog/kategori/kalkan-rehberi");
      const byCat = await json<{ total: number; category: { name: string } }>(
        await expectStatus(await pub("/blog/tr?category=kalkan-rehberi"), 200),
      );
      expect(byCat.category.name).toBe("Kalkan Rehberi");
      expect(byCat.total).toBe(2);
      expect((await pub("/blog/tr/posts/gelecek-yazi")).status).toBe(404);
      expect((await pub("/blog/tr/posts/taslak-yazi")).status).toBe(404);
      const post = await json<{ related: { title: string }[]; category: { name: string } }>(
        await expectStatus(await pub("/blog/tr/posts/kalkanda-plajlar"), 200),
      );
      expect(post.related.map((r) => r.title)).toEqual(["Kaş Restoranları"]);
      const cats = await json<{ items: { name: string; posts: number }[] }>(
        await pub("/blog/tr/categories"),
      );
      expect(cats.items).toEqual([expect.objectContaining({ name: "Kalkan Rehberi", posts: 2 })]);

      // Editör kategori yayından kaldıramaz; Super Admin kaldırınca kategori sayfası 404, yazı kategorisiz görünür
      expect(
        (
          await editor.client.put(`/blog/categories/${cat.id}`, {
            isActive: false,
            translations: [{ locale: "tr", name: "Kalkan Rehberi" }],
          })
        ).status,
      ).toBe(403);
      await expectStatus(
        await root.client.put(`/blog/categories/${cat.id}`, {
          isActive: false,
          translations: [{ locale: "tr", name: "Kalkan Rehberi" }],
        }),
        200,
      );
      expect((await pub("/blog/tr?category=kalkan-rehberi")).status).toBe(404);
      const again = await json<{ category: unknown }>(await pub("/blog/tr/posts/kalkanda-plajlar"));
      expect(again.category).toBeNull();

      // Listeden tek dokunuşla yayın ve sıra (editör yayınlayamaz; eksik liste reddedilir)
      const live = `/blog/categories/${cat.id}/publish`;
      expect((await editor.client.post(live, { isActive: true })).status).toBe(403);
      await expectStatus(await root.client.post(live, { isActive: true }), 200);
      expect((await pub("/blog/tr?category=kalkan-rehberi")).status).toBe(200);
      const second = await json<{ id: string }>(
        await expectStatus(
          await root.client.post("/blog/categories", {
            isActive: false,
            translations: [{ locale: "tr", name: "Sıra Deneme" }],
          }),
          201,
        ),
      );
      const rows = async () =>
        (
          await json<{ items: { id: string; locales: string[]; postCount: number }[] }>(
            await root.client.get("/blog/categories"),
          )
        ).items;
      const ids = [second.id, ...(await rows()).map((x) => x.id).filter((x) => x !== second.id)];
      await expectStatus(await editor.client.put("/blog/categories/order", { ids }), 200);
      const sorted = await rows();
      expect(sorted.map((x) => x.id)).toEqual(ids);
      expect(sorted[0]).toMatchObject({ locales: ["tr"], postCount: 0 });
      expect((await root.client.put("/blog/categories/order", { ids: [second.id] })).status).toBe(
        409,
      );
      expect((await viewer.client.put("/blog/categories/order", { ids })).status).toBe(403);
      await expectStatus(await root.client.delete(`/blog/categories/${second.id}`), 204);
      await expectStatus(await root.client.post(live, { isActive: false }), 200);
    });

    it("admin listesi: arama, durum filtresi, sıralama, toplam", async () => {
      const all = await json<{ total: number }>(await root.client.get("/blog/posts?limit=2"));
      expect(all.total).toBe(4);
      const drafts = await json<{ items: { title: string }[]; total: number }>(
        await root.client.get("/blog/posts?status=draft"),
      );
      expect(drafts.items.map((x) => x.title)).toEqual(["Taslak Yazı"]);
      const search = await json<{ items: { title: string }[] }>(
        await root.client.get(`/blog/posts?search=${encodeURIComponent("restoran")}`),
      );
      expect(search.items.map((x) => x.title)).toEqual(["Kaş Restoranları"]);
      const sorted = await json<{ items: { title: string }[] }>(
        await root.client.get("/blog/posts?sort=title_asc"),
      );
      expect(sorted.items[0]!.title).toBe("Gelecek Yazı");
      // Kartlar: her yazı kendi adresi ve Türkçe adıyla; kapağı yoksa null.
      const cards = await json<{
        items: { titleTr: string; slug: string; coverUrl: string | null }[];
      }>(await root.client.get("/blog/posts?sort=title_asc"));
      expect(cards.items.map((x) => [x.titleTr, x.slug, x.coverUrl])).toContainEqual([
        "Kaş Restoranları",
        "kas-restoranlari",
        null,
      ]);
      expect((await viewer.client.get("/blog/posts")).status).toBe(200); // Görüntüleyici içerik görür
      expect((await rm.client.get("/blog/posts")).status).toBe(403);
    });
  });

  describe("menü", () => {
    it("vitrin butonu tek adresle kaydedilir, her dilde o dilin sayfasına gider", async () => {
      const { db } = env.database;
      await expectStatus(await root.client.patch("/settings/locales/en", { isEnabled: true }), 200);
      const before = (await db.select().from(siteSettings))[0]!;
      await db
        .update(siteSettings)
        .set({ heroPrimaryCtaHref: "/kiralik-villalar", multilingualEnabled: true });
      const texts = ["tr", "en"].map((locale) => ({
        settingsId: 1,
        locale,
        heroPrimaryCtaText: "Villalar",
      }));
      for (const t of texts)
        await db
          .insert(siteSettingsTranslations)
          .values(t)
          .onConflictDoUpdate({
            target: [siteSettingsTranslations.settingsId, siteSettingsTranslations.locale],
            set: { heroPrimaryCtaText: t.heroPrimaryCtaText },
          });
      await bumpCache(env.services.redis, "settings");
      const href = async (l: string) =>
        (await json<{ hero: { primaryCta: { href: string } | null } }>(await pub(`/site/${l}`)))
          .hero.primaryCta?.href;
      expect(await href("tr")).toBe("/tr/kiralik-villalar");
      expect(await href("en")).toBe("/en/villas-for-rent");
      await db.update(siteSettings).set({
        heroPrimaryCtaHref: before.heroPrimaryCtaHref,
        multilingualEnabled: before.multilingualEnabled,
      });
      await expectStatus(
        await root.client.patch("/settings/locales/en", { isEnabled: false }),
        200,
      );
    });

    it("bağlantı türleri, güvenli href, iki seviye, yayında olmayan hedef gizlenir, kaynak silinince öğe kalkar, sıralama", async () => {
      const page = await json<{ id: string }>(
        await expectStatus(
          await root.client.post("/pages", {
            isActive: true,
            // "İletişim" → "iletisim" Faz 8.5'ten beri site bölümü (yerleşik iletişim sayfası): ayrılmış ad
            translations: [{ locale: "tr", title: "Bize Ulaşın" }],
          }),
          201,
        ),
      );
      const draft = await json<{ id: string }>(
        await expectStatus(
          await root.client.post("/pages", {
            isActive: false,
            translations: [{ locale: "tr", title: "Gizli Taslak" }],
          }),
          201,
        ),
      );
      expect(
        (
          await root.client.post("/menu", {
            sourceType: "custom",
            href: "javascript:alert(1)",
            translations: [{ locale: "tr", name: "X" }],
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await root.client.post("/menu", {
            sourceType: "page",
            translations: [{ locale: "tr", name: "X" }],
          })
        ).status,
      ).toBe(400);
      const tree = async () =>
        (
          await json<{ items: { id: string; children: { id: string }[] }[] }>(
            await root.client.get("/menu"),
          )
        ).items;
      await expectStatus(
        await root.client.post("/menu", {
          sourceType: "custom",
          href: "/tr/",
          translations: [{ locale: "tr", name: "Anasayfa" }],
        }),
        201,
      );
      await expectStatus(
        await root.client.post("/menu", {
          sourceType: "blog",
          translations: [{ locale: "tr", name: "Blog" }],
        }),
        201,
      );
      const top = (await tree()).find((x) => x.children.length === 0)!;
      await expectStatus(
        await root.client.post("/menu", {
          parentId: top.id,
          sourceType: "page",
          sourceId: page.id,
          translations: [{ locale: "tr", name: "İletişim" }],
        }),
        201,
      );
      await expectStatus(
        await root.client.post("/menu", {
          parentId: top.id,
          sourceType: "page",
          sourceId: draft.id,
          translations: [{ locale: "tr", name: "Taslak" }],
        }),
        201,
      );
      const child = (await tree()).find((x) => x.id === top.id)!.children[0]!;
      expect(
        (
          await root.client.post("/menu", {
            parentId: child.id,
            sourceType: "blog",
            translations: [{ locale: "tr", name: "Üçüncü" }],
          })
        ).status,
      ).toBe(409);
      // Editör menü öğesi yayınlayamaz
      expect(
        (
          await editor.client.post("/menu", {
            sourceType: "blog",
            translations: [{ locale: "tr", name: "E" }],
          })
        ).status,
      ).toBe(403);

      const site = await json<{
        menu: { name: string; href: string | null; children: { name: string; href: string }[] }[];
      }>(await pub("/site/tr"));
      expect(site.menu.map((m) => m.name)).toEqual(["Anasayfa", "Blog"]);
      expect(site.menu[0]!.children).toEqual([
        { name: "İletişim", href: "/tr/bize-ulasin", external: false },
      ]);
      expect(site.menu[1]!.href).toBe("/tr/blog");

      // Panel: sitede görünen menü kimlikleriyle gelir (taslak hedefli alt öğe yok); siteye kimlik gitmez.
      type Shown = { id: string; children: { id: string }[] };
      const shown = async () =>
        (
          await json<{ site: { locale: string; items: Shown[] }[] }>(await root.client.get("/menu"))
        ).site.find((x) => x.locale === "tr")!.items;
      expect((await shown()).map((x) => x.id)).toEqual((await tree()).map((x) => x.id));
      expect((await shown())[0]!.children.map((x) => x.id)).toEqual([child.id]);
      expect(site.menu[0]).not.toHaveProperty("id");
      const hide = (who: typeof root, isActive: boolean) =>
        who.client.post(`/menu/${child.id}/publish`, { isActive });
      expect((await hide(editor, false)).status).toBe(403);
      await expectStatus(await hide(root, false), 200);
      expect((await shown())[0]!.children).toEqual([]);
      await expectStatus(await hide(root, true), 200);
      // Başka yere taşınan öğe orada sona gelir.
      const move = (parentId: string | null) =>
        root.client.put(`/menu/${child.id}`, {
          parentId,
          sourceType: "page",
          sourceId: page.id,
          translations: [{ locale: "tr", name: "İletişim" }],
        });
      await expectStatus(await move(null), 200);
      expect((await tree()).map((x) => x.id).at(-1)).toBe(child.id);
      await expectStatus(await move(top.id), 200);
      expect((await tree())[0]!.children.map((x) => x.id).at(-1)).toBe(child.id);

      const roots = await tree();
      expect(
        (await root.client.put("/menu/order", { parentId: null, ids: [roots[1]!.id] })).status,
      ).toBe(409);
      await expectStatus(
        await root.client.put("/menu/order", { parentId: null, ids: [roots[1]!.id, roots[0]!.id] }),
        200,
      );
      expect(
        (await json<{ menu: { name: string }[] }>(await pub("/site/tr"))).menu.map((m) => m.name),
      ).toEqual(["Blog", "Anasayfa"]);

      await expectStatus(await root.client.delete(`/pages/${page.id}`), 204);
      expect((await tree()).find((x) => x.id === top.id)!.children).toHaveLength(1); // yalnız taslak hedefli kaldı
    });
  });

  describe("villa sayfaları, gizli bağlantı, paylaşım listesi, sitemap", () => {
    it("yayındaki villa görünür; taslak/silinmiş/pasif bölgedeki görünmez; slug değişince 301; iç bilgiler sızmaz", async () => {
      const parent = await createRegion(root, "Likya Kıyısı");
      const child = await createRegion(root, "Patara", parent);
      const v = await publishVilla("Zeytin Evi", child);
      // Mesafeler: katalogdaki yer adı + sayı + birim (iki villa, iki yer: alt sorgu satır başına tek ad döner).
      const places = [];
      for (const name of ["Plaj", "Market"])
        places.push(
          await json<{ id: string }>(
            await expectStatus(
              await root.client.post("/distance-places", {
                translations: [{ locale: "tr", name }],
              }),
              201,
            ),
          ),
        );
      const other = await publishVilla("Defne Evi", child);
      await env.database.db.insert(villaDistances).values([
        { villaId: v.id, placeId: places[0]!.id, value: 1.5, unit: "km", sortOrder: 0 },
        { villaId: v.id, placeId: places[1]!.id, value: 300, unit: "m", sortOrder: 1 },
        { villaId: other.id, placeId: places[0]!.id, value: 2, unit: "km", sortOrder: 0 },
      ]);
      const detail = await json<
        Record<string, unknown> & { region: { name: string }[]; noindex: boolean }
      >(await expectStatus(await pub(`/villas/tr/${v.slug}`), 200));
      expect(detail.region.map((r) => r.name)).toEqual(["Likya Kıyısı", "Patara"]);
      expect(detail.noindex).toBe(false);
      // Benzer villalar: aynı bölgedeki diğer yayındaki villa; kendisi yok.
      expect((detail["similar"] as { title: string }[]).map((x) => x.title)).toEqual(["Defne Evi"]);
      // Kapak fotoğrafı olan villa, aynı bölgedeki fotoğrafsızdan önce önerilir.
      const sibling = await createRegion(root, "Gelemiş", parent);
      const withPhoto = await publishVilla("Fotoğraflı Ev", sibling);
      await env.database.db.insert(villaImages).values({
        villaId: withPhoto.id,
        status: "ready",
        fileBase: "ev",
        originalKey: "ev",
        isCover: true,
        width: 800,
        height: 600,
        variants: [{ width: 800, height: 600, key: "villa/ev-800.webp", bytes: 10 }],
      });
      expect(
        (await similarVillas(env.services, "tr", { id: v.id, regionId: child })).map(
          (x) => x.title,
        ),
      ).toEqual(["Fotoğraflı Ev", "Defne Evi"]);
      await env.database.db.delete(villas).where(eq(villas.id, withPhoto.id));
      // İkon: boşsa addan öneri (plaj → dalga, market → sepet).
      expect(detail["distances"]).toEqual([
        { title: "Plaj", value: 1.5, unit: "km", icon: "waves-horizontal" },
        { title: "Market", value: 300, unit: "m", icon: "shopping-cart" },
      ]);
      for (const leak of [
        "realTitle",
        "ownerId",
        "commissionRateBp",
        "privateAccessTokenHash",
        "mapEmbed",
      ])
        expect(detail).not.toHaveProperty(leak);

      await expectStatus(await root.client.patch(`/regions/${parent}`, { isActive: false }), 200);
      expect((await pub(`/villas/tr/${v.slug}`)).status).toBe(404);
      await expectStatus(await root.client.patch(`/regions/${parent}`, { isActive: true }), 200);
      expect((await pub(`/villas/tr/${v.slug}`)).status).toBe(200);
      const reg = await json<{ total: number; villas: { title: string }[]; breadcrumb: unknown[] }>(
        await expectStatus(await pub("/regions/tr/likya-kiyisi"), 200),
      );
      expect(reg.villas.map((x) => x.title)).toContain("Zeytin Evi");

      const draft = await createVilla(root, "Taslak Villa");
      expect((await pub(`/villas/tr/taslak-villa`)).status).toBe(404);
      expect(draft.id).toBeTruthy();

      // Anasayfa kategori şeridi: tipte sitede görünen villa sayısı (taslak sayılmaz).
      const [type] = await env.database.db
        .insert(villaTypes)
        .values({ showOnHomepage: true })
        .returning({ id: villaTypes.id });
      await env.database.db
        .insert(villaTypeTranslations)
        .values({ typeId: type!.id, locale: "tr", name: "Balayı", slug: "balayi-test" });
      await env.database.db.insert(villaTypeLinks).values([
        { villaId: v.id, typeId: type!.id },
        { villaId: draft.id, typeId: type!.id },
      ]);
      const home = await json<{ villaTypes: { name: string; villaCount: number }[] }>(
        await expectStatus(await pub("/home/tr"), 200),
      );
      expect(home.villaTypes.find((t) => t.name === "Balayı")?.villaCount).toBe(1);

      // Öne çıkan bölgeler: kapaklı bölge; alt bölgedeki villalar üst bölgeye sayılır, taslak sayılmaz.
      const [asset] = await env.database.db
        .insert(mediaAssets)
        .values({
          purpose: "region_cover",
          status: "ready",
          fileBase: "test-region-cover",
          originalKey: "private/test-region-cover",
          width: 640,
          height: 480,
          variants: [{ key: "public/test-region-cover-640.webp", width: 640, height: 480 }],
        })
        .returning({ id: mediaAssets.id });
      await env.database.db
        .update(regions)
        .set({ coverAssetId: asset!.id })
        .where(eq(regions.id, parent));
      await bumpCache(env.services.redis, "regions");
      const home2 = await json<{
        regions: {
          name: string;
          villaCount: number;
          fromNightlyMinor: number | null;
          path: string;
        }[];
      }>(await expectStatus(await pub("/home/tr"), 200));
      expect(home2.regions).toEqual([
        expect.objectContaining({
          name: "Likya Kıyısı",
          villaCount: 2,
          fromNightlyMinor: null,
          path: "/tr/bolge/likya-kiyisi",
        }),
      ]);

      // Kapağı olmayan alt bölge, içindeki villanın kapak fotoğrafıyla çıkar; kapağı olmayan en üst bölge çıkmaz.
      await env.database.db.insert(villaImages).values({
        villaId: v.id,
        status: "ready",
        isCover: true,
        fileBase: "test-region-villa",
        originalKey: "private/test-region-villa",
        contentType: "image/webp",
        width: 640,
        height: 480,
        variants: [{ key: "public/test-region-villa-640.webp", width: 640, height: 480 }],
      });
      type Home3 = { regions: { path: string; image: { src: string } | null }[] };
      const sources = async () => {
        await bumpCache(env.services.redis, "regions");
        const h = await json<Home3>(await expectStatus(await pub("/home/tr"), 200));
        return h.regions.map((r) => [r.path, r.image?.src.includes("test-region-villa") ?? null]);
      };
      const withCover = await sources();
      expect(withCover).toContainEqual(["/tr/bolge/likya-kiyisi", false]);
      expect(withCover.length).toBe(2);
      expect(withCover.find(([path]) => path !== "/tr/bolge/likya-kiyisi")?.[1]).toBe(true);
      await env.database.db
        .update(regions)
        .set({ coverAssetId: null })
        .where(eq(regions.id, parent));
      expect((await sources()).map(([path]) => path)).not.toContain("/tr/bolge/likya-kiyisi");
    });

    it("gizli bağlantı: taslak villa token ile açılır (noindex, önbelleksiz); yenilenince eski token geçersiz", async () => {
      const v = await createVilla(root, "Gizli Koy Villası");
      const { token } = await json<{ token: string }>(
        await expectStatus(await root.client.post(`/villas/${v.id}/private-link`), 201),
      );
      const res = await expectStatus(await pub(`/private-villas/tr/${token}`), 200);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      const body = await json<{
        title: string;
        noindex: boolean;
        privateLink: boolean;
        alternates: unknown[];
      }>(res);
      expect(body).toMatchObject({
        title: "Gizli Koy Villası",
        noindex: true,
        privateLink: true,
        alternates: [],
      });
      // dilde çeviri yoksa varsayılan dile düşer (bağlantı paylaşılmıştır)
      expect((await pub(`/private-villas/en/${token}`)).status).toBe(404); // en dili sitede kapalı
      const { token: second } = await json<{ token: string }>(
        await root.client.post(`/villas/${v.id}/private-link`),
      );
      expect((await pub(`/private-villas/tr/${token}`)).status).toBe(404);
      expect((await pub(`/private-villas/tr/${second}`)).status).toBe(200);
      expect((await pub(`/private-villas/tr/bozuk!token`)).status).toBe(404);
    });

    it("paylaşım listesi: satış rolü oluşturur, Görüntüleyici oluşturamaz; admin sırası; yayında olmayan villa yalnız listeden açılır; iptal/süre dolumu 404", async () => {
      const a = await publishVilla("Liste Villa A");
      const b = await publishVilla("Liste Villa B");
      const hidden = await createVilla(root, "Liste Taslak");
      expect((await viewer.client.post("/shared-lists", { villaIds: [a.id] })).status).toBe(403);
      const created = await json<{ id: string; token: string }>(
        await expectStatus(
          await rm.client.post("/shared-lists", {
            title: "Ayşe Hanım için",
            villaIds: [b.id, hidden.id, a.id],
          }),
          201,
        ),
      );
      const list = await json<{ title: string; villas: { title: string }[] }>(
        await expectStatus(await pub(`/shared-lists/tr/${created.token}`), 200),
      );
      expect(list.title).toBe("Ayşe Hanım için");
      expect(list.villas.map((x) => x.title)).toEqual([
        "Liste Villa B",
        "Liste Taslak",
        "Liste Villa A",
      ]);
      const inner = `/shared-lists/tr/${created.token}/villas/${hidden.id}`;
      expect(list.villas[1]).toMatchObject({
        hidden: true,
        path: `/tr/villa-listesi/${created.token}/${hidden.id}`,
      });
      expect(
        await json<{ title: string }>(await expectStatus(await pub(inner), 200)),
      ).toMatchObject({ title: "Liste Taslak", privateLink: true });
      const stranger = await createVilla(root, "Listede Olmayan");
      expect((await pub(`/shared-lists/tr/${created.token}/villas/${stranger.id}`)).status).toBe(
        404,
      );
      const rows = await json<{ items: Record<string, unknown>[] }>(
        await root.client.get("/shared-lists"),
      );
      expect(rows.items[0]).not.toHaveProperty("tokenHash");
      await expectStatus(await rm.client.post(`/shared-lists/${created.id}/revoke`), 200);
      expect((await pub(`/shared-lists/tr/${created.token}`)).status).toBe(404);
      expect((await pub(inner)).status).toBe(404);

      const expiring = await json<{ token: string }>(
        await rm.client.post("/shared-lists", {
          villaIds: [a.id],
          expiresIn: "6h",
        }),
      );
      expect((await pub(`/shared-lists/tr/${expiring.token}`)).status).toBe(200);
      expect(
        (
          await rm.client.post("/shared-lists", {
            villaIds: [a.id],
            expiresIn: "99y",
          })
        ).status,
      ).toBe(400);
      env.clock.advance(7 * 3_600_000);
      expect((await pub(`/shared-lists/tr/${expiring.token}`)).status).toBe(404);
    });

    it("eski site bağlantıları: başka dilin slug'ı doğru dile 301; çevirisi yoksa varsayılan dile 302; belirsiz 404", async () => {
      const v = await publishVilla("Yalniz Turkce Villa");
      // İngilizce çevirisi yok → varsayılan (tr) dildeki sayfaya geçici
      expect(
        await json(await expectStatus(await pub(`/redirects/en/villa/${v.slug}`), 200)),
      ).toEqual({ path: `/tr/villa/${v.slug}`, statusCode: 302 });
      // Aynı adrese yönlendirme (döngü) yok
      expect((await pub(`/redirects/tr/villa/${v.slug}`)).status).toBe(404);
      expect((await pub("/redirects/en/villa/hic-yok")).status).toBe(404);
      // Çeviri eklenince İngilizce slug'a kalıcı gider
      await env.database.db
        .insert(villaTranslations)
        .values({ villaId: v.id, locale: "en", title: "Only Villa", slug: "only-villa" });
      await env.services.redis.flushdb();
      expect(
        await json(await expectStatus(await pub(`/redirects/en/villa/${v.slug}`), 200)),
      ).toEqual({ path: "/en/villa/only-villa", statusCode: 301 });
      // Yayında olmayan villa sızmaz
      await env.database.db.update(villas).set({ isActive: false }).where(eq(villas.id, v.id));
      await env.services.redis.flushdb();
      expect((await pub("/redirects/tr/villa/only-villa")).status).toBe(404);
    });

    it("villa slug değişince eski adres 301; noindex villa ve taslaklar sitemap'e girmez", async () => {
      const v = await publishVilla("Sitemap Villa");
      const doc = await json<Record<string, unknown>>(await root.client.get(`/villas/${v.id}`));
      const translations = (doc["translations"] as Record<string, unknown>[]).map((t) =>
        t["locale"] === "tr" ? { ...t, slug: "sitemap-villa-yeni" } : t,
      );
      await expectStatus(
        await root.client.put(`/villas/${v.id}`, saveBody({ ...doc, translations })),
        200,
      );
      const r = await json<{ path: string; statusCode: number }>(
        await expectStatus(await pub(`/redirects/tr/villa/${v.slug}`), 200),
      );
      expect(r).toEqual({ path: "/tr/villa/sitemap-villa-yeni", statusCode: 301 });
      expect((await pub(`/villas/tr/${v.slug}`)).status).toBe(404); // eski adres içerik vermez; site yönlendirir

      const hidden = await publishVilla("Noindex Villa");
      await env.database.db.update(villas).set({ noindex: true }).where(eq(villas.id, hidden.id));
      const sitemap = await json<{
        defaultLocale: string;
        entries: { path: string; alternates: { locale: string }[] }[];
      }>(await expectStatus(await pub("/sitemap"), 200));
      const paths = sitemap.entries.map((e) => e.path);
      expect(sitemap.defaultLocale).toBe("tr");
      expect(paths).toEqual(
        expect.arrayContaining([
          "/tr/",
          "/tr/blog",
          "/tr/villa/sitemap-villa-yeni",
          "/tr/blog/kalkanda-plajlar",
        ]),
      );
      expect(paths).not.toContain(`/tr/villa/${hidden.slug}`);
      expect(paths).not.toContain("/tr/villa/taslak-villa");
      expect(paths).not.toContain("/tr/blog/gelecek-yazi");
      expect(paths).not.toContain("/tr/blog/taslak-yazi");
      expect(paths.some((p) => p.includes("gizli-taslak"))).toBe(false);
      expect(paths.some((p) => p.includes("kategori"))).toBe(false); // kategori yayından kaldırıldı
    });
  });

  it("izin matrisi: içerik uçları API'de korunur", async () => {
    const cases: [LoggedIn, string, string, number][] = [
      [rm, "GET", "/pages", 403],
      [rm, "GET", "/menu", 403],
      [viewer, "PUT", "/settings/images", 403],
      [editor, "PUT", "/settings/images", 403],
      [viewer, "GET", "/shared-lists", 200],
      [editor, "POST", "/blog/categories", 400], // izin var, gövde geçersiz
      [viewer, "POST", "/blog/categories", 403],
    ];
    for (const [user, method, path, status] of cases) {
      const res =
        method === "GET"
          ? await user.client.get(path)
          : method === "PUT"
            ? await user.client.put(path, {})
            : await user.client.post(path, {});
      expect(`${method} ${path} ${res.status}`).toBe(`${method} ${path} ${status}`);
    }
  });
});
