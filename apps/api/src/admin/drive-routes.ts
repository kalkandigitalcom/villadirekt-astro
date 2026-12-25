import { DriveImportSchema, DriveListSchema } from "@villa/contracts";
import type { AppEnv } from "../http/context.ts";
import { AppError } from "../http/errors.ts";
import { parseBody, uuidParam } from "../http/validate.ts";
import { consume, LIMITS } from "../auth/rate-limit.ts";
import { downloadDrivePhoto, listDrivePhotos, parseDriveUrl } from "../integrations/drive.ts";
import { createPendingImage, finishImage } from "./media-routes.ts";
import { assertPaidFeature } from "./paid-features.ts";
import { access, AdminRouter } from "./router.ts";
import { villaOr404 } from "./villas-routes.ts";

/**
 * DRIVE'DAN FOTOĞRAF AKTARMA (ücretli özellik). Panel önce klasörü listeler, sonra seçilenleri tek tek ister:
 * her istek bir fotoğrafı indirir ve elle yüklenenle aynı işlemden geçirir. Biri hata verirse diğerleri etkilenmez.
 */
const keyOf = (services: AppEnv["Variables"]["services"]) => {
  if (!services.integrations.driveKey)
    throw new AppError("CONFLICT", "Google Drive anahtarı henüz girilmemiş. Yazılımcınıza iletin.");
  return services.integrations.driveKey;
};

export function driveRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/villas");

  r.on("POST", "/:id/images/drive/list", access.permission("media.create"), async (c) => {
    const services = c.get("services");
    const auth = c.get("auth");
    await assertPaidFeature(services.db, auth.authz, "driveImport");
    const { url } = await parseBody(c, DriveListSchema);
    await villaOr404(services.db, uuidParam(c, "id"));
    const ref = parseDriveUrl(url);
    if (!ref)
      throw new AppError("VALIDATION_FAILED", "Bu bir Google Drive bağlantısı değil.", [
        { path: "url", message: "Drive klasörünün paylaşım bağlantısını yapıştırın" },
      ]);
    const key = keyOf(services);
    await consume(services.redis, LIMITS.driveList(auth.userId));
    return c.json(await listDrivePhotos(services.http, key, ref));
  });

  r.on("POST", "/:id/images/drive/import", access.permission("media.create"), async (c) => {
    const services = c.get("services");
    const auth = c.get("auth");
    await assertPaidFeature(services.db, auth.authz, "driveImport");
    const villaId = uuidParam(c, "id");
    const { fileId, resourceKey } = await parseBody(c, DriveImportSchema);
    await villaOr404(services.db, villaId);
    const key = keyOf(services);
    await consume(services.redis, LIMITS.driveImport(auth.userId));
    // Önce indirilir: indirilemeyen fotoğraf villada yarım kayıt bırakmaz.
    const file = await downloadDrivePhoto(services.http, key, { id: fileId, resourceKey });
    const image = await createPendingImage(c, villaId, {
      contentType: file.contentType,
      byteSize: file.body.length,
    });
    return c.json(await finishImage(c, villaId, image, file.body), 201);
  });

  return r;
}
