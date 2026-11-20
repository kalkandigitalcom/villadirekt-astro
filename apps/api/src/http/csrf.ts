import type { MiddlewareHandler } from "hono";
import { AppError } from "./errors.ts";
import type { AppEnv } from "./context.ts";

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF koruması (SameSite=Strict çereze ek katman): durum değiştiren her istekte `Origin`
 * başlığı admin origin'iyle birebir aynı olmalı. Başlık yoksa da reddedilir. Tarayıcı
 * `Sec-Fetch-Site` gönderiyorsa "same-origin" olmalı.
 */
export function csrfGuard(adminOrigin: string): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (!SAFE.has(c.req.method)) {
      const origin = c.req.header("origin");
      const site = c.req.header("sec-fetch-site");
      if (origin !== adminOrigin || (site !== undefined && site !== "same-origin"))
        throw new AppError("FORBIDDEN", "İstek kaynağı doğrulanamadı.");
    }
    await next();
  };
}
