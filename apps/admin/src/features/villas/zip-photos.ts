import type { DriveList, DrivePhoto } from "@villa/contracts";
import { openZip } from "../../lib/zip.ts";

const MAX_BYTES = 25 * 1024 * 1024;
const MIN_EDGE = 600;
const TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  avif: "image/avif",
};

export const isZip = (f: File) => /\.zip$/i.test(f.name) || /zip/.test(f.type);

export interface ZipPhotos {
  list: DriveList;
  /** Fotoğraf kimliği → dosyayı arşivden çıkaran işlev. */
  files: Map<string, () => Promise<Blob>>;
}

/** ZIP'lerdeki fotoğraflar, dosya adına göre sıralı. macOS'un gizli dosyaları sayılmaz. */
export async function readZips(zips: File[]): Promise<ZipPhotos> {
  const files: ZipPhotos["files"] = new Map();
  const found: (DrivePhoto & { path: string })[] = [];
  let skipped = 0;
  for (const [z, zip] of zips.entries())
    for (const [i, entry] of (await openZip(zip)).entries()) {
      const name = entry.path.split("/").at(-1) ?? "";
      if (name.startsWith(".") || entry.path.startsWith("__MACOSX/")) continue;
      const ext = name.split(".").at(-1)?.toLowerCase() ?? "";
      const type = TYPES[ext];
      const heic = ext === "heic" || ext === "heif";
      if (!type && !heic) {
        skipped++;
        continue;
      }
      const fileId = `zip-${z}-${i}`;
      if (type)
        files.set(fileId, async () => {
          const raw = await entry.read();
          return raw.slice(0, raw.size, type);
        });
      found.push({
        fileId,
        resourceKey: null,
        name,
        path: entry.path,
        bytes: entry.size,
        thumb: null,
        issue: heic
          ? "iPhone biçimi (HEIC). JPG olarak isteyin."
          : entry.size > MAX_BYTES
            ? "25 MB'tan büyük."
            : null,
      });
    }
  const order = new Intl.Collator("tr", { numeric: true });
  found.sort((a, b) => order.compare(a.path, b.path));
  return {
    list: {
      folder: zips.length === 1 ? (zips[0]?.name ?? "ZIP") : `${zips.length} ZIP dosyası`,
      photos: found.map(({ path: _path, ...p }) => p),
      skipped,
    },
    files,
  };
}

/** Küçük resim üretir ve fotoğrafı yüklemeden önce denetler. */
export async function previewOf(
  read: () => Promise<Blob>,
): Promise<{ thumb: string | null; issue: string | null }> {
  let blob: Blob;
  try {
    blob = await read();
  } catch (err) {
    return { thumb: null, issue: (err as Error).message };
  }
  try {
    const bitmap = await createImageBitmap(blob);
    const { width, height } = bitmap;
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = Math.max(1, Math.round((height / width) * 320));
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const small = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.8));
    return {
      thumb: small ? URL.createObjectURL(small) : null,
      issue:
        Math.min(width, height) < MIN_EDGE ? `Çok küçük, en az ${MIN_EDGE} piksel olmalı.` : null,
    };
  } catch {
    return { thumb: null, issue: "Fotoğraf açılamadı, dosya bozuk olabilir." };
  }
}
