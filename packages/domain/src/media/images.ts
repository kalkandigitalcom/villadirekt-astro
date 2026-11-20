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

/** Depo anahtarları — istemciden asla alınmaz; sunucu üretir. */
export const storageKeys = {
  upload: (imageId: string) => `uploads/${imageId}`,
  original: (villaId: string, imageId: string) => `originals/villas/${villaId}/${imageId}`,
  variant: (villaId: string, imageId: string, fileBase: string, width: number) =>
    `villas/${villaId}/${imageId}/${fileBase}-${width}.webp`,
};
