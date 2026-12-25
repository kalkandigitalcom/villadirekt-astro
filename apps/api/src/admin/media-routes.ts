import { ImageOrderSchema, ImageUpdateSchema, ImageUploadRequestSchema } from "@villa/contracts";
import { IMAGE_LIMITS, imageFileBase, isAllowedImageType, storageKeys } from "@villa/domain";
import {
  mediaAssets,
  siteSettings,
  storageDeletions,
  villaImageTranslations,
  villaImages,
  villaTranslations,
  villas,
} from "@villa/db/schema";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import type { Context } from "hono";
import { audit } from "../http/audit.ts";
import { bumpCache } from "../http/cache.ts";
import type { AdminServices, AppEnv } from "../http/context.ts";
import { single, withActor } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { parseBody, uuidParam } from "../http/validate.ts";
import { ImageRejected, processImage, type Watermark } from "../media/process-image.ts";
import { ObjectTooLarge, type Bucket } from "../storage/storage.ts";
import { localeSettings } from "./content.ts";
import { access, AdminRouter } from "./router.ts";
import { villaOr404 } from "./villas-routes.ts";

/**
 * VİLLA GÖRSELLERİ (ADR 0012).
 *   1) POST …/images/uploads   → kayıt (pending) + özel depoya imzalı yükleme bağlantısı (10 dk, tip ve boyut imzalı)
 *   2) istemci dosyayı doğrudan R2'ye yükler (API'den geçmez)
 *   3) POST …/images/:id/complete → API dosyayı okur, doğrular, WebP üretir, herkese açık depoya yazar → ready
 * Silinen görselin dosyaları veritabanı trigger'ıyla silme kuyruğuna girer; kuyruk hemen ve
 * sonra zamanlanmış işle boşaltılır (depo geçici erişilemezse bile dosya kaybolmaz/yetim kalmaz).
 */
const UPLOAD_TTL_SECONDS = 600;

interface Variant {
  width: number;
  height: number;
  key: string;
  bytes: number;
}

export async function listImages(c: Context<AppEnv>, villaId: string) {
  const { db, storage, now } = c.get("services");
  // Yükleme bağlantısının süresi (+1 dk pay) geçmiş ve hâlâ tamamlanmamış kayıt: tarayıcı dosyayı depoya
  // gönderemedi veya sekme kapandı. Otomatik SİLİNMEZ; admin "yarım kalmış yükleme" olarak görür ve siler.
  const staleBefore = now().getTime() - (UPLOAD_TTL_SECONDS + 60) * 1000;
  const rows = await db
    .select({
      id: villaImages.id,
      status: villaImages.status,
      fileBase: villaImages.fileBase,
      variants: villaImages.variants,
      width: villaImages.width,
      height: villaImages.height,
      isCover: villaImages.isCover,
      sortOrder: villaImages.sortOrder,
      errorMessage: villaImages.errorMessage,
      createdAt: villaImages.createdAt,
      alts: sql<
        Record<string, string>
      >`coalesce((SELECT json_object_agg(t.locale, t.alt) FROM villa_image_translations t WHERE t.image_id = "villa_images"."id"), '{}'::json)`,
    })
    .from(villaImages)
    .where(eq(villaImages.villaId, villaId))
    .orderBy(asc(villaImages.sortOrder), asc(villaImages.createdAt));
  return rows.map(({ variants, ...row }) => ({
    ...row,
    uploadAbandoned: row.status === "pending" && row.createdAt.getTime() < staleBefore,
    variants: ((variants as Variant[] | null) ?? []).map((v) => ({
      width: v.width,
      height: v.height,
      bytes: v.bytes,
      url: storage.publicUrl(v.key),
    })),
  }));
}

/** Silme kuyruğundaki nesneleri silmeyi dener; başarısız olanlar kuyrukta kalır (temizlik işi tekrar dener). */
export async function flushStorageDeletions(services: AdminServices, limit = 200) {
  // Az denenmiş olanlar önce: sürekli başarısız birkaç kayıt diğerlerinin önünü kesmez.
  const queued = await services.db
    .select()
    .from(storageDeletions)
    .orderBy(asc(storageDeletions.attempts), asc(storageDeletions.createdAt))
    .limit(limit);
  for (const item of queued) {
    try {
      await services.storage.delete(item.bucket as Bucket, item.key);
      await services.db
        .delete(storageDeletions)
        .where(and(eq(storageDeletions.bucket, item.bucket), eq(storageDeletions.key, item.key)));
    } catch (error) {
      await services.db
        .update(storageDeletions)
        .set({ attempts: item.attempts + 1, lastError: (error as Error).message.slice(0, 500) })
        .where(and(eq(storageDeletions.bucket, item.bucket), eq(storageDeletions.key, item.key)));
    }
  }
}

export async function loadWatermark(services: AdminServices): Promise<Watermark | null> {
  const [s] = await services.db
    .select({
      enabled: siteSettings.watermarkEnabled,
      assetId: siteSettings.watermarkLogoAssetId,
      opacity: siteSettings.watermarkOpacity,
      position: siteSettings.watermarkPosition,
      size: siteSettings.watermarkSizePercent,
    })
    .from(siteSettings);
  if (!s?.enabled) return null;
  // Filigran logosu bir medya varlığıdır (ADR 0016): en büyük WebP boyutu (saydamlık korunur) kullanılır.
  const [asset] = s.assetId
    ? await services.db
        .select({ variants: mediaAssets.variants, status: mediaAssets.status })
        .from(mediaAssets)
        .where(eq(mediaAssets.id, s.assetId))
    : [];
  const key =
    asset?.status === "ready"
      ? ((asset.variants as Variant[] | null) ?? []).sort((a, b) => b.width - a.width)[0]?.key
      : undefined;
  const logo = key ? await services.storage.get("public", key, 5 * 1024 * 1024) : null;
  if (!logo)
    throw new AppError(
      "CONFLICT",
      "Filigran açık ama filigran görseli bulunamadı; ayarları kontrol edin.",
    );
  return {
    logo,
    position: s.position ?? "bottom-right",
    opacity: s.opacity === null ? 0.5 : Number(s.opacity),
    sizePercent: s.size ?? 15,
  };
}

async function imageOr404(c: Context<AppEnv>, villaId: string, imageId: string) {
  const [image] = await c
    .get("services")
    .db.select()
    .from(villaImages)
    .where(and(eq(villaImages.id, imageId), eq(villaImages.villaId, villaId)));
  if (!image) throw new AppError("NOT_FOUND", "Görsel bulunamadı.");
  return image;
}

/** Sıradaki görsel kaydı (pending). Villa satırı kilitlidir: sayı sınırı ve sıra aşılamaz. */
export async function createPendingImage(
  c: Context<AppEnv>,
  villaId: string,
  input: { contentType: string; byteSize: number },
) {
  const { db } = c.get("services");
  const auth = c.get("auth");
  const { defaultLocale } = await localeSettings(db);

  return withActor(db, auth.userId, async (tx) => {
    // Villa satırı kilitlenir: aynı anda başlatılan yüklemeler sınırı ve sıra numarasını aşamaz.
    await tx.select({ id: villas.id }).from(villas).where(eq(villas.id, villaId)).for("update");
    const [counts] = await tx
      .select({
        n: sql<number>`count(*) FILTER (WHERE ${villaImages.status} <> 'failed')::int`,
        maxSort: sql<number>`coalesce(max(${villaImages.sortOrder}), -1)::int`,
        seq: sql<number>`count(*)::int`,
      })
      .from(villaImages)
      .where(eq(villaImages.villaId, villaId));
    if ((counts?.n ?? 0) >= IMAGE_LIMITS.maxPerVilla)
      throw new AppError(
        "CONFLICT",
        `Bir villada en fazla ${IMAGE_LIMITS.maxPerVilla} görsel olabilir.`,
      );
    const [t] = await tx
      .select({ slug: villaTranslations.slug })
      .from(villaTranslations)
      .where(
        and(eq(villaTranslations.villaId, villaId), eq(villaTranslations.locale, defaultLocale)),
      );
    return single(
      await tx
        .insert(villaImages)
        .values({
          villaId,
          fileBase: imageFileBase(t?.slug ?? null, (counts?.seq ?? 0) + 1),
          contentType: input.contentType,
          byteSize: input.byteSize,
          sortOrder: (counts?.maxSort ?? -1) + 1,
          createdByUserId: auth.userId,
        })
        .returning({
          id: villaImages.id,
          fileBase: villaImages.fileBase,
          contentType: villaImages.contentType,
        }),
    );
  });
}

/** Dosyayı doğrular, boyutları üretir, depoya yazar ve kaydı `ready` yapar; uygun değilse `failed`. */
export async function finishImage(
  c: Context<AppEnv>,
  villaId: string,
  image: { id: string; fileBase: string; contentType: string | null },
  input: Buffer,
) {
  const services = c.get("services");
  const { db, storage, redis } = services;
  const auth = c.get("auth");
  const imageId = image.id;
  const fail = async (message: string) => {
    await withActor(db, auth.userId, async (tx) => {
      await tx
        .update(villaImages)
        .set({ status: "failed", errorMessage: message })
        .where(and(eq(villaImages.id, imageId), eq(villaImages.status, "pending")));
      await tx
        .insert(storageDeletions)
        .values({ bucket: "private", key: storageKeys.upload(imageId), reason: "image_rejected" })
        .onConflictDoNothing();
      await audit(tx, c, {
        action: "villa.image.rejected",
        actorId: auth.userId,
        entityType: "villas",
        entityId: villaId,
        after: { imageId, message },
      });
    });
    await flushStorageDeletions(services);
    return new AppError("VALIDATION_FAILED", message, [{ path: "file", message }]);
  };
  if (input.length === 0 || input.length > IMAGE_LIMITS.maxBytes)
    throw await fail("Dosya boyutu sınırı aşıyor.");

  let processed;
  try {
    processed = await processImage(input, await loadWatermark(services));
  } catch (error) {
    if (error instanceof ImageRejected) throw await fail(error.message);
    throw error;
  }

  // Anahtarlar belirleyicidir (görsel kimliği + sıra adı): tekrar denemede aynı dosyaların üzerine yazılır.
  const originalKey = storageKeys.original(villaId, imageId, image.fileBase);
  await storage.put("private", originalKey, input, image.contentType ?? "application/octet-stream");
  const variants: Variant[] = [];
  for (const v of processed.variants) {
    const key = storageKeys.variant(villaId, imageId, image.fileBase, v.width);
    await storage.put("public", key, v.body, "image/webp");
    variants.push({ width: v.width, height: v.height, key, bytes: v.body.length });
  }

  const stored = await withActor(db, auth.userId, async (tx) => {
    const updated = await tx
      .update(villaImages)
      .set({
        status: "ready",
        originalKey,
        variants,
        width: processed.width,
        height: processed.height,
        byteSize: input.length,
        processedAt: services.now(),
        errorMessage: null,
      })
      .where(and(eq(villaImages.id, imageId), eq(villaImages.status, "pending")))
      .returning({ id: villaImages.id });
    if (updated.length === 0) {
      // Görsel bu arada silindi: az önce yazılan dosyalar da silinmeli.
      const [still] = await tx
        .select({ id: villaImages.id })
        .from(villaImages)
        .where(eq(villaImages.id, imageId));
      if (!still)
        await tx
          .insert(storageDeletions)
          .values([
            { bucket: "private", key: originalKey, reason: "image_deleted_during_processing" },
            ...variants.map((v) => ({
              bucket: "public",
              key: v.key,
              reason: "image_deleted_during_processing",
            })),
          ])
          .onConflictDoNothing();
      return false;
    }
    // İlk hazır görsel otomatik kapak olur.
    const [cover] = await tx
      .select({ id: villaImages.id })
      .from(villaImages)
      .where(and(eq(villaImages.villaId, villaId), eq(villaImages.isCover, true)));
    if (!cover)
      await tx.update(villaImages).set({ isCover: true }).where(eq(villaImages.id, imageId));
    await tx
      .insert(storageDeletions)
      .values({ bucket: "private", key: storageKeys.upload(imageId), reason: "upload_processed" })
      .onConflictDoNothing();
    await audit(tx, c, {
      action: "villa.image.added",
      actorId: auth.userId,
      entityType: "villas",
      entityId: villaId,
      after: {
        imageId,
        width: processed.width,
        height: processed.height,
        variants: variants.length,
      },
    });
    return true;
  });
  await flushStorageDeletions(services);
  if (!stored) throw new AppError("NOT_FOUND", "Görsel bulunamadı.");
  await bumpCache(redis, `villa:${villaId}`);
  return (await listImages(c, villaId)).find((i) => i.id === imageId);
}

export function mediaRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/villas");

  r.on("GET", "/:id/images", access.permission("villas.view"), async (c) => {
    const id = uuidParam(c, "id");
    await villaOr404(c.get("services").db, id);
    return c.json(await listImages(c, id));
  });

  r.on("POST", "/:id/images/uploads", access.permission("media.create"), async (c) => {
    const services = c.get("services");
    const { db, storage } = services;
    const villaId = uuidParam(c, "id");
    const input = await parseBody(c, ImageUploadRequestSchema);
    if (!isAllowedImageType(input.contentType))
      throw new AppError("VALIDATION_FAILED", "Desteklenmeyen dosya türü.", [
        { path: "contentType", message: "JPEG, PNG, WebP veya AVIF yükleyin" },
      ]);
    if (input.byteSize > IMAGE_LIMITS.maxBytes)
      throw new AppError("VALIDATION_FAILED", "Dosya çok büyük.", [
        { path: "byteSize", message: `En fazla ${IMAGE_LIMITS.maxBytes / 1024 / 1024} MB` },
      ]);
    if (storage.browserUploads === false)
      throw new AppError(
        "CONFLICT",
        "Görsel deposu tarayıcıdan yüklemeyi desteklemiyor (STORAGE_DRIVER=memory yalnız otomatik testler içindir). Yerel geliştirmede .env dosyasında STORAGE_DRIVER=local kullanın.",
      );
    await villaOr404(db, villaId);
    const image = await createPendingImage(c, villaId, input);
    const upload = await storage.presignPut("private", storageKeys.upload(image.id), {
      contentType: input.contentType,
      contentLength: input.byteSize,
      expiresInSeconds: UPLOAD_TTL_SECONDS,
    });
    return c.json({ imageId: image.id, upload }, 201);
  });

  r.on("POST", "/:id/images/:imageId/complete", access.permission("media.create"), async (c) => {
    const { db, storage } = c.get("services");
    const villaId = uuidParam(c, "id");
    const imageId = uuidParam(c, "imageId");
    await villaOr404(db, villaId);
    const image = await imageOr404(c, villaId, imageId);
    if (image.status === "ready")
      return c.json((await listImages(c, villaId)).find((i) => i.id === imageId));
    if (image.status === "failed")
      throw new AppError("CONFLICT", image.errorMessage ?? "Görsel işlenemedi.");

    let input: Buffer | null;
    try {
      input = await storage.get("private", storageKeys.upload(imageId), IMAGE_LIMITS.maxBytes);
    } catch (error) {
      if (error instanceof ObjectTooLarge) input = Buffer.alloc(0);
      else throw error;
    }
    if (input === null)
      throw new AppError(
        "CONFLICT",
        "Dosya henüz yüklenmemiş; yüklemeyi tamamlayıp tekrar deneyin.",
      );

    return c.json(await finishImage(c, villaId, image, input));
  });

  /** Alt metinler (dil bazında). Boş metin o dilin alt metnini kaldırır. */
  r.on("PATCH", "/:id/images/:imageId", access.permission("media.update"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const villaId = uuidParam(c, "id");
    const imageId = uuidParam(c, "imageId");
    await villaOr404(db, villaId);
    await imageOr404(c, villaId, imageId);
    const { alts } = await parseBody(c, ImageUpdateSchema);
    const { enabled } = await localeSettings(db);
    const bad = Object.keys(alts).filter((l) => !enabled.includes(l));
    if (bad.length > 0)
      throw new AppError(
        "VALIDATION_FAILED",
        "Dil kapalı veya tanımsız.",
        bad.map((l) => ({ path: `alts.${l}`, message: "Tanımsız dil" })),
      );
    await withActor(db, auth.userId, async (tx) => {
      for (const [locale, alt] of Object.entries(alts)) {
        if (alt === "")
          await tx
            .delete(villaImageTranslations)
            .where(
              and(
                eq(villaImageTranslations.imageId, imageId),
                eq(villaImageTranslations.locale, locale),
              ),
            );
        else
          await tx
            .insert(villaImageTranslations)
            .values({ imageId, locale, alt })
            .onConflictDoUpdate({
              target: [villaImageTranslations.imageId, villaImageTranslations.locale],
              set: { alt },
            });
      }
    });
    await bumpCache(redis, `villa:${villaId}`);
    return c.json((await listImages(c, villaId)).find((i) => i.id === imageId));
  });

  /** Sıralama: liste villanın (başarısız olmayan) görsellerinin TAMAMI olmalı. */
  r.on("PUT", "/:id/images/order", access.permission("media.update"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const villaId = uuidParam(c, "id");
    await villaOr404(db, villaId);
    const { imageIds } = await parseBody(c, ImageOrderSchema);
    await withActor(db, auth.userId, async (tx) => {
      await tx.select({ id: villas.id }).from(villas).where(eq(villas.id, villaId)).for("update");
      const current = new Set(
        (
          await tx
            .select({ id: villaImages.id })
            .from(villaImages)
            .where(and(eq(villaImages.villaId, villaId), ne(villaImages.status, "failed")))
        ).map((x) => x.id),
      );
      if (
        imageIds.length !== current.size ||
        new Set(imageIds).size !== imageIds.length ||
        !imageIds.every((x) => current.has(x))
      )
        throw new AppError(
          "CONFLICT",
          "Sıralama listesi güncel görsellerle eşleşmiyor; sayfayı yenileyin.",
        );
      for (const [index, imageId] of imageIds.entries())
        await tx.update(villaImages).set({ sortOrder: index }).where(eq(villaImages.id, imageId));
      await audit(tx, c, {
        action: "villa.image.reordered",
        actorId: auth.userId,
        entityType: "villas",
        entityId: villaId,
        after: { imageIds },
      });
    });
    await bumpCache(redis, `villa:${villaId}`);
    return c.json(await listImages(c, villaId));
  });

  r.on("POST", "/:id/images/:imageId/cover", access.permission("media.update"), async (c) => {
    const { db, redis } = c.get("services");
    const auth = c.get("auth");
    const villaId = uuidParam(c, "id");
    const imageId = uuidParam(c, "imageId");
    await villaOr404(db, villaId);
    const image = await imageOr404(c, villaId, imageId);
    if (image.status !== "ready")
      throw new AppError("CONFLICT", "Yalnız işlenmiş görsel kapak yapılabilir.");
    await withActor(db, auth.userId, async (tx) => {
      await tx
        .update(villaImages)
        .set({ isCover: false })
        .where(and(eq(villaImages.villaId, villaId), eq(villaImages.isCover, true)));
      await tx.update(villaImages).set({ isCover: true }).where(eq(villaImages.id, imageId));
      await audit(tx, c, {
        action: "villa.image.cover",
        actorId: auth.userId,
        entityType: "villas",
        entityId: villaId,
        after: { imageId },
      });
    });
    await bumpCache(redis, `villa:${villaId}`, "villas");
    return c.json(await listImages(c, villaId));
  });

  /**
   * Silme: dosyalar silme kuyruğuna girer. Kapak silinirse sıradaki hazır görsel kapak olur.
   * Yayındaki villanın son hazır görseli silinemez (önce yayından kaldırılmalı).
   */
  r.on("DELETE", "/:id/images/:imageId", access.permission("media.delete"), async (c) => {
    const services = c.get("services");
    const { db, redis } = services;
    const auth = c.get("auth");
    const villaId = uuidParam(c, "id");
    const imageId = uuidParam(c, "imageId");
    const villa = await villaOr404(db, villaId);
    const image = await imageOr404(c, villaId, imageId);
    await withActor(db, auth.userId, async (tx) => {
      await tx.select({ id: villas.id }).from(villas).where(eq(villas.id, villaId)).for("update");
      if (villa.isActive && image.status === "ready") {
        const [others] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(villaImages)
          .where(
            and(
              eq(villaImages.villaId, villaId),
              eq(villaImages.status, "ready"),
              ne(villaImages.id, imageId),
            ),
          );
        if ((others?.n ?? 0) === 0)
          throw new AppError(
            "CONFLICT",
            "Yayındaki villanın son görseli silinemez; önce yayından kaldırın.",
          );
      }
      await tx.delete(villaImages).where(eq(villaImages.id, imageId));
      if (image.isCover) {
        const [next] = await tx
          .select({ id: villaImages.id })
          .from(villaImages)
          .where(and(eq(villaImages.villaId, villaId), eq(villaImages.status, "ready")))
          .orderBy(asc(villaImages.sortOrder))
          .limit(1);
        if (next)
          await tx.update(villaImages).set({ isCover: true }).where(eq(villaImages.id, next.id));
      }
      await audit(tx, c, {
        action: "villa.image.deleted",
        actorId: auth.userId,
        entityType: "villas",
        entityId: villaId,
        before: { imageId, isCover: image.isCover, fileBase: image.fileBase },
      });
    });
    await flushStorageDeletions(services);
    await bumpCache(redis, `villa:${villaId}`, "villas");
    return c.body(null, 204);
  });

  return r;
}
