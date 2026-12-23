import { slugify } from "../catalog/slug.ts";

/**
 * VİLLA GÖRSELLERİ — kurallar.
 *
 * Akış: istemci dosyayı imzalı bağlantıyla doğrudan özel depoya yükler → API dosyayı okur,
 * gerçekten görsel olduğunu doğrular, EXIF/GPS'i temizler, WebP boyutları üretir, herkese açık
 * depoya yazar. İstemcinin söylediği içerik tipine veya boyuta güvenilmez (eski sistem
 * tarayıcının ürettiği dosyaya güveniyordu).
 */
export const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"] as const;
export type AllowedImageType = (typeof ALLOWED_IMAGE_TYPES)[number];

export const IMAGE_LIMITS = {
  maxBytes: 25 * 1024 * 1024,
  minDimension: 600,
  maxDimension: 12_000,
  maxPixels: 100_000_000,
  maxPerVilla: 80,
} as const;

/** Üretilen WebP genişlikleri (srcset). Görsel daha darsa büyütülmez. */
export const IMAGE_VARIANT_WIDTHS = [2048, 1280, 800, 400] as const;
export const WEBP_QUALITY = 82;

export function isAllowedImageType(value: string): value is AllowedImageType {
  return (ALLOWED_IMAGE_TYPES as readonly string[]).includes(value);
}

/** Görselin hangi boyutları üretilir: orijinal genişlikten büyük olmayanlar + en az bir varyant. */
export function variantWidthsFor(originalWidth: number): number[] {
  const widths = IMAGE_VARIANT_WIDTHS.filter((w) => w <= originalWidth);
  return widths.length > 0 ? [...widths] : [originalWidth];
}

export type ImageDimensionIssue = "TOO_SMALL" | "TOO_LARGE";

export function checkImageDimensions(width: number, height: number): ImageDimensionIssue | null {
  if (Math.min(width, height) < IMAGE_LIMITS.minDimension) return "TOO_SMALL";
  if (
    Math.max(width, height) > IMAGE_LIMITS.maxDimension ||
    width * height > IMAGE_LIMITS.maxPixels
  )
    return "TOO_LARGE";
  return null;
}

/**
 * SEO dosya adı: villa slug'ı + sıra numarası ("kalkan-deniz-villasi-0003").
 * Eski sistemde de dosya adları villa adından üretiliyordu (korundu).
 */
export function imageFileBase(villaSlug: string | null, index: number): string {
  const base = (villaSlug && slugify(villaSlug)) || "villa";
  return `${base.slice(0, 80)}-${String(index).padStart(4, "0")}`;
}

/** Kimliğin kısa, okunur kodu: UUID'nin ilk 8 onaltılık hanesi ("f9cd7087"). */
export function shortCode(id: string): string {
  return id.replace(/-/g, "").slice(0, 8).toLowerCase();
}

/** Villa klasörü: dosya adındaki villa slug'ı + villa kodu ("villa-in-love-f9cd7087"). */
function villaFolder(villaId: string, fileBase: string): string {
  const slug = fileBase.replace(/-\d+$/, "") || "villa";
  return `${slug}-${shortCode(villaId)}`;
}

/**
 * Depo anahtarları — istemciden asla alınmaz; sunucu üretir. Kovada aranabilir olsun diye klasörler
 * "başlık-kod" biçimindedir (villa adı / görsel adı + kimliğin kısa kodu); dosya adı görselin kısa kodunu da
 * taşır, böylece aynı sıra adı tekrar üretilse bile çakışmaz. Belirleyicidir: tekrar denemede aynı anahtar.
 * Üretilen anahtarlar kayıtta saklanır (originalKey, variants[].key); okuma/silme her zaman kayıttan yapılır.
 */
export const storageKeys = {
  upload: (imageId: string) => `uploads/${imageId}`,
  original: (villaId: string, imageId: string, fileBase: string) =>
    `originals/villas/${villaFolder(villaId, fileBase)}/${fileBase}-${shortCode(imageId)}`,
  variant: (villaId: string, imageId: string, fileBase: string, width: number) =>
    `villas/${villaFolder(villaId, fileBase)}/${fileBase}-${shortCode(imageId)}-${width}.webp`,
  assetOriginal: (assetId: string, fileBase: string) =>
    `originals/site/${fileBase}-${shortCode(assetId)}`,
  assetVariant: (assetId: string, fileBase: string, width: number) =>
    `site/${fileBase}-${shortCode(assetId)}/${fileBase}-${width}.webp`,
};

/**
 * SİTE VE İÇERİK GÖRSELLERİ (ADR 0016): amaç bazlı en küçük boyut ve üretilen genişlikler.
 * Logolar küçük ve az sayıda boyutla; arka plan ve kapaklar geniş ekranlar için.
 */
export const ASSET_RULES = {
  site_logo: { minDimension: 32, widths: [640, 320] },
  footer_logo: { minDimension: 32, widths: [640, 320] },
  watermark_logo: { minDimension: 32, widths: [1024] },
  hero_background: { minDimension: 800, widths: [2560, 1920, 1280, 800] },
  page_hero_background: { minDimension: 800, widths: [2560, 1920, 1280, 800] },
  page_cover: { minDimension: 600, widths: [1920, 1280, 800, 400] },
  blog_cover: { minDimension: 600, widths: [1920, 1280, 800, 400] },
  region_cover: { minDimension: 600, widths: [1920, 1280, 800, 400] },
  villa_type_cover: { minDimension: 600, widths: [1920, 1280, 800, 400] },
  /** Open Graph önerisi 1200×630; daha küçük paylaşım önizlemesinde bulanık görünür. */
  og_image: { minDimension: 600, widths: [1200] },
  /**
   * Simgeler kare üretilir (görsel ortalanır, kenarlar saydam): tarayıcı sekmesi 32/48, ana ekran ve Android
   * 180/192/512. Kare, en az 512 px görsel önerilir.
   */
  favicon: { minDimension: 48, widths: [512, 192, 180, 48, 32], square: true },
  admin_logo: { minDimension: 32, widths: [640, 320] },
  admin_icon: { minDimension: 32, widths: [512, 192, 64, 32], square: true },
} as const satisfies Record<
  string,
  { minDimension: number; widths: readonly number[]; square?: boolean }
>;
export type AssetPurposeKey = keyof typeof ASSET_RULES;
