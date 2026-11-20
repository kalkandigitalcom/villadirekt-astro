import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { attachServices } from "../http/client.ts";
import type { AdminServices, AppEnv } from "../http/context.ts";
import { csrfGuard } from "../http/csrf.ts";
import { AppError } from "../http/errors.ts";
import { authRoutes, meRoutes } from "./auth-routes.ts";
import { auditRoutes, permissionsRoutes, rolesRoutes } from "./roles-routes.ts";
import type { RouteSpec } from "./router.ts";
import { usersRoutes } from "./users-routes.ts";

/**
 * /admin/v1 — admin paneli API'si. Tüm istekler: servisler + istemci IP'si, `no-store`,
 * 64 KB gövde sınırı, CSRF (Origin) kontrolü; her rota kendi erişim kuralını bildirir.
 */
export function createAdminApi(services: AdminServices) {
  const routers = [
    authRoutes(),
    meRoutes(),
    usersRoutes(),
    rolesRoutes(),
    permissionsRoutes(),
    auditRoutes(),
  ];
  const app = new Hono<AppEnv>()
    .use(attachServices(services))
    .use(
      bodyLimit({
        maxSize: 64 * 1024,
        onError: () => {
          throw new AppError("VALIDATION_FAILED", "İstek gövdesi çok büyük.");
        },
      }),
    )
    .use(csrfGuard(services.adminOrigin));
  for (const router of routers) app.route(router.prefix.replace(/^\/admin\/v1/, ""), router.app);
  const routes: RouteSpec[] = routers.flatMap((r) => r.specs);
  return { app, routes };
}
