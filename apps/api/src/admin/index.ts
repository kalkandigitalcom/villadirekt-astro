import { assetsRoutes, coverRoutes } from "./assets.ts";
import { blogCategoriesRoutes, blogPostsRoutes, pagesRoutes } from "./content-routes.ts";
import { faqRoutes } from "./faq-routes.ts";
import { reviewsRoutes } from "./reviews-routes.ts";
import { menuRoutes } from "./menu-routes.ts";
import { sharedListsRoutes } from "./shared-lists-routes.ts";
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
import { catalogRoutes, ownersRoutes } from "./catalog-routes.ts";
import { whatsappRoutes } from "./whatsapp-routes.ts";
import { driveRoutes } from "./drive-routes.ts";
import { homepageVillaRoutes } from "./homepage-villas-routes.ts";
import { distanceRoutes } from "./distance-routes.ts";
import { villaTextRoutes } from "./villa-text-routes.ts";
import { mediaRoutes } from "./media-routes.ts";
import { pricesRoutes } from "./prices-routes.ts";
import { regionsRoutes } from "./regions-routes.ts";
import { villasRoutes } from "./villas-routes.ts";
import { calendarRoutes, exchangeRateRoutes, villaCalendarRoutes } from "./calendar-routes.ts";
import { reservationsRoutes } from "./reservations-routes.ts";
import { inquiriesRoutes } from "./inquiries-routes.ts";
import { reportsRoutes } from "./reports-routes.ts";
import { notificationsRoutes } from "./notifications-routes.ts";
import { paymentRoutes, settingsRoutes } from "./settings-routes.ts";
import { calendarSyncRoutes, integrationRoutes, systemRoutes } from "./system-routes.ts";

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
    regionsRoutes(),
    ...catalogRoutes(),
    ownersRoutes(),
    villasRoutes(),
    mediaRoutes(),
    driveRoutes(),
    villaTextRoutes(),
    distanceRoutes(),
    homepageVillaRoutes(),
    pricesRoutes(),
    villaCalendarRoutes(),
    calendarRoutes(),
    exchangeRateRoutes(),
    whatsappRoutes(),
    reservationsRoutes(),
    calendarSyncRoutes(),
    inquiriesRoutes(),
    systemRoutes(),
    integrationRoutes(),
    settingsRoutes(),
    paymentRoutes(),
    reportsRoutes(),
    notificationsRoutes(),
    assetsRoutes(),
    ...coverRoutes(),
    pagesRoutes(),
    blogCategoriesRoutes(),
    faqRoutes(),
    reviewsRoutes(),
    blogPostsRoutes(),
    menuRoutes(),
    sharedListsRoutes(),
  ];
  const limit = (maxSize: number) =>
    bodyLimit({
      maxSize,
      onError: () => {
        throw new AppError("VALIDATION_FAILED", "İstek gövdesi çok büyük.");
      },
    });
  const jsonLimit = limit(64 * 1024);
  const photoLimit = limit(2 * 1024 * 1024);
  const app = new Hono<AppEnv>()
    .use(attachServices(services))
    .use((c, next) => (c.req.path.endsWith("/prices/read-photo") ? photoLimit : jsonLimit)(c, next))
    .use(csrfGuard(services.adminOrigin));
  for (const router of routers) app.route(router.prefix.replace(/^\/admin\/v1/, ""), router.app);
  const routes: RouteSpec[] = routers.flatMap((r) => r.specs);
  return { app, routes };
}
