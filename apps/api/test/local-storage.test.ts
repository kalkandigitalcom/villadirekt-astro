import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { InvalidUpload, LocalStorage } from "../src/storage/local.ts";
import { localStorageRoutes } from "../src/storage/local-routes.ts";
import { handleError, handleNotFound } from "../src/http/errors.ts";
import { Hono } from "hono";

const SECRET = Buffer.alloc(32, 5);

describe("yerel dosya deposu (STORAGE_DRIVER=local)", () => {
  let root: string;
  let storage: LocalStorage;
  const make = (secret = SECRET) =>
    new LocalStorage({
      root,
      uploadBaseUrl: "http://admin.local/api/local-storage/upload",
      publicBaseUrl: "http://site.local/media",
      secret,
    });
  const app = () =>
    new Hono()
      .route("/local-storage", localStorageRoutes(storage))
      .notFound(handleNotFound)
      .onError(handleError);
  const tokenOf = (url: string) => url.split("/").pop()!;
  const presign = (key = "uploads/abc", n = 5, ttl = 600) =>
    storage.presignPut("private", key, {
      contentType: "image/jpeg",
      contentLength: n,
      expiresInSeconds: ttl,
    });

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "villa-local-storage-"));
    storage = make();
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it("imzalı yükleme kapalı kovaya yazar; dosya diskte kalıcıdır (yeni örnek de okur)", async () => {
    const up = await presign();
    expect(up.url).toMatch(/^http:\/\/admin\.local\/api\/local-storage\/upload\/[\w-]+\.[\w-]+$/);
    const res = await app().request(`/local-storage/upload/${tokenOf(up.url)}`, {
      method: "PUT",
      headers: { "content-type": "image/jpeg" },
      body: Buffer.from("hello"),
    });
    expect(res.status).toBe(200);
    expect((await make().get("private", "uploads/abc", 100))?.toString()).toBe("hello");
    expect(await readdir(join(root, "private", "uploads"))).toEqual(
      expect.arrayContaining(["abc", "abc.meta.json"]),
    );
  });

  it("imza bozulursa, süre dolarsa, tip ya da boyut farklıysa yükleme reddedilir (403); dosya oluşmaz", async () => {
    const up = await presign();
    const token = tokenOf(up.url);
    const put = (t: string, type = "image/jpeg", body = "hello") =>
      app().request(`/local-storage/upload/${t}`, {
        method: "PUT",
        headers: { "content-type": type },
        body: Buffer.from(body),
      });
    const [payload, sig] = token.split(".");
    expect((await put(`${payload}.${sig!.slice(0, -2)}AA`)).status).toBe(403);
    expect((await put(`${payload}x.${sig}`)).status).toBe(403);
    expect((await put(token, "image/png")).status).toBe(403);
    expect((await put(token, "image/jpeg", "hello!")).status).toBe(403);
    // başka anahtarla (başka sunucu sırrı) imzalanmış belirteç geçmez
    const other = make(Buffer.alloc(32, 6));
    const foreign = await other.presignPut("private", "uploads/abc", {
      contentType: "image/jpeg",
      contentLength: 5,
      expiresInSeconds: 600,
    });
    expect((await put(tokenOf(foreign.url))).status).toBe(403);
    // süresi dolmuş
    expect(() => storage.verifyUpload(token, new Date(Date.now() + 601_000))).toThrow(
      InvalidUpload,
    );
    expect(await storage.get("private", "uploads/abc", 100)).toBeNull();
  });

  it("tarayıcı yüklemesi açık kovaya yazamaz", async () => {
    const up = await storage.presignPut("public", "villas/x/y.webp", {
      contentType: "image/webp",
      contentLength: 5,
      expiresInSeconds: 600,
    });
    expect(() => storage.verifyUpload(tokenOf(up.url))).toThrow(InvalidUpload);
  });

  it("klasör dışına çıkan veya biçimsiz anahtarlar reddedilir", async () => {
    for (const key of ["../x", "a/../../x", "/etc/passwd", "a//b", ".hidden", "a/./b", "a\\b"])
      await expect(storage.put("public", key, Buffer.from("x"), "text/plain")).rejects.toThrow(
        InvalidUpload,
      );
  });

  it("açık kova içerik tipiyle sunulur; kapalı kova, yardımcı dosyalar ve yol oyunları sunulmaz", async () => {
    await storage.put("public", "villas/v/i/a-400.webp", Buffer.from("WEBP"), "image/webp");
    await storage.put("private", "originals/villas/v/i", Buffer.from("SECRET"), "image/jpeg");
    await writeFile(join(root, "public", "villas", "v", "i", "a-400.webp.123.tmp"), "half");
    const res = await app().request("/local-storage/public/villas/v/i/a-400.webp");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await res.text()).toBe("WEBP");
    for (const path of [
      "villas/v/i/a-400.webp.meta.json",
      "villas/v/i/a-400.webp.123.tmp",
      "../private/originals/villas/v/i",
      "..%2Fprivate%2Foriginals%2Fvillas%2Fv%2Fi",
      "%2e%2e/private/originals/villas/v/i",
      "yok.webp",
    ]) {
      const r = await app().request(`/local-storage/public/${path}`);
      expect(r.status, path).toBe(404);
      expect(await r.text()).not.toContain("SECRET");
    }
    // kapalı kovayı okuyan bir uç yok
    expect((await app().request("/local-storage/private/originals/villas/v/i")).status).toBe(404);
  });

  it("silme dosyayı ve yan dosyayı kaldırır; açık adres tabanı yapılandırmadan gelir", async () => {
    await storage.put("public", "site/a/logo-400.webp", Buffer.from("x"), "image/webp");
    await storage.delete("public", "site/a/logo-400.webp");
    expect(await readdir(join(root, "public", "site", "a"))).toEqual([]);
    expect(storage.publicUrl("villas/a b/c.webp")).toBe(
      "http://site.local/media/villas/a%20b/c.webp",
    );
  });
});
