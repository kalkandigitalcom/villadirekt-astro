import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { id, timestamps } from "./_shared.ts";

/**
 * SİTE VE İÇERİK GÖRSELLERİ (medya varlıkları, Faz 8 — ADR 0016).
 *
 * Villa görselleriyle aynı güvenli hat (ADR 0012): imzalı yükleme → sunucuda doğrulama, EXIF temizliği,
 * WebP boyutları → herkese açık depo. Varlık bir amaçla (logo, kapak, OG görseli…) oluşturulur ve ilgili
 * kayda FK ile bağlanır. Kayıt silinince dosyaları silme kuyruğuna girer (trigger, migration 0005);
 * hiçbir kayda bağlanmamış varlıklar temizlik işiyle kaldırılır.
 */
export const assetPurpose = pgEnum("asset_purpose", [
  "site_logo",
  "footer_logo",
  "hero_background",
  "page_hero_background",
  "watermark_logo",
  "page_cover",
  "blog_cover",
  "og_image",
  "region_cover",
  "villa_type_cover",
  "favicon",
  "admin_logo",
  "admin_icon",
]);

export const assetStatus = pgEnum("asset_status", ["pending", "ready", "failed"]);

export const mediaAssets = pgTable(
  "media_assets",
  {
    id: id(),
    purpose: assetPurpose().notNull(),
    status: assetStatus().notNull().default("pending"),
    /** SEO dosya adı tabanı (ör. "logo", "kalkan-rehberi-kapak"). */
    fileBase: text().notNull(),
    originalKey: text(),
    /** Üretilen WebP boyutları: [{ width, height, key, bytes }] (herkese açık depo). */
    variants: jsonb(),
    contentType: text(),
    byteSize: integer(),
    width: integer(),
    height: integer(),
    /** Alternatif metin (varsayılan dil; erişilebilirlik). */
    alt: text(),
    errorMessage: text(),
    createdByUserId: uuid(),
    processedAt: timestamp({ withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    index("media_assets_pending_idx")
      .on(t.createdAt)
      .where(sql`${t.status} <> 'ready'`),
    check(
      "media_assets_ready_shape",
      sql`${t.status} <> 'ready' OR (${t.variants} IS NOT NULL AND jsonb_typeof(${t.variants}) = 'array' AND ${t.width} > 0 AND ${t.height} > 0 AND ${t.originalKey} IS NOT NULL)`,
    ),
    check("media_assets_bytes", sql`${t.byteSize} IS NULL OR ${t.byteSize} > 0`),
    check("media_assets_alt_length", sql`${t.alt} IS NULL OR char_length(${t.alt}) <= 250`),
  ],
);

/** Varlığa FK (kayıt silinince bağ kopar; varlık temizlik işiyle silinir). */
export const assetRef = () => uuid().references(() => mediaAssets.id, { onDelete: "set null" });
