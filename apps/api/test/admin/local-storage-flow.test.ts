import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { storageKeys } from "@villa/domain";
import { createApp } from "../../src/app.ts";
import { LocalStorage } from "../../src/storage/local.ts";
import { MemoryStorage } from "../../src/storage/memory.ts";
import { createRegion, createVilla, expectStatus, json, sampleJpeg } from "./fixtures.ts";
import {
  bootstrapSuperAdmin,
  createTestEnv,
  hasInfra,
  type LoggedIn,
  type TestEnv,
} from "./harness.ts";

interface Image {
  id: string;
  status: string;
  fileBase: string;
  variants: { width: number; url: string }[];
}

describe.skipIf(!hasInfra)("yerel dosya deposuyla uçtan uca görsel yükleme", () => {
  let env: TestEnv;
  let root: LoggedIn;
  let dir: string;
  let storage: LocalStorage;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "villa-local-flow-"));
    storage = new LocalStorage({
      root: dir,
      uploadBaseUrl: "https://admin.test.local/api/local-storage/upload",
      publicBaseUrl: "https://site.test.local/media",
      secret: Buffer.alloc(32, 1),
    });
    env = await createTestEnv({ storage });
    root = await bootstrapSuperAdmin(env);
  });
  afterAll(async () => {
    await env?.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("imzalı PUT → tamamla → WebP boyutları diskte; açık adresten okunur; orijinal yalnız kapalı klasörde", async () => {
    const region = await createRegion(root, "Kaş");
    const v = await createVilla(root, "Disk Villa", region);
    const file = await sampleJpeg();
    const start = await json<{
      imageId: string;
      upload: { url: string; headers: Record<string, string> };
    }>(
      await expectStatus(
        await root.client.post(`/villas/${v.id}/images/uploads`, {
          contentType: "image/jpeg",
          byteSize: file.length,
        }),
        201,
      ),
    );
    // Admin `/api` köprüsü öneki atar: tarayıcının adresi API'de /local-storage/upload/...'a düşer.
    const path = new URL(start.upload.url).pathname.replace(/^\/api/, "");
    const put = await env.app.request(path, {
      method: "PUT",
      headers: start.upload.headers,
      body: file,
    });
    expect(put.status).toBe(200);
    const img = await json<Image>(
      await expectStatus(
        await root.client.post(`/villas/${v.id}/images/${start.imageId}/complete`),
        200,
      ),
    );
    expect(img.status).toBe("ready");
    expect(img.variants.map((x) => x.width)).toEqual([2048, 1280, 800, 400]);
    const url = new URL(img.variants[3]!.url);
    expect(url.origin).toBe("https://site.test.local");
    expect(url.pathname).toBe(
      `/media/${storageKeys.variant(v.id, start.imageId, img.fileBase, 400)}`,
    );

    const served = await env.app.request(url.pathname.replace(/^\/media/, "/local-storage/public"));
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("image/webp");
    expect((await sharp(Buffer.from(await served.arrayBuffer())).metadata()).format).toBe("webp");

    const original = storageKeys.original(v.id, start.imageId, img.fileBase);
    expect(await readdir(join(dir, "private", ...original.split("/").slice(0, -1)))).toContain(
      original.split("/").at(-1),
    );
    expect(await storage.get("private", `uploads/${start.imageId}`, 1e8)).toBeNull();
    // orijinal açık adresten hiçbir yolla okunamaz
    for (const p of [original, `../private/${original}`])
      expect((await env.app.request(`/local-storage/public/${p}`)).status).toBe(404);
  });

  it("aynı belirteç başka dosya boyutuyla kullanılamaz", async () => {
    const region = await createRegion(root, "Kalkan");
    const v = await createVilla(root, "Disk Villa İki", region);
    const start = await json<{ upload: { url: string } }>(
      await root.client.post(`/villas/${v.id}/images/uploads`, {
        contentType: "image/jpeg",
        byteSize: 10,
      }),
    );
    const res = await env.app.request(new URL(start.upload.url).pathname.replace(/^\/api/, ""), {
      method: "PUT",
      headers: { "content-type": "image/jpeg" },
      body: Buffer.alloc(11),
    });
    expect(res.status).toBe(403);
  });

  it("bellek deposu ve R2 sürücülerinde yerel depo uçları bağlanmaz", async () => {
    const app = createApp({
      version: "t",
      healthChecks: {},
      admin: { ...env.services, storage: new MemoryStorage() },
    });
    expect((await app.request("/local-storage/public/x.webp")).status).toBe(404);
    expect(
      (await app.request("/local-storage/upload/a.b", { method: "PUT", body: "x" })).status,
    ).toBe(404);
  });
});

describe.skipIf(!hasInfra)(
  "tarayıcı yüklemesini desteklemeyen depo (memory sürücüsü, geliştirme sunucusu)",
  () => {
    let env: TestEnv;
    let root: LoggedIn;
    beforeAll(async () => {
      env = await createTestEnv({ storage: new MemoryStorage({ browserUploads: false }) });
      root = await bootstrapSuperAdmin(env);
    });
    afterAll(() => env?.close());

    it("yükleme başlatılamaz: açıklayıcı 409, yarım kayıt oluşmaz, memory:// adresi dönmez", async () => {
      const region = await createRegion(root, "Fethiye");
      const v = await createVilla(root, "Bellek Villa", region);
      const res = await root.client.post(`/villas/${v.id}/images/uploads`, {
        contentType: "image/jpeg",
        byteSize: 100,
      });
      expect(res.status).toBe(409);
      const body = await res.text();
      expect(body).toContain("STORAGE_DRIVER=local");
      expect(body).not.toContain("memory://");
      expect(await json<unknown[]>(await root.client.get(`/villas/${v.id}/images`))).toEqual([]);
      const asset = await root.client.post("/assets/uploads", {
        purpose: "site_logo",
        contentType: "image/png",
        byteSize: 100,
      });
      expect(asset.status).toBe(409);
    });
  },
);
