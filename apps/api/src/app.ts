import { Hono } from "hono";
import { requestId } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import { createAdminApi } from "./admin/index.ts";
import type { RouteSpec } from "./admin/router.ts";
import type { AdminServices } from "./http/context.ts";
import { handleError, handleNotFound } from "./http/errors.ts";
import { createPublicApi } from "./public/index.ts";
import { LocalStorage } from "./storage/local.ts";
import { localStorageRoutes } from "./storage/local-routes.ts";
import { healthRoutes, type HealthCheck } from "./routes/health.ts";

export interface AppDependencies {
  version: string;
  healthChecks: Record<string, HealthCheck>;
  /** Verilmezse /admin/v1 bağlanmaz (yalnız sağlık uçlarını deneyen testler için). */
  admin?: AdminServices;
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
  const app = new Hono()
    .use(requestId())
    .use(secureHeaders())
    .route("/health", healthRoutes(deps.version, deps.healthChecks));
  let adminRoutes: RouteSpec[] = [];
  if (deps.admin) {
    const admin = createAdminApi(deps.admin);
    app.route("/admin/v1", admin.app);
    adminRoutes = admin.routes;
    app.route("/public/v1", createPublicApi(deps.admin).app);
    // Yalnız yerel dosya deposunda (geliştirme): imzalı yükleme + açık kova sunumu.
    if (deps.admin.storage instanceof LocalStorage)
      app.route("/local-storage", localStorageRoutes(deps.admin.storage));
  }
  app.notFound(handleNotFound).onError(handleError);
  return Object.assign(app, { adminRoutes });
}

export type App = ReturnType<typeof createApp>;
