import {
  auditEvents,
  mediaAssets,
  siteSettings,
  storageDeletions,
  villaImages,
} from "@villa/db/schema";
import { and, eq } from "drizzle-orm";
import { shortCode, storageKeys } from "@villa/domain";
import sharp from "sharp";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  createRegion,
  createVilla,
  expectStatus,
  json,
  sampleJpeg,
  uploadImage,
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

interface Image {
  id: string;
  status: string;
  isCover: boolean;
  sortOrder: number;
  fileBase: string;
  alts: Record<string, string>;
  variants: { width: number; url: string }[];
}

describe.skipIf(!hasInfra)("görseller ve fiyatlar", () => {
  let env: TestEnv;
  let root: LoggedIn;
  let editor: LoggedIn;
  let viewer: LoggedIn;
  let region: string;

  beforeAll(async () => {
    env = await createTestEnv();
    root = await bootstrapSuperAdmin(env);
    editor = await inviteUser(env, root.client, "editor@example.com", ["editor"]);
    viewer = await inviteUser(env, root.client, "viewer@example.com", ["viewer"]);
    region = await createRegion(root, "Kalkan");
  });
  afterAll(() => env?.close());
  beforeEach(async () => {
    for (const u of [root, editor, viewer]) await ensureSession(env, u);
  });

  const images = async (villaId: string) =>
    json<Image[]>(await root.client.get(`/villas/${villaId}/images`));

  describe("görsel yükleme ve işleme", () => {
    it("imzalı yükleme → işleme: WebP boyutları herkese açık depoda, orijinal özel depoda, ham yükleme silinir; ilk görsel kapak", async () => {
      const v = await createVilla(editor, "Görsel Villa", region);
      const { imageId, response } = await uploadImage(env, editor, v.id);
      const img = await json<Image>(await expectStatus(response, 200));
      expect(img).toMatchObject({ status: "ready", isCover: true, fileBase: "gorsel-villa-0001" });
      expect(img.variants.map((x) => x.width)).toEqual([2048, 1280, 800, 400]);
      expect(img.variants[0]!.url).toBe(
        `https://media.test/${storageKeys.variant(v.id, imageId, "gorsel-villa-0001", 2048)}`,
      );
      const publicKeys = env.storage.keys("public");
      expect(publicKeys.filter((k) => k.includes(shortCode(imageId)))).toHaveLength(4);
      expect(
        env.storage.has("private", storageKeys.original(v.id, imageId, "gorsel-villa-0001")),
      ).toBe(true);
      expect(env.storage.has("private", `uploads/${imageId}`)).toBe(false);
      for (const key of publicKeys.filter((k) => k.includes(shortCode(imageId)))) {
        const meta = await sharp((await env.storage.get("public", key, 1e8))!).metadata();
        expect(meta.format).toBe("webp");
        expect(meta.exif).toBeUndefined();
      }
      const second = await uploadImage(env, editor, v.id);
      expect((await json<Image>(second.response)).isCover).toBe(false);
    });

    it("istemcinin bildirdiği tipe güvenilmez: görsel olmayan dosya reddedilir, kayıt 'failed', dosya silinir", async () => {
      const v = await createVilla(editor, "Sahte Görsel Villa", region);
      const fake = Buffer.from("<?php system($_GET['c']); ?>".padEnd(2000, " "));
      const { imageId, response } = await uploadImage(env, editor, v.id, fake, "image/jpeg");
      expect(response.status).toBe(400);
      const [row] = await env.database.db
        .select({ status: villaImages.status })
        .from(villaImages)
        .where(eq(villaImages.id, imageId));
      expect(row!.status).toBe("failed");
      expect(env.storage.has("private", `uploads/${imageId}`)).toBe(false);
      expect((await editor.client.post(`/villas/${v.id}/images/${imageId}/complete`)).status).toBe(
        409,
      );
      expect((await auditActions(env, "villa.image.rejected")).length).toBe(1);
    });

    it("yükleme isteği doğrulanır: tip, boyut; yüklenmeden tamamlanamaz", async () => {
      const v = await createVilla(editor, "Kural Villa", region);
      expect(
        (
          await editor.client.post(`/villas/${v.id}/images/uploads`, {
            contentType: "image/svg+xml",
            byteSize: 100,
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await editor.client.post(`/villas/${v.id}/images/uploads`, {
            contentType: "image/jpeg",
            byteSize: 26 * 1024 * 1024,
          })
        ).status,
      ).toBe(400);
      const start = await json<{ imageId: string }>(
        await editor.client.post(`/villas/${v.id}/images/uploads`, {
          contentType: "image/jpeg",
          byteSize: 1000,
        }),
      );
      expect(
        (await editor.client.post(`/villas/${v.id}/images/${start.imageId}/complete`)).status,
      ).toBe(409);
      // Çok küçük görsel
      const small = await sharp({
        create: { width: 500, height: 400, channels: 3, background: "#123" },
      })
        .jpeg()
        .toBuffer();
      expect((await uploadImage(env, editor, v.id, small)).response.status).toBe(400);
      // Görüntüleyici yükleyemez
      expect(
        (
          await viewer.client.post(`/villas/${v.id}/images/uploads`, {
            contentType: "image/jpeg",
            byteSize: 1000,
          })
        ).status,
      ).toBe(403);
    });

    it("sıralama tam liste ister; kapak değiştirilir; alt metin dil bazında", async () => {
      const v = await createVilla(editor, "Sıra Villa", region);
      const a = (await uploadImage(env, editor, v.id)).imageId;
      const b = (await uploadImage(env, editor, v.id)).imageId;
      expect(
        (await editor.client.put(`/villas/${v.id}/images/order`, { imageIds: [b] })).status,
      ).toBe(409);
      await expectStatus(
        await editor.client.put(`/villas/${v.id}/images/order`, { imageIds: [b, a] }),
        200,
      );
      expect((await images(v.id)).map((i) => i.id)).toEqual([b, a]);
      await expectStatus(await editor.client.post(`/villas/${v.id}/images/${b}/cover`), 200);
      expect((await images(v.id)).find((i) => i.isCover)!.id).toBe(b);
      await expectStatus(
        await editor.client.patch(`/villas/${v.id}/images/${a}`, {
          alts: { tr: "Havuz manzarası", en: "Pool view" },
        }),
        200,
      );
      expect((await images(v.id)).find((i) => i.id === a)!.alts).toEqual({
        en: "Pool view",
        tr: "Havuz manzarası",
      });
      expect(
        (await editor.client.patch(`/villas/${v.id}/images/${a}`, { alts: { fr: "x" } })).status,
      ).toBe(400);
    });

    it("KRR-21: Editör görsel silemez; silme yetkisi rolle sonradan verilebilir", async () => {
      const v = await createVilla(editor, "Silme Villa", region);
      const a = (await uploadImage(env, editor, v.id)).imageId;
      expect((await editor.client.delete(`/villas/${v.id}/images/${a}`)).status).toBe(403);
      const role = await json<{ permissions: string[] }>(
        await root.client.get(`/roles/${env.roleIds["editor"]}`),
      );
      await root.client.put(`/roles/${env.roleIds["editor"]}/permissions`, {
        permissions: [...role.permissions, "media.delete"],
      });
      expect((await editor.client.delete(`/villas/${v.id}/images/${a}`)).status).toBe(204);
      await root.client.put(`/roles/${env.roleIds["editor"]}/permissions`, {
        permissions: role.permissions,
      });
    });

    it("silme: dosyalar depodan silinir; kapak silinince sıradaki kapak olur; depo erişilemezse kuyrukta kalır", async () => {
      const v = await createVilla(editor, "Kuyruk Villa", region);
      const a = (await uploadImage(env, editor, v.id)).imageId;
      const b = (await uploadImage(env, editor, v.id)).imageId;
      await expectStatus(await root.client.delete(`/villas/${v.id}/images/${a}`), 204);
      expect(env.storage.keys("public").some((k) => k.includes(shortCode(a)))).toBe(false);
      expect(env.storage.has("private", storageKeys.original(v.id, a, "kuyruk-villa-0001"))).toBe(
        false,
      );
      expect((await images(v.id)).find((i) => i.id === b)!.isCover).toBe(true);

      env.storage.failDeletes = true;
      await expectStatus(await root.client.delete(`/villas/${v.id}/images/${b}`), 204);
      const queued = await env.database.db.select().from(storageDeletions);
      expect(queued.filter((q) => q.key.includes(shortCode(b))).length).toBeGreaterThanOrEqual(4);
      expect(queued.every((q) => q.attempts >= 1 && q.lastError)).toBe(true);
      env.storage.failDeletes = false;
      const { flushStorageDeletions } = await import("../../src/admin/media-routes.ts");
      await flushStorageDeletions(env.services);
      expect(await env.database.db.select().from(storageDeletions)).toEqual([]);
      expect(env.storage.keys("public").some((k) => k.includes(shortCode(b)))).toBe(false);
    });

    it("yayındaki villanın son görseli silinemez", async () => {
      const v = await createVilla(editor, "Yayın Görsel Villa", region);
      const d = await json<Record<string, unknown>>(await root.client.get(`/villas/${v.id}`));
      const { saveBody } = await import("./fixtures.ts");
      await root.client.put(`/villas/${v.id}`, saveBody(d, { maxGuests: 4 }));
      const a = (await uploadImage(env, editor, v.id)).imageId;
      const today = new Date(env.clock.ms).toISOString().slice(0, 10);
      const last = new Date(env.clock.ms + 300 * 86_400_000).toISOString().slice(0, 10);
      await expectStatus(
        await root.client.post(`/villas/${v.id}/prices`, {
          firstNight: today,
          lastNight: last,
          nightlyAmount: "5000",
          currency: "TRY",
        }),
        201,
      );
      await expectStatus(await root.client.post(`/villas/${v.id}/publish`), 200);
      expect((await root.client.delete(`/villas/${v.id}/images/${a}`)).status).toBe(409);
    });

    it("filigran açıkken her boyuta filigran eklenir", async () => {
      const logo = await sharp({
        create: { width: 300, height: 100, channels: 4, background: "#ffffff" },
      })
        .png()
        .toBuffer();
      // Filigran logosu bir medya varlığıdır (ADR 0016)
      await env.storage.put("public", "site/watermark.webp", logo, "image/png");
      const [asset] = await env.database.db
        .insert(mediaAssets)
        .values({
          purpose: "watermark_logo",
          status: "ready",
          fileBase: "filigran",
          originalKey: "originals/assets/filigran",
          variants: [{ width: 300, height: 100, key: "site/watermark.webp", bytes: logo.length }],
          width: 300,
          height: 100,
        })
        .returning({ id: mediaAssets.id });
      await env.database.db.update(siteSettings).set({
        watermarkEnabled: true,
        watermarkLogoAssetId: asset!.id,
        watermarkPosition: "bottom-right",
        watermarkOpacity: "1",
        watermarkSizePercent: 20,
      });
      const v = await createVilla(editor, "Filigran Villa", region);
      const black = await sharp({
        create: { width: 1600, height: 1200, channels: 3, background: "#000" },
      })
        .jpeg()
        .toBuffer();
      const img = await json<Image>((await uploadImage(env, editor, v.id, black)).response);
      const key = img.variants.find((x) => x.width === 800)!.url.replace("https://media.test/", "");
      const { data, info } = await sharp((await env.storage.get("public", key, 1e8))!)
        .raw()
        .toBuffer({ resolveWithObject: true });
      const at = (x: number, y: number) => data[(y * info.width + x) * info.channels]!;
      expect(at(5, 5)).toBeLessThan(20);
      expect(at(info.width - 30, info.height - 20)).toBeGreaterThan(200);
      await env.database.db.update(siteSettings).set({ watermarkEnabled: false });
    });

    it("villa başına görsel sınırı aşılmaz", async () => {
      const v = await createVilla(editor, "Sınır Villa", region);
      await env.database.db.insert(villaImages).values(
        Array.from({ length: 80 }, (_, i) => ({
          villaId: v.id,
          fileBase: `x-${i}`,
          sortOrder: i,
        })),
      );
      expect(
        (
          await editor.client.post(`/villas/${v.id}/images/uploads`, {
            contentType: "image/jpeg",
            byteSize: (await sampleJpeg()).length,
          })
        ).status,
      ).toBe(409);
    });
  });

  describe("fiyat ve indirim dönemleri", () => {
    type Overview = {
      prices: {
        id: string;
        firstNight: string;
        lastNight: string;
        checkOut: string;
        nightlyMinor: number;
        currency: string;
      }[];
      discounts: {
        id: string;
        firstNight: string;
        lastNight: string;
        kind: string;
        percentBp: number | null;
        fixedMinor: number | null;
        fixedCurrency: string | null;
      }[];
      coverage: { unpriced: { firstNight: string; lastNight: string; nights: number }[] };
    };
    const overview = async (villaId: string, q = "") =>
      json<Overview>(await root.client.get(`/villas/${villaId}/prices${q}`));
    const add = (
      villaId: string,
      firstNight: string,
      lastNight: string,
      nightlyAmount: string,
      mode = "strict",
      user = root,
    ) =>
      user.client.post(`/villas/${villaId}/prices`, {
        firstNight,
        lastNight,
        nightlyAmount,
        currency: "TRY",
        mode,
      });

    it("toplu giriş: hepsi tek işlemde; çakışmada hiçbiri yazılmaz, üzerine yaz diğer geceleri korur", async () => {
      const v = await createVilla(editor, "Toplu Villa", region);
      const p = (firstNight: string, lastNight: string, nightlyAmount: string) => ({
        firstNight,
        lastNight,
        nightlyAmount,
        currency: "TRY",
      });
      const bulk = (periods: object[], mode?: string) =>
        root.client.post(`/villas/${v.id}/prices/bulk`, { periods, ...(mode ? { mode } : {}) });
      const list = async () =>
        (await overview(v.id)).prices.map((x) => [x.firstNight, x.lastNight, x.nightlyMinor]);
      const season = [
        p("2027-05-01", "2027-05-14", "4500"),
        p("2027-05-15", "2027-05-19", "7500"),
        p("2027-05-20", "2027-05-31", "4500"),
      ];
      await expectStatus(await bulk(season), 201);
      expect(await list()).toEqual([
        ["2027-05-01", "2027-05-14", 450_000],
        ["2027-05-15", "2027-05-19", 750_000],
        ["2027-05-20", "2027-05-31", 450_000],
      ]);
      // İlk dönem boş tarihte, ikincisi çakışıyor: ilki de yazılmaz.
      const clash = [p("2027-04-01", "2027-04-30", "3000"), p("2027-05-10", "2027-05-12", "9000")];
      expect((await bulk(clash)).status).toBe(409);
      expect(await list()).toHaveLength(3);
      await expectStatus(await bulk(clash, "overwrite"), 201);
      expect(await list()).toEqual([
        ["2027-04-01", "2027-04-30", 300_000],
        ["2027-05-01", "2027-05-09", 450_000],
        ["2027-05-10", "2027-05-12", 900_000],
        ["2027-05-13", "2027-05-14", 450_000],
        ["2027-05-15", "2027-05-19", 750_000],
        ["2027-05-20", "2027-05-31", 450_000],
      ]);
      // Hepsini sil: ilk geceden son geceye temizlenir, silinenler etkinlik kaydında kalır.
      const all = { firstNight: "2027-04-01", lastNight: "2027-05-31" };
      expect((await viewer.client.post(`/villas/${v.id}/prices/clear`, all)).status).toBe(403);
      await expectStatus(await root.client.post(`/villas/${v.id}/prices/clear`, all), 200);
      expect(await list()).toEqual([]);
      const [log] = await env.database.db
        .select()
        .from(auditEvents)
        .where(and(eq(auditEvents.entityId, v.id), eq(auditEvents.action, "price.clear")));
      expect(log?.before).toHaveLength(6);
      // Gönderilen dönemler kendi aralarında çakışamaz; yetkisiz kullanıcı giremez.
      expect(
        (await bulk([p("2028-01-01", "2028-01-10", "1"), p("2028-01-10", "2028-01-12", "2")]))
          .status,
      ).toBe(409);
      expect(
        (await viewer.client.post(`/villas/${v.id}/prices/bulk`, { periods: season })).status,
      ).toBe(403);
    });

    it("mesajdan / fotoğraftan fiyat: kapalıyken yalnız Super Admin kullanır; anahtarı yalnız o çevirir", async () => {
      const v = await createVilla(root, "Kilit Villa", region);
      const bulk = (u: LoggedIn, nightlyAmount: string) =>
        u.client.post(`/villas/${v.id}/prices/bulk`, {
          mode: "overwrite",
          periods: [
            { firstNight: "2027-06-01", lastNight: "2027-06-10", nightlyAmount, currency: "TRY" },
          ],
        });
      const mine = async (u: LoggedIn) =>
        (await json<{ priceImport: object }>(await u.client.get("/me"))).priceImport;
      const admin = await inviteUser(env, root.client, "admin-kilit@example.com", ["admin"]);
      for (const u of [editor, admin]) {
        expect((await bulk(u, "5000")).status).toBe(403);
        expect(await mine(u)).toEqual({ allowed: false, enabled: false, whatsapp: null });
        const on = {
          priceImport: true,
          driveImport: true,
          whatsappCalendar: false,
          whatsapp: null,
        };
        expect((await u.client.put("/settings/paid-features", on)).status).toBe(403);
        expect((await u.client.get("/settings/paid-features")).status).toBe(403);
      }
      const photo = await admin.client.post(`/villas/${v.id}/prices/read-photo`, { data: "x" });
      expect(await photo.text()).toContain("açık değil");
      await expectStatus(await bulk(root, "5000"), 201);
      const set = (enabled: boolean, whatsapp: string | null) =>
        root.client.put("/settings/paid-features", {
          priceImport: enabled,
          driveImport: false,
          whatsappCalendar: false,
          whatsapp,
        });
      expect((await set(false, "123")).status).toBe(400);
      expect(await json(await expectStatus(await set(true, "0532 123 45 67"), 200))).toEqual({
        priceImport: true,
        driveImport: false,
        whatsappCalendar: false,
        whatsapp: "905321234567",
      });
      expect(await mine(admin)).toMatchObject({ allowed: true, whatsapp: "905321234567" });
      await expectStatus(await bulk(admin, "6000"), 201);
      await expectStatus(await set(false, ""), 200);
      expect((await bulk(admin, "7000")).status).toBe(403);
      expect(await auditActions(env, "settings.paid_features")).toHaveLength(2);
    });

    it("açıklama yazma: formdaki bilgiden üç dilde yazar, kaydetmez; yetki ister", async () => {
      const v = await createVilla(root, "Yazı Villa", region);
      const body = {
        title: "Villa Yazı",
        regionId: region,
        maxGuests: 4,
        bedrooms: 2,
        bathrooms: null,
        bedroomLayout: null,
        bathroomLayout: null,
        checkInTime: "16:00",
        checkOutTime: null,
        typeIds: [],
        featureIds: [],
        ruleIds: [],
        inclusionIds: [],
        pools: [{ kind: "main", widthM: 4, lengthM: 8, depthM: null, sheltered: true }],
        distances: [],
        locales: ["de", "tr"],
        length: "long",
        variant: 0,
      };
      const write = (u: LoggedIn, more: object = {}) =>
        u.client.post(`/villas/${v.id}/write-text`, { ...body, ...more });
      const res = await json<{
        texts: { locale: string; html: string; seoTitle: string }[];
        missing: string[];
      }>(await expectStatus(await write(root), 200));
      expect(res.texts.map((t) => t.locale)).toEqual(["de", "tr"]);
      expect(res.texts[0]!.html).toContain("8 × 4 m");
      expect(res.texts[1]!.html).toContain("Kalkan'da");
      expect(res.texts[0]!.seoTitle).toContain("Kalkan");
      expect(res.missing.join()).toContain("Özellikler");
      const after = await json<{ translations: { description: string | null }[] }>(
        await root.client.get(`/villas/${v.id}`),
      );
      expect(after.translations.every((t) => !t.description)).toBe(true);
      expect((await write(root, { title: " " })).status).toBe(400);
      expect((await write(root, { locales: ["ru"] })).status).toBe(400);
      const admin = await inviteUser(env, root.client, "yazi-admin@example.com", ["admin"]);
      await expectStatus(await write(admin), 200);
      expect((await write(viewer)).status).toBe(403);
    });

    it("mesafe önerisi: izin ister, kaydetmez; servis kapalıyken anlaşılır hata", async () => {
      const v = await createVilla(root, "Mesafe Villa", region);
      const at = { latitude: 36.3, longitude: 29.4 };
      const ask = (u: LoggedIn, body: object = at) =>
        u.client.post(`/villas/${v.id}/suggest-distances`, body);
      expect((await ask(viewer)).status).toBe(403);
      expect((await ask(root, { latitude: 136, longitude: 1 })).status).toBe(400);
      const place = await json<{ id: string }>(
        await expectStatus(
          await root.client.post("/distance-places", {
            translations: [{ locale: "tr", name: "Havaalanı (Dalaman)" }],
          }),
          201,
        ),
      );
      expect((await ask(root)).status).toBe(409);
      env.routes["https://routing.openstreetmap.de/"] = (_, url) => ({
        body: JSON.stringify({
          code: "Ok",
          distances: [url.pathname.split(";").map((_x, i) => i * 111_000)],
        }),
      });
      await new Promise((done) => setTimeout(done, 2100)); // iki saniyede bir hesap
      const r = await json<{ items: unknown[] }>(await expectStatus(await ask(root), 200));
      expect(r.items).toContainEqual({
        placeId: place.id,
        value: 111,
        unit: "km",
        found: "Dalaman Havalimanı",
      });
      const after = await json<{ distances: unknown[] }>(await root.client.get(`/villas/${v.id}`));
      expect(after.distances).toEqual([]);
    });

    describe("Drive'dan fotoğraf aktarma", () => {
      const DRIVE = "https://www.googleapis.com/drive/v3/files";
      const FOLDER = "application/vnd.google-apps.folder";
      const id = (n: string) => `drive-${n}-0000000000`;
      const json200 = (body: object) => ({ body: JSON.stringify(body) });
      const refuse = (status: number, reason: string) => ({
        status,
        body: JSON.stringify({ error: { message: reason, errors: [{ reason }] } }),
      });
      const photo = (n: string, more: object = {}) => ({
        id: id(n),
        name: `${n}.jpg`,
        mimeType: "image/jpeg",
        size: "5000000",
        thumbnailLink: "https://lh3.googleusercontent.com/drive-storage/x=s220",
        imageMediaMetadata: { width: 4000, height: 3000 },
        ...more,
      });
      const link = `https://drive.google.com/drive/folders/${id("kok")}?usp=sharing&resourcekey=0-abc`;
      const list = (u: LoggedIn, villaId: string, url = link) =>
        u.client.post(`/villas/${villaId}/images/drive/list`, { url });
      const take = (u: LoggedIn, villaId: string, fileId: string) =>
        u.client.post(`/villas/${villaId}/images/drive/import`, { fileId });
      const lastError = async (res: Response) =>
        (await json<{ error: { message: string } }>(res)).error.message;
      let v: { id: string };
      beforeAll(async () => {
        await ensureSession(env, root);
        v = await createVilla(root, "Drive Villa", region);
      });
      beforeEach(() => {
        env.services.integrations.driveKey = "gizli-drive";
        env.routes[`${DRIVE}/${id("kok")}`] = () =>
          json200({ id: id("kok"), name: "Villa In Love Yeni", mimeType: FOLDER });
      });
      afterEach(() => {
        env.services.integrations.driveKey = null;
        for (const k of Object.keys(env.routes))
          if (k.startsWith(DRIVE)) Reflect.deleteProperty(env.routes, k);
      });

      it("klasörü ve alt klasörü listeler; uygun olmayanın nedenini yazar; anahtar yalnız başlıkta", async () => {
        env.routes[`${DRIVE}?`] = (_req, url) => {
          const q = url.searchParams.get("q")!;
          if (q.includes(id("alt"))) return json200({ files: [photo("havuz")] });
          if (url.searchParams.get("pageToken"))
            return json200({ files: [photo("iki", { size: "30000000" })] });
          return json200({
            nextPageToken: "s2",
            files: [
              photo("bir"),
              { id: id("alt"), name: "Havuz", mimeType: FOLDER, resourceKey: "0-alt" },
              { id: id("video"), name: "v.mp4", mimeType: "video/mp4" },
              photo("iphone", { mimeType: "image/heif", thumbnailLink: "https://kotu.example/x" }),
            ],
          });
        };
        const res = await json<{
          folder: string;
          skipped: number;
          photos: { name: string; issue: string | null; thumb: string | null }[];
        }>(await expectStatus(await list(root, v.id), 200));
        expect(res).toMatchObject({ folder: "Villa In Love Yeni", skipped: 1 });
        expect(res.photos.map((p) => [p.name, p.issue])).toEqual([
          ["bir.jpg", null],
          ["iphone.jpg", "iPhone biçimi (HEIC). JPG olarak isteyin."],
          ["iki.jpg", "25 MB'tan büyük."],
          ["havuz.jpg", null],
        ]);
        expect(res.photos[0]!.thumb).toBe("https://lh3.googleusercontent.com/drive-storage/x=s320");
        expect(res.photos[1]!.thumb).toBeNull();
        const calls = env.http.calls.filter((x) => x.url.startsWith(DRIVE)).slice(-4);
        expect(calls.every((x) => !x.url.includes("gizli"))).toBe(true);
        expect(calls[0]!.request.headers).toMatchObject({
          "x-goog-api-key": "gizli-drive",
          "x-goog-drive-resource-keys": `${id("kok")}/0-abc`,
        });
        expect(calls[3]!.request.headers).toMatchObject({
          "x-goog-drive-resource-keys": `${id("alt")}/0-alt`,
        });
      });

      it("seçilen fotoğraf indirilir, elle yüklenen gibi işlenir; indirilemeyen yarım kayıt bırakmaz", async () => {
        const jpeg = await sampleJpeg();
        env.routes[`${DRIVE}/${id("bir")}`] = () => ({
          body: jpeg,
          headers: { "content-type": "image/jpeg" },
        });
        const img = await json<Image>(await expectStatus(await take(root, v.id, id("bir")), 201));
        expect(img).toMatchObject({ status: "ready", isCover: true });
        expect(img.variants.length).toBeGreaterThan(1);
        env.routes[`${DRIVE}/${id("iki")}`] = () => refuse(403, "downloadQuotaExceeded");
        expect(await lastError(await take(root, v.id, id("iki")))).toContain("çok indirilmiş");
        env.routes[`${DRIVE}/${id("iki")}`] = () => ({
          body: "<html>",
          headers: { "content-type": "text/html" },
        });
        expect((await take(root, v.id, id("iki"))).status).toBe(400);
        env.routes[`${DRIVE}/${id("iki")}`] = () => ({ body: Buffer.alloc(26 * 1024 * 1024) });
        expect(await lastError(await take(root, v.id, id("iki")))).toContain("25 MB");
        expect(await images(v.id)).toHaveLength(1);
      });

      it("yabancı adres, kapalı klasör ve bozuk anahtar anlaşılır hata verir; yabancı adrese istek gitmez", async () => {
        const before = env.http.calls.length;
        for (const url of [
          "https://evil.example/drive/folders/1HUIg8qmexSvNcs",
          "https://drive.google.com.evil.example/drive/folders/1HUIg8qmexSvNcs",
          "https://drive.google.com/drive/my-drive",
          "merhaba",
        ])
          expect((await list(root, v.id, url)).status).toBe(400);
        expect(env.http.calls.length).toBe(before);
        env.routes[`${DRIVE}/${id("kok")}`] = () => refuse(404, "notFound");
        expect(await lastError(await list(root, v.id))).toContain("Bağlantıya sahip olan herkes");
        env.routes[`${DRIVE}/${id("kok")}`] = () => refuse(403, "accessNotConfigured");
        expect(await lastError(await list(root, v.id))).toContain("anahtarı çalışmıyor");
        env.services.integrations.driveKey = null;
        expect(await lastError(await list(root, v.id))).toContain("henüz girilmemiş");
        expect(await json(await root.client.get("/me"))).toMatchObject({
          driveImport: { allowed: true, enabled: false, ready: false },
        });
      });

      it("kilitliyken yalnız Super Admin kullanır; fiyat kilidinden bağımsızdır", async () => {
        const admin = await inviteUser(env, root.client, "drive-admin@example.com", ["admin"]);
        env.routes[`${DRIVE}?`] = () => json200({ files: [] });
        const set = (priceImport: boolean, driveImport: boolean) =>
          root.client.put("/settings/paid-features", {
            priceImport,
            driveImport,
            whatsappCalendar: false,
            whatsapp: null,
          });
        await expectStatus(await set(true, false), 200);
        expect((await list(admin, v.id)).status).toBe(403);
        expect((await take(admin, v.id, id("bir"))).status).toBe(403);
        await expectStatus(await set(false, true), 200);
        await expectStatus(await list(admin, v.id), 200);
        expect((await list(viewer, v.id)).status).toBe(403);
        await expectStatus(await set(false, false), 200);
      });
    });

    describe("fotoğraftan okuma", () => {
      const GOOGLE = "https://generativelanguage.googleapis.com/v1beta/models/";
      const data = `/9j/${"A".repeat(80_000)}==`;
      const read = async (user: LoggedIn, body: object = { data }) => {
        const v = await createVilla(root, "Foto Villa", region);
        return user.client.post(`/villas/${v.id}/prices/read-photo`, body);
      };
      const reply = (text: string) => ({
        body: JSON.stringify({
          candidates: [{ content: { parts: [{ text: "düşünce", thought: true }, { text }] } }],
        }),
      });
      afterEach(() => {
        env.services.integrations.geminiKey = null;
        for (const k of Object.keys(env.routes))
          if (k.startsWith(GOOGLE)) Reflect.deleteProperty(env.routes, k);
      });

      it("anahtar yokken kapalı; varken metin döner, anahtar yalnız başlıkta gider", async () => {
        expect((await read(root)).status).toBe(409);
        expect(await json(await root.client.get("/me"))).toMatchObject({ photoReader: false });
        env.services.integrations.geminiKey = "gizli-anahtar";
        env.routes[GOOGLE] = () => reply("15 - 30 Nisan | 24.500 TL");
        const res = await expectStatus(await read(root), 200);
        expect(await json(res)).toEqual({ text: "15 - 30 Nisan | 24.500 TL" });
        const call = env.http.calls.at(-1)!;
        expect(call.url).not.toContain("gizli");
        expect(call.request.headers).toMatchObject({ "x-goog-api-key": "gizli-anahtar" });
        const me = await (await root.client.get("/me")).text();
        expect(me).toContain('"photoReader":true');
        expect(me).not.toContain("gizli");
      });

      it("ilk model doluysa ikincisi denenir; kota, anahtar ve boş fotoğraf anlaşılır hata verir", async () => {
        env.services.integrations.geminiKey = "k";
        env.routes[`${GOOGLE}gemini-3.8`] = () => ({ status: 429, body: "{}" });
        env.routes[GOOGLE] = () => reply("Temmuz | 9.500 TL");
        await expectStatus(await read(root), 200);
        env.routes[GOOGLE] = () => ({ status: 429, body: "{}" });
        expect((await read(root)).status).toBe(429);
        env.routes[`${GOOGLE}gemini-3.8`] = () => reply("OKUNAMADI");
        expect((await read(root)).status).toBe(400);
        env.routes[`${GOOGLE}gemini-3.8`] = () => ({
          status: 400,
          body: JSON.stringify({ error: { message: "API key not valid." } }),
        });
        expect((await read(root)).status).toBe(409);
      });

      it("yetkisiz kullanıcı ve JPEG olmayan içerik reddedilir; diğer uçların boyut sınırı aynı kalır", async () => {
        env.services.integrations.geminiKey = "k";
        expect((await read(viewer)).status).toBe(403);
        expect((await read(root, { data: "PHN2Zz4=" })).status).toBe(400);
        const big = await root.client.post("/villas", { title: "x".repeat(80_000) });
        expect(await big.text()).toContain("çok büyük");
      });
    });

    it("son gece dahil girilir, yarı açık saklanır; tutar kuruşa çevrilir", async () => {
      const v = await createVilla(editor, "Fiyat Villa", region);
      await expectStatus(await add(v.id, "2027-06-01", "2027-06-30", "12500.50"), 201);
      const o = await overview(v.id, "?from=2027-05-30&to=2027-07-02");
      expect(o.prices).toEqual([
        expect.objectContaining({
          firstNight: "2027-06-01",
          lastNight: "2027-06-30",
          checkOut: "2027-07-01",
          nightlyMinor: 1_250_050,
        }),
      ]);
      expect(o.coverage.unpriced).toEqual([
        expect.objectContaining({ firstNight: "2027-05-30", lastNight: "2027-05-31", nights: 2 }),
        expect.objectContaining({ firstNight: "2027-07-01", lastNight: "2027-07-01", nights: 1 }),
      ]);
    });

    it("strict modda çakışma 409 ve çakışan dönem bildirilir; uç uca dönemler çakışmaz", async () => {
      const v = await createVilla(editor, "Çakışma Villa", region);
      await expectStatus(await add(v.id, "2027-06-01", "2027-06-30", "1000"), 201);
      const clash = await add(v.id, "2027-06-30", "2027-07-10", "1000");
      expect(clash.status).toBe(409);
      expect((await json<{ error: { message: string } }>(clash)).error.message).toContain(
        "2027-06-01 – 2027-06-30",
      );
      await expectStatus(await add(v.id, "2027-07-01", "2027-07-10", "1000"), 201);
    });

    it("overwrite: aralıktaki dönemler kırpılır/bölünür, dışarıdaki gecelerin fiyatı değişmez", async () => {
      const v = await createVilla(editor, "Üzerine Yaz Villa", region);
      await add(v.id, "2027-06-01", "2027-06-30", "1000");
      await expectStatus(await add(v.id, "2027-06-10", "2027-06-19", "2000", "overwrite"), 201);
      const o = await overview(v.id, "?from=2027-06-01&to=2027-07-01");
      expect(o.prices.map((p) => [p.firstNight, p.lastNight, p.nightlyMinor])).toEqual([
        ["2027-06-01", "2027-06-09", 100_000],
        ["2027-06-10", "2027-06-19", 200_000],
        ["2027-06-20", "2027-06-30", 100_000],
      ]);
      expect(o.coverage.unpriced).toEqual([]);
      expect((await auditActions(env, "price.overwrite")).length).toBe(1);
    });

    it("temizleme aralığı fiyatsız bırakır ve eksik gece kontrolünde görünür", async () => {
      const v = await createVilla(editor, "Temizle Villa", region);
      await add(v.id, "2027-06-01", "2027-06-30", "1000");
      await expectStatus(
        await root.client.post(`/villas/${v.id}/prices/clear`, {
          firstNight: "2027-06-10",
          lastNight: "2027-06-12",
        }),
        200,
      );
      const o = await overview(v.id, "?from=2027-06-01&to=2027-07-01");
      expect(o.coverage.unpriced).toEqual([
        expect.objectContaining({ firstNight: "2027-06-10", lastNight: "2027-06-12", nights: 3 }),
      ]);
    });

    it("düzenleme: başka dönemle çakışırsa 409; geçersiz tarih/tutar alan bazlı hata", async () => {
      const v = await createVilla(editor, "Düzenle Villa", region);
      await add(v.id, "2027-06-01", "2027-06-10", "1000");
      await add(v.id, "2027-06-11", "2027-06-20", "1000");
      const [first] = (await overview(v.id, "?from=2027-06-01&to=2027-06-30")).prices;
      expect(
        (
          await root.client.put(`/villas/${v.id}/prices/${first!.id}`, {
            firstNight: "2027-06-01",
            lastNight: "2027-06-15",
            nightlyAmount: "1000",
            currency: "TRY",
          })
        ).status,
      ).toBe(409);
      await expectStatus(
        await root.client.put(`/villas/${v.id}/prices/${first!.id}`, {
          firstNight: "2027-06-01",
          lastNight: "2027-06-10",
          nightlyAmount: "1500",
          currency: "EUR",
        }),
        200,
      );
      expect((await add(v.id, "2027-07-10", "2027-07-01", "1000")).status).toBe(400);
      expect((await add(v.id, "2027-02-30", "2027-03-01", "1000")).status).toBe(400);
      expect((await add(v.id, "2027-08-01", "2027-08-02", "0")).status).toBe(400);
      expect((await add(v.id, "2027-08-01", "2030-01-01", "10")).status).toBe(400);
    });

    it("eşzamanlı üzerine yazmalar sıraya girer; sonuç çakışmasız", async () => {
      const v = await createVilla(editor, "Eşzamanlı Fiyat Villa", region);
      await add(v.id, "2027-06-01", "2027-06-30", "1000");
      const results = await Promise.all([
        add(v.id, "2027-06-05", "2027-06-15", "2000", "overwrite"),
        add(v.id, "2027-06-10", "2027-06-20", "3000", "overwrite"),
        add(v.id, "2027-06-12", "2027-06-25", "4000", "overwrite"),
      ]);
      expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
      const prices = (await overview(v.id, "?from=2027-06-01&to=2027-07-01")).prices;
      for (let i = 1; i < prices.length; i++)
        expect(prices[i]!.firstNight > prices[i - 1]!.lastNight).toBe(true);
      expect((await overview(v.id, "?from=2027-06-01&to=2027-07-01")).coverage.unpriced).toEqual(
        [],
      );
    });

    it("indirim: yüzde veya özel fiyat; şekil doğrulanır; çakışma kuralları aynı", async () => {
      const v = await createVilla(editor, "İndirim Villa", region);
      await expectStatus(
        await root.client.post(`/villas/${v.id}/discounts`, {
          firstNight: "2027-06-01",
          lastNight: "2027-06-10",
          kind: "percent",
          percent: 15,
        }),
        201,
      );
      expect(
        (
          await root.client.post(`/villas/${v.id}/discounts`, {
            firstNight: "2027-06-05",
            lastNight: "2027-06-15",
            kind: "percent",
            percent: 10,
          })
        ).status,
      ).toBe(409);
      expect(
        (
          await root.client.post(`/villas/${v.id}/discounts`, {
            firstNight: "2027-07-01",
            lastNight: "2027-07-02",
            kind: "fixed",
            percent: 10,
          })
        ).status,
      ).toBe(400);
      // Özel gecelik fiyatın para birimi fiyat döneminden gelir; gönderilen para birimi yok sayılır
      await expectStatus(
        await root.client.post(`/villas/${v.id}/prices`, {
          firstNight: "2027-06-01",
          lastNight: "2027-06-30",
          nightlyAmount: "1000",
          currency: "EUR",
        }),
        201,
      );
      await expectStatus(
        await root.client.post(`/villas/${v.id}/discounts`, {
          firstNight: "2027-06-05",
          lastNight: "2027-06-15",
          kind: "fixed",
          fixedAmount: "900",
          fixedCurrency: "TRY",
          mode: "overwrite",
        }),
        201,
      );
      const d = (await overview(v.id)).discounts;
      expect(d.map((x) => [x.firstNight, x.lastNight, x.kind])).toEqual([
        ["2027-06-01", "2027-06-04", "percent"],
        ["2027-06-05", "2027-06-15", "fixed"],
      ]);
      expect(d[0]!.percentBp).toBe(1500);
      expect([d[1]!.fixedMinor, d[1]!.fixedCurrency]).toEqual([90_000, "EUR"]);
    });

    it("özel gecelik fiyat: para birimi gerçek fiyattan otomatik; fiyat yoksa veya para birimleri karışıksa reddedilir; fiyatın para birimi tutarsız değiştirilemez", async () => {
      const v = await createVilla(editor, "Kur İndirim Villa", region);
      const price = (first: string, last: string, currency: string) =>
        root.client.post(`/villas/${v.id}/prices`, {
          firstNight: first,
          lastNight: last,
          nightlyAmount: "10000",
          currency,
        });
      const fixed = (first: string, last: string, body: object = {}) =>
        root.client.post(`/villas/${v.id}/discounts`, {
          firstNight: first,
          lastNight: last,
          kind: "fixed",
          fixedAmount: "8500",
          ...body,
        });
      await expectStatus(await price("2027-07-01", "2027-07-31", "TRY"), 201);
      await expectStatus(await price("2027-08-01", "2027-08-31", "GBP"), 201);
      // Fiyatı olmayan tarihler
      const none = await fixed("2027-09-01", "2027-09-05");
      expect(none.status).toBe(400);
      expect(JSON.stringify(await none.json())).toContain("önce bu tarihlere fiyat girin");
      // TRY ve GBP dönemlerine yayılan aralık
      const mixed = await fixed("2027-07-30", "2027-08-02");
      expect(mixed.status).toBe(400);
      expect(JSON.stringify(await mixed.json())).toContain("TRY ve GBP");
      // GBP dönemi: para birimi GBP olur (para birimi gönderilmese de, TRY gönderilse de)
      await expectStatus(await fixed("2027-08-10", "2027-08-12", { fixedCurrency: "TRY" }), 201);
      await expectStatus(await fixed("2027-07-10", "2027-07-12"), 201);
      const d = (await overview(v.id)).discounts;
      expect(d.map((x) => [x.firstNight, x.fixedMinor, x.fixedCurrency])).toEqual([
        ["2027-07-10", 850_000, "TRY"],
        ["2027-08-10", 850_000, "GBP"],
      ]);
      // GBP özel fiyatı olan tarihlerin fiyatı TRY yapılamaz (özel fiyat tutarsız kalırdı)
      const clash = await root.client.post(`/villas/${v.id}/prices`, {
        firstNight: "2027-08-01",
        lastNight: "2027-08-31",
        nightlyAmount: "500000",
        currency: "TRY",
        mode: "overwrite",
      });
      expect(clash.status).toBe(409);
      expect(JSON.stringify(await clash.json())).toContain("GBP ile girilmiş özel gecelik fiyat");
      const prices = (await overview(v.id)).prices;
      expect(prices.map((p) => p.currency)).toEqual(["TRY", "GBP"]); // değişmedi
    });

    it("yetkiler: Editör fiyat görür ama giremez; Görüntüleyici görür; overwrite düzenleme izni ister", async () => {
      const v = await createVilla(editor, "Yetki Fiyat Villa", region);
      expect((await editor.client.get(`/villas/${v.id}/prices`)).status).toBe(200);
      expect((await add(v.id, "2027-06-01", "2027-06-02", "100", "strict", editor)).status).toBe(
        403,
      );
      expect((await viewer.client.get(`/villas/${v.id}/prices`)).status).toBe(200);
      const creator = await inviteUser(env, root.client, "pricer@example.com", []);
      const role = await json<{ id: string }>(
        await root.client.post("/roles", {
          key: "price_entry",
          name: "Fiyat Girişi",
          permissions: ["prices.view", "prices.create"],
        }),
      );
      await root.client.put(`/users/${creator.userId}/roles`, { roleIds: [role.id] });
      expect((await add(v.id, "2027-06-01", "2027-06-02", "100", "strict", creator)).status).toBe(
        201,
      );
      expect(
        (await add(v.id, "2027-06-01", "2027-06-02", "200", "overwrite", creator)).status,
      ).toBe(403);
    });
  });
});
