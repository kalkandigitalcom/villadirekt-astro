import { Hono } from "hono";
import { requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import { handleError, handleNotFound } from "./http/errors.ts";
import { healthRoutes, type HealthCheck } from "./routes/health.ts";

export interface AppDependencies {
  version: string;
  healthChecks: Record<string, HealthCheck>;
}

/**
 * HTTP uygulamasını kurar. Bağımlılıklar (veritabanı, saat, ayarlar) dışarıdan
 * verilir; bu fonksiyon hiçbir global duruma dokunmaz. Testler sahte
 * bağımlılıklarla gerçek HTTP isteklerini `app.request()` üzerinden dener.
 *
 * Rota grupları (sonraki fazlar):
 *   /public/v1/*  → public web (anonim, önbelleklenebilir, rate-limit'li)
 *   /admin/v1/*   → admin paneli (oturum + izin zorunlu)
 */
export function createApp(deps: AppDependencies) {
  return new Hono()
    .use(requestId())
    .use(secureHeaders())
    .route("/health", healthRoutes(deps.version, deps.healthChecks))
    .notFound(handleNotFound)
    .onError(handleError);
}

export type App = ReturnType<typeof createApp>;
