import { checkImageDimensions, IMAGE_LIMITS, variantWidthsFor, WEBP_QUALITY } from "@villa/domain";
import sharp, { type Metadata } from "sharp";

/**
 * GÖRSEL İŞLEME (sunucu): dosyanın gerçek biçimi içerikten okunur (uzantı/başlık değil),
 * EXIF yönü uygulanır ve tüm meta veri (konum/GPS dahil) atılır, WebP boyutları üretilir,
 * isteğe bağlı filigran eklenir. Bozuk veya görsel olmayan dosya `ImageRejected` ile reddedilir.
 */
export class ImageRejected extends Error {
  override readonly name = "ImageRejected";
  constructor(
    readonly reason: "NOT_AN_IMAGE" | "UNSUPPORTED_FORMAT" | "TOO_SMALL" | "TOO_LARGE",
    message: string,
  ) {
    super(message);
  }
}

export type WatermarkPosition =
  "top-left" | "top-right" | "bottom-left" | "bottom-right" | "center";

export interface Watermark {
  logo: Buffer;
  position: WatermarkPosition;
  /** 0–1 */
  opacity: number;
  /** Görsel genişliğinin yüzdesi (1–100). */
  sizePercent: number;
}

export interface ProcessedVariant {
  width: number;
  height: number;
  body: Buffer;
}

export interface ProcessedImage {
  format: string;
  width: number;
  height: number;
  variants: ProcessedVariant[];
}

const SUPPORTED = new Set(["jpeg", "png", "webp", "heif"]);
const MARGIN_PERCENT = 2;

sharp.cache(false);

/** Aynı anda en fazla N görsel işlenir: büyük yüklemeler API'yi kilitlemez. */
let active = 0;
const waiting: (() => void)[] = [];
const MAX_CONCURRENT = 2;
async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENT) await new Promise<void>((resolve) => waiting.push(resolve));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    waiting.shift()?.();
  }
}

async function watermarkLayer(mark: Watermark, width: number, height: number) {
  const logoWidth = Math.max(16, Math.round((width * mark.sizePercent) / 100));
  const logo = await sharp(mark.logo)
    .resize({ width: logoWidth, withoutEnlargement: false })
    .ensureAlpha()
    .composite([
      {
        input: Buffer.from([
          255,
          255,
          255,
          Math.round(255 * Math.min(1, Math.max(0, mark.opacity))),
        ]),
        raw: { width: 1, height: 1, channels: 4 },
        tile: true,
        blend: "dest-in",
      },
    ])
    .png()
    .toBuffer({ resolveWithObject: true });
  const lw = logo.info.width;
  const lh = logo.info.height;
  const mx = Math.round((width * MARGIN_PERCENT) / 100);
  const my = Math.round((height * MARGIN_PERCENT) / 100);
  const left = mark.position.endsWith("left")
    ? mx
    : mark.position.endsWith("right")
      ? width - lw - mx
      : Math.round((width - lw) / 2);
  const top = mark.position.startsWith("top")
    ? my
    : mark.position.startsWith("bottom")
      ? height - lh - my
      : Math.round((height - lh) / 2);
  return { input: logo.data, left: Math.max(0, left), top: Math.max(0, top) };
}

/** Amaç bazlı sınırlar (site görselleri: logo küçük olabilir, kapaklar daha az boyut ister). Varsayılan: villa görseli. */
export interface ProcessOptions {
  minDimension?: number;
  widths?: readonly number[];
  /** Kare çıktı (simgeler): görsel kareye sığdırılır, boşluk saydam. */
  square?: boolean;
}

export function processImage(
  input: Buffer,
  watermark: Watermark | null,
  options: ProcessOptions = {},
): Promise<ProcessedImage> {
  return withSlot(async () => {
    let meta: Metadata;
    try {
      meta = await sharp(input, { limitInputPixels: IMAGE_LIMITS.maxPixels }).metadata();
    } catch {
      throw new ImageRejected("NOT_AN_IMAGE", "Dosya geçerli bir görsel değil.");
    }
    if (
      !meta.format ||
      !SUPPORTED.has(meta.format) ||
      (meta.format === "heif" && meta.compression !== "av1")
    )
      throw new ImageRejected("UNSUPPORTED_FORMAT", "Desteklenen biçimler: JPEG, PNG, WebP, AVIF.");
    // EXIF yönüne göre gerçek genişlik/yükseklik (5–8 = 90° döndürülmüş).
    const rotated = (meta.orientation ?? 1) >= 5;
    const width = (rotated ? meta.height : meta.width) ?? 0;
    const height = (rotated ? meta.width : meta.height) ?? 0;
    const minDimension = options.minDimension ?? IMAGE_LIMITS.minDimension;
    // Büyüklük sınırı her amaç için aynıdır; küçüklük sınırı amaca göre.
    const issue =
      Math.min(width, height) < minDimension
        ? "TOO_SMALL"
        : checkImageDimensions(width, height) === "TOO_LARGE"
          ? "TOO_LARGE"
          : null;
    if (issue === "TOO_SMALL")
      throw new ImageRejected(issue, `Görsel en az ${minDimension} piksel olmalı.`);
    if (issue === "TOO_LARGE")
      throw new ImageRejected(
        issue,
        `Görsel en fazla ${IMAGE_LIMITS.maxDimension} piksel olabilir.`,
      );

    const variants: ProcessedVariant[] = [];
    const targets = options.widths
      ? (() => {
          // Hedeflerden küçük/eşit olanlar + (en büyük hedeften darsa) orijinal genişlik: logo bulanıklaşmaz.
          const w = options.widths.filter((x) => x <= width);
          const max = Math.max(...options.widths);
          return width < max && !w.includes(width) ? [width, ...w] : w;
        })()
      : variantWidthsFor(width);
    for (const target of targets) {
      const resized = await sharp(input, { limitInputPixels: IMAGE_LIMITS.maxPixels })
        .rotate()
        .resize(
          options.square
            ? {
                width: target,
                height: target,
                fit: "contain",
                background: { r: 0, g: 0, b: 0, alpha: 0 },
                withoutEnlargement: true,
              }
            : { width: target, withoutEnlargement: true },
        )
        .toBuffer({ resolveWithObject: true });
      let pipeline = sharp(resized.data);
      if (watermark)
        pipeline = pipeline.composite([
          await watermarkLayer(watermark, resized.info.width, resized.info.height),
        ]);
      // WebP çıktısına meta veri yazılmaz (EXIF/GPS/kamera bilgisi temizlenir).
      const out = await pipeline
        .webp({ quality: WEBP_QUALITY, effort: 4 })
        .toBuffer({ resolveWithObject: true });
      variants.push({ width: out.info.width, height: out.info.height, body: out.data });
    }
    return { format: meta.format, width, height, variants };
  });
}
