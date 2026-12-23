import { AssetUpdateSchema, AssetUploadRequestSchema, type AssetPurpose } from "@villa/contracts";
import { z } from "zod";
import { bumpCache } from "../http/cache.ts";
import {
  ASSET_RULES,
  IMAGE_LIMITS,
  isAllowedImageType,
  slugify,
  storageKeys,
  type PermissionKey,
} from "@villa/domain";
import { mediaAssets, regions, storageDeletions, villaTypes } from "@villa/db/schema";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Context } from "hono";
import { audit } from "../http/audit.ts";
import type { AdminServices, AppEnv } from "../http/context.ts";
import { single, withActor, type Tx } from "../http/db.ts";
import { AppError } from "../http/errors.ts";
import { parseBody, uuidParam } from "../http/validate.ts";
import { ImageRejected, processImage } from "../media/process-image.ts";
import { ObjectTooLarge } from "../storage/storage.ts";
import { flushStorageDeletions } from "./media-routes.ts";
import { access, AdminRouter } from "./router.ts";

/**
 * SİTE VE İÇERİK GÖRSELLERİ — medya varlıkları (ADR 0016). Villa görselleriyle aynı güvenli hat (ADR 0012):
 *   1) POST /assets/uploads      → kayıt (pending) + özel depoya imzalı, tip/boyut kilitli yükleme bağlantısı
 *   2) istemci dosyayı doğrudan depoya yükler
 *   3) POST /assets/:id/complete → sunucu doğrular, EXIF temizler, WebP üretir → ready
 * Varlık bir kayda (site ayarı, sayfa, yazı…) bağlanınca kullanılır; bağı kopan varlık silinir, dosyaları
 * trigger ile silme kuyruğuna girer. Hiç bağlanmayan varlıklar temizlik işiyle kalkar.
 *
 * Yetki: yükleme `media.create` + amacın modül izni (logo → settings.update, sayfa kapağı → content.*,
 * bölge kapağı → regions.update…). Kontrol her uçta API'dedir.
 */
const UPLOAD_TTL_SECONDS = 600;
const CoverSchema = z.object({ assetId: z.uuid().nullable() });

export const PURPOSE_PERMISSIONS: Record<AssetPurpose, PermissionKey[]> = {
  site_logo: ["settings.update"],
  footer_logo: ["settings.update"],
  hero_background: ["settings.update"],
  page_hero_background: ["settings.update"],
  watermark_logo: ["settings.update"],
  og_image: ["settings.update", "content.create", "content.update"],
  page_cover: ["content.create", "content.update"],
  blog_cover: ["content.create", "content.update"],
  region_cover: ["regions.create", "regions.update"],
  villa_type_cover: ["catalog.create", "catalog.update"],
  favicon: ["settings.update"],
  admin_logo: ["settings.update"],
  admin_icon: ["settings.update"],
};

interface Variant {
  width: number;
  height: number;
  key: string;
  bytes: number;
}

export interface AssetView {
  id: string;
  purpose: AssetPurpose;
  status: "pending" | "ready" | "failed";
  width: number | null;
  height: number | null;
  alt: string | null;
  /** En büyük boyutun adresi (logo, OG); srcset için `variants`. */
  url: string | null;
  variants: { width: number; height: number; url: string }[];
  errorMessage: string | null;
}

type AssetRow = typeof mediaAssets.$inferSelect;

export function assetView(storage: AdminServices["storage"], row: AssetRow): AssetView {
  const variants = ((row.variants as Variant[] | null) ?? [])
    .map((v) => ({ width: v.width, height: v.height, url: storage.publicUrl(v.key) }))
    .sort((a, b) => b.width - a.width);
  return {
    id: row.id,
    purpose: row.purpose,
    status: row.status,
    width: row.width,
    height: row.height,
    alt: row.alt,
    url: variants[0]?.url ?? null,
    variants,
    errorMessage: row.errorMessage,
  };
}

/** Kimliklerden görünümler (bulunmayanlar atlanır). */
export async function assetViews(
  services: Pick<AdminServices, "db" | "storage">,
  ids: (string | null | undefined)[],
): Promise<Map<string, AssetView>> {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  if (wanted.length === 0) return new Map();
  const rows = await services.db.select().from(mediaAssets).where(inArray(mediaAssets.id, wanted));
  return new Map(rows.map((r) => [r.id, assetView(services.storage, r)]));
}

function hasAny(c: Context<AppEnv>, perms: PermissionKey[]) {
  const { authz } = c.get("auth");
  return perms.some((p) => authz.permissions.has(p));
}

function assertPurposeAllowed(c: Context<AppEnv>, purpose: AssetPurpose) {
  if (!hasAny(c, PURPOSE_PERMISSIONS[purpose]))
    throw new AppError("FORBIDDEN", "Bu görsel türünü yükleme yetkiniz yok.");
}

/**
 * Bir kayda bağlanacak varlığı doğrular: var, hazır ve amacı izinli. Aynı transaction'da satır kilitlenir
 * (eşzamanlı silmeyle yarışmaz).
 */
export async function assertAttachable(
  tx: Tx,
  assetId: string | null | undefined,
  allowed: readonly AssetPurpose[],
  path: string,
): Promise<void> {
  if (!assetId) return;
  const [row] = await tx
    .select({ status: mediaAssets.status, purpose: mediaAssets.purpose })
    .from(mediaAssets)
    .where(eq(mediaAssets.id, assetId))
    .for("update");
  if (!row || row.status !== "ready" || !allowed.includes(row.purpose))
    throw new AppError("VALIDATION_FAILED", "Görsel bulunamadı veya bu alana uygun değil.", [
      { path, message: "Geçersiz görsel" },
    ]);
}

/**
 * Kayıttaki görsel değiştiyse eskisini siler (dosyaları trigger ile kuyruğa girer). Başka bir kayıt aynı
 * varlığı kullanıyorsa (normalde olmaz) FK `set null` ile bağ kopar; bu yüzden yalnız gerçekten
 * bırakılan varlıkları çağırın.
 */
export async function releaseAssets(tx: Tx, ids: (string | null | undefined)[]) {
  const list = ids.filter((x): x is string => !!x);
  if (list.length > 0) await tx.delete(mediaAssets).where(inArray(mediaAssets.id, list));
}

/** Değişen görsel alanları: eski değer bırakılır. */
export function replacedAssets<T extends Record<string, unknown>>(
  before: T,
  after: Partial<T>,
  keys: (keyof T)[],
): string[] {
  return keys
    .filter(
      (k) => after[k] !== undefined && after[k] !== before[k] && typeof before[k] === "string",
    )
    .map((k) => before[k] as string);
}

async function assetOr404(db: AdminServices["db"], id: string): Promise<AssetRow> {
  const [row] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, id));
  if (!row) throw new AppError("NOT_FOUND", "Görsel bulunamadı.");
  return row;
}

/** Hiçbir kayda bağlı olmayan varlık (yeni yüklenmiş ya da bırakılmış). */
export const UNREFERENCED_ASSET_SQL = sql`
  NOT EXISTS (SELECT 1 FROM site_settings s WHERE ${mediaAssets.id} IN (s.site_logo_asset_id, s.footer_logo_asset_id,
      s.default_og_image_asset_id, s.hero_background_asset_id, s.page_hero_background_asset_id, s.watermark_logo_asset_id,
      s.favicon_asset_id, s.admin_logo_asset_id, s.admin_logo_light_asset_id, s.admin_icon_asset_id))
  AND NOT EXISTS (SELECT 1 FROM pages p WHERE p.cover_asset_id = ${mediaAssets.id})
  AND NOT EXISTS (SELECT 1 FROM blog_posts b WHERE ${mediaAssets.id} IN (b.cover_asset_id, b.og_image_asset_id))
  AND NOT EXISTS (SELECT 1 FROM regions r WHERE r.cover_asset_id = ${mediaAssets.id})
  AND NOT EXISTS (SELECT 1 FROM villa_types t WHERE t.cover_asset_id = ${mediaAssets.id})`;

export function assetsRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/assets");

  r.on("POST", "/uploads", access.permission("media.create"), async (c) => {
    const { db, storage } = c.get("services");
    const auth = c.get("auth");
    const input = await parseBody(c, AssetUploadRequestSchema);
    assertPurposeAllowed(c, input.purpose);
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
    const fileBase = (slugify(input.name ?? "") || input.purpose.replace(/_/g, "-")).slice(0, 80);
    const asset = await withActor(db, auth.userId, async (tx) =>
      single(
        await tx
          .insert(mediaAssets)
          .values({
            purpose: input.purpose,
            fileBase,
            contentType: input.contentType,
            byteSize: input.byteSize,
            createdByUserId: auth.userId,
          })
          .returning({ id: mediaAssets.id }),
      ),
    );
    const upload = await storage.presignPut("private", storageKeys.upload(asset.id), {
      contentType: input.contentType,
      contentLength: input.byteSize,
      expiresInSeconds: UPLOAD_TTL_SECONDS,
    });
    return c.json({ assetId: asset.id, upload }, 201);
  });

  r.on("POST", "/:id/complete", access.permission("media.create"), async (c) => {
    const services = c.get("services");
    const { db, storage } = services;
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const asset = await assetOr404(db, id);
    assertPurposeAllowed(c, asset.purpose);
    if (asset.status === "ready") return c.json(assetView(storage, asset));
    if (asset.status === "failed")
      throw new AppError("CONFLICT", asset.errorMessage ?? "Görsel işlenemedi.");

    let input: Buffer | null;
    try {
      input = await storage.get("private", storageKeys.upload(id), IMAGE_LIMITS.maxBytes);
    } catch (error) {
      if (error instanceof ObjectTooLarge) input = Buffer.alloc(0);
      else throw error;
    }
    if (input === null)
      throw new AppError(
        "CONFLICT",
        "Dosya henüz yüklenmemiş; yüklemeyi tamamlayıp tekrar deneyin.",
      );

    const fail = async (message: string) => {
      await withActor(db, auth.userId, async (tx) => {
        await tx
          .update(mediaAssets)
          .set({ status: "failed", errorMessage: message })
          .where(and(eq(mediaAssets.id, id), eq(mediaAssets.status, "pending")));
        await tx
          .insert(storageDeletions)
          .values({ bucket: "private", key: storageKeys.upload(id), reason: "asset_rejected" })
          .onConflictDoNothing();
      });
      await flushStorageDeletions(services);
      return new AppError("VALIDATION_FAILED", message, [{ path: "file", message }]);
    };
    if (input.length === 0 || input.length > IMAGE_LIMITS.maxBytes)
      throw await fail("Dosya boyutu sınırı aşıyor.");

    let processed;
    try {
      processed = await processImage(input, null, ASSET_RULES[asset.purpose]);
    } catch (error) {
      if (error instanceof ImageRejected) throw await fail(error.message);
      throw error;
    }
    const originalKey = storageKeys.assetOriginal(id, asset.fileBase);
    await storage.put(
      "private",
      originalKey,
      input,
      asset.contentType ?? "application/octet-stream",
    );
    const variants: Variant[] = [];
    for (const v of processed.variants) {
      const key = storageKeys.assetVariant(id, asset.fileBase, v.width);
      await storage.put("public", key, v.body, "image/webp");
      variants.push({ width: v.width, height: v.height, key, bytes: v.body.length });
    }
    const stored = await withActor(db, auth.userId, async (tx) => {
      const updated = await tx
        .update(mediaAssets)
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
        .where(and(eq(mediaAssets.id, id), eq(mediaAssets.status, "pending")))
        .returning();
      if (updated.length === 0) {
        // Bu arada silindi: az önce yazılan dosyalar da kuyruğa.
        await tx
          .insert(storageDeletions)
          .values([
            { bucket: "private", key: originalKey, reason: "asset_deleted_during_processing" },
            ...variants.map((v) => ({
              bucket: "public",
              key: v.key,
              reason: "asset_deleted_during_processing",
            })),
          ])
          .onConflictDoNothing();
        return null;
      }
      await tx
        .insert(storageDeletions)
        .values({ bucket: "private", key: storageKeys.upload(id), reason: "upload_processed" })
        .onConflictDoNothing();
      await audit(tx, c, {
        action: "asset.upload",
        actorId: auth.userId,
        entityType: "media_assets",
        entityId: id,
        after: { purpose: asset.purpose, width: processed.width, height: processed.height },
      });
      return updated[0] ?? null;
    });
    await flushStorageDeletions(services);
    if (!stored) throw new AppError("NOT_FOUND", "Görsel bulunamadı.");
    return c.json(assetView(storage, stored));
  });

  r.on(
    "GET",
    "/:id",
    access.anyOf("settings.view", "content.view", "regions.view", "catalog.view"),
    async (c) => {
      const { db, storage } = c.get("services");
      return c.json(assetView(storage, await assetOr404(db, uuidParam(c, "id"))));
    },
  );

  r.on("PATCH", "/:id", access.permission("media.update"), async (c) => {
    const { db, storage } = c.get("services");
    const auth = c.get("auth");
    const id = uuidParam(c, "id");
    const input = await parseBody(c, AssetUpdateSchema);
    const asset = await assetOr404(db, id);
    assertPurposeAllowed(c, asset.purpose);
    const row = await withActor(db, auth.userId, async (tx) => {
      const [updated] = await tx
        .update(mediaAssets)
        .set({ alt: input.alt ?? null })
        .where(eq(mediaAssets.id, id))
        .returning();
      await audit(tx, c, {
        action: "asset.update",
        actorId: auth.userId,
        entityType: "media_assets",
        entityId: id,
        before: { alt: asset.alt },
        after: { alt: input.alt ?? null },
      });
      return updated;
    });
    if (!row) throw new AppError("NOT_FOUND", "Görsel bulunamadı.");
    await bumpCache(c.get("services").redis, "content", "settings", "regions", "catalog");
    return c.json(assetView(storage, row));
  });

  return r;
}

/**
 * Bölge ve villa tipi kapak görseli (sayfa başı ve menü kartlarında). Ayrı uç: genel katalog/bölge
 * güncellemesine görsel alanı karıştırılmaz; izin ilgili modülün güncelleme iznidir.
 */
export function coverRoutes(): AdminRouter[] {
  const make = (
    prefix: string,
    permission: "regions.update" | "catalog.update",
    purpose: AssetPurpose,
    table: typeof regions | typeof villaTypes,
    entityType: string,
    tags: string[],
  ) => {
    const r = new AdminRouter(prefix);
    r.on("PUT", "/:id/cover", access.permission(permission), async (c) => {
      const services = c.get("services");
      const { db, redis } = services;
      const auth = c.get("auth");
      const id = uuidParam(c, "id");
      const { assetId } = await parseBody(c, CoverSchema);
      const view = await withActor(db, auth.userId, async (tx) => {
        const [before] = await tx
          .select({ coverAssetId: table.coverAssetId })
          .from(table)
          .where(eq(table.id, id))
          .for("update");
        if (!before) throw new AppError("NOT_FOUND", "Kayıt bulunamadı.");
        await assertAttachable(tx, assetId, [purpose], "assetId");
        await tx.update(table).set({ coverAssetId: assetId }).where(eq(table.id, id));
        if (before.coverAssetId && before.coverAssetId !== assetId)
          await releaseAssets(tx, [before.coverAssetId]);
        await audit(tx, c, {
          action: `${entityType}.cover`,
          actorId: auth.userId,
          entityType,
          entityId: id,
          before,
          after: { coverAssetId: assetId },
        });
        return assetId;
      });
      await flushStorageDeletions(services);
      await bumpCache(redis, ...tags);
      const views = await assetViews(services, [view]);
      return c.json({ cover: view ? (views.get(view) ?? null) : null });
    });
    r.on(
      "GET",
      "/:id/cover",
      access.permission(permission === "regions.update" ? "regions.view" : "catalog.view"),
      async (c) => {
        const services = c.get("services");
        const [row] = await services.db
          .select({ coverAssetId: table.coverAssetId })
          .from(table)
          .where(eq(table.id, uuidParam(c, "id")));
        if (!row) throw new AppError("NOT_FOUND", "Kayıt bulunamadı.");
        const views = await assetViews(services, [row.coverAssetId]);
        return c.json({ cover: row.coverAssetId ? (views.get(row.coverAssetId) ?? null) : null });
      },
    );
    return r;
  };
  return [
    make("/admin/v1/regions", "regions.update", "region_cover", regions, "regions", [
      "regions",
      "content",
    ]),
    make("/admin/v1/villa-types", "catalog.update", "villa_type_cover", villaTypes, "villa_types", [
      "catalog",
      "content",
    ]),
  ];
}
