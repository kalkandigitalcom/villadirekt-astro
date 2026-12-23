import { IMAGE_LIMITS } from "@villa/domain";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { AppError } from "../http/errors.ts";
import { InvalidUpload, type LocalStorage } from "./local.ts";

/**
 * Yerel depo uçları (yalnız `STORAGE_DRIVER=local`; diğer sürücülerde bağlanmaz):
 * - `PUT /local-storage/upload/:token` — imzalı yükleme (R2 imzalı PUT karşılığı). Oturum gerektirmez; yetki
 *   imzadır (API yükleme kaydını oluştururken `media.create` vb. izin denetlenir). Yalnız kapalı kovaya yazar.
 * - `GET /local-storage/public/*` — YALNIZ açık kova (işlenmiş WebP). Kapalı kovayı okuyan bir uç yoktur.
 */
export function localStorageRoutes(storage: LocalStorage) {
  const app = new Hono();

  app.put(
    "/upload/:token",
    bodyLimit({
      maxSize: IMAGE_LIMITS.maxBytes,
      onError: () => {
        throw new AppError("VALIDATION_FAILED", "Dosya izin verilen boyutu aşıyor.");
      },
    }),
    async (c) => {
      const body = Buffer.from(await c.req.arrayBuffer());
      try {
        await storage.acceptUpload(c.req.param("token"), c.req.header("content-type"), body);
      } catch (error) {
        if (error instanceof InvalidUpload) throw new AppError("FORBIDDEN", error.message);
        throw error;
      }
      return c.body(null, 200);
    },
  );

  app.get("/public/*", async (c) => {
    const raw = c.req.path.replace(/^.*?\/public\//, "");
    let key: string;
    try {
      key = decodeURIComponent(raw);
    } catch {
      throw new AppError("NOT_FOUND", "Bulunamadı.");
    }
    let object;
    try {
      object = await storage.readPublic(key, IMAGE_LIMITS.maxBytes);
    } catch (error) {
      if (error instanceof InvalidUpload) throw new AppError("NOT_FOUND", "Bulunamadı.");
      throw error;
    }
    if (!object) throw new AppError("NOT_FOUND", "Bulunamadı.");
    return c.body(new Uint8Array(object.body), 200, {
      "content-type": object.contentType,
      "cache-control": "public, max-age=3600",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'",
    });
  });

  return app;
}
