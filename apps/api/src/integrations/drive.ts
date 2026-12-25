import type { DriveList, DrivePhoto } from "@villa/contracts";
import { IMAGE_LIMITS, checkImageDimensions, isAllowedImageType } from "@villa/domain";
import { AppError } from "../http/errors.ts";
import { HttpError, type HttpClient, type HttpResponse } from "./http.ts";

/**
 * HERKESE AÇIK GOOGLE DRIVE KLASÖRÜ. Yalnız "bağlantıya sahip olan herkes" paylaşımındaki dosyalar, API
 * anahtarıyla (oturumsuz) okunur; kullanıcının Drive hesabına erişilmez. Kullanıcının yazdığı adrese istek
 * atılmaz: adresten yalnız kimlik alınır, istek hep googleapis.com'a gider.
 */
const API = "https://www.googleapis.com/drive/v3/files";
const FOLDER = "application/vnd.google-apps.folder";
const FIELDS = "id,name,mimeType,size,resourceKey,thumbnailLink,imageMediaMetadata(width,height)";
/** Alt klasörler de okunur (ör. "Oda 1", "Havuz"), sınırsız değil. */
const MAX_FOLDERS = 25;
const MAX_DEPTH = 2;
const MAX_FILES = 500;

interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  resourceKey?: string;
  thumbnailLink?: string;
  imageMediaMetadata?: { width?: number; height?: number };
}

export interface DriveRef {
  id: string;
  resourceKey: string | null;
}

/** Klasör, tek dosya veya `?id=` bağlantısından kimliği çıkarır. */
export function parseDriveUrl(raw: string): DriveRef | null {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (url.hostname !== "drive.google.com") return null;
  const id =
    /\/(?:folders|file\/d)\/([\w-]{10,120})(?:\/|$)/.exec(url.pathname)?.[1] ??
    url.searchParams.get("id");
  if (!id || !/^[\w-]{10,120}$/.test(id)) return null;
  const key = url.searchParams.get("resourcekey");
  return { id, resourceKey: key && /^[\w-]{1,120}$/.test(key) ? key : null };
}

const private_ = () =>
  new AppError(
    "CONFLICT",
    "Bu bağlantı açılamadı. Drive'da Paylaş'a girip Genel erişim'i “Bağlantıya sahip olan herkes” yapın, sonra yeniden deneyin.",
  );

async function call(
  http: HttpClient,
  apiKey: string,
  ref: DriveRef,
  params: Record<string, string>,
  options: { path?: string; timeoutMs: number; maxBytes: number },
): Promise<HttpResponse> {
  const query = new URLSearchParams({ supportsAllDrives: "true", ...params });
  let res: HttpResponse;
  try {
    res = await http(`${API}${options.path ?? ""}?${query}`, {
      headers: {
        "x-goog-api-key": apiKey,
        ...(ref.resourceKey
          ? { "x-goog-drive-resource-keys": `${ref.id}/${ref.resourceKey}` }
          : {}),
      },
      timeoutMs: options.timeoutMs,
      maxBytes: options.maxBytes,
      maxRedirects: 0,
    });
  } catch (err) {
    if (err instanceof HttpError && err.code === "too_large")
      throw new AppError("VALIDATION_FAILED", "Fotoğraf 25 MB'tan büyük.");
    if (err instanceof HttpError)
      throw new AppError("INTERNAL", "Google Drive'a ulaşılamadı. Biraz sonra yeniden deneyin.");
    throw err;
  }
  if (res.status >= 200 && res.status < 300) return res;
  let reason = "";
  let message = "";
  try {
    const { error } = JSON.parse(res.text()) as {
      error?: { message?: string; errors?: { reason?: string }[] };
    };
    reason = error?.errors?.[0]?.reason ?? "";
    message = error?.message ?? "";
  } catch {
    // Google'ın hata gövdesi JSON değilse durum kodu yeter.
  }
  if (res.status === 404) throw private_();
  if (res.status === 429 || /rateLimit|dailyLimit/i.test(reason))
    throw new AppError("RATE_LIMITED", "Google şu an yoğun. Bir dakika sonra yeniden deneyin.");
  if (/downloadQuotaExceeded/i.test(reason))
    throw new AppError(
      "RATE_LIMITED",
      "Bu dosya bugün çok indirilmiş, Google geçici olarak kapatmış. Yarın yeniden deneyin.",
    );
  if (/cannotDownload/i.test(reason))
    throw new AppError(
      "CONFLICT",
      "Klasörün sahibi indirmeyi kapatmış. İndirme iznini açmasını isteyin.",
    );
  if (
    /accessNotConfigured|keyInvalid|ipRefererBlocked|SERVICE_DISABLED/i.test(reason) ||
    /api[ _]key|has not been used|are blocked/i.test(message)
  )
    throw new AppError(
      "CONFLICT",
      "Google Drive anahtarı çalışmıyor. Yazılımcınıza iletin: anahtar geçersiz ya da Drive API açılmamış.",
    );
  if (res.status === 401 || res.status === 403) throw private_();
  throw new AppError(
    "INTERNAL",
    `Google Drive yanıt vermedi (${res.status}). Biraz sonra yeniden deneyin.`,
  );
}

function toPhoto(f: DriveFile): DrivePhoto {
  const bytes = Number(f.size ?? 0);
  const { width, height } = f.imageMediaMetadata ?? {};
  const thumb = f.thumbnailLink ?? "";
  const size = width && height ? checkImageDimensions(width, height) : null;
  const issue = /heic|heif/i.test(f.mimeType)
    ? "iPhone biçimi (HEIC). JPG olarak isteyin."
    : !isAllowedImageType(f.mimeType)
      ? "Bu biçim desteklenmiyor."
      : bytes > IMAGE_LIMITS.maxBytes
        ? "25 MB'tan büyük."
        : size === "TOO_SMALL"
          ? `Çok küçük, en az ${IMAGE_LIMITS.minDimension} piksel olmalı.`
          : size === "TOO_LARGE"
            ? "Boyutu çok büyük."
            : null;
  return {
    fileId: f.id,
    resourceKey: f.resourceKey ?? null,
    name: f.name.slice(0, 200),
    bytes,
    // Tarayıcıya yalnız Google'ın küçük resim adresi verilir.
    thumb: /^https:\/\/[\w.-]+\.googleusercontent\.com\//.test(thumb)
      ? thumb.replace(/=s\d+$/, "=s320")
      : null,
    issue,
  };
}

/** Klasördeki (ve alt klasörlerindeki) fotoğraflar, dosya adına göre sıralı. */
export async function listDrivePhotos(
  http: HttpClient,
  apiKey: string,
  ref: DriveRef,
): Promise<DriveList> {
  const small = { timeoutMs: 20_000, maxBytes: 4 * 1024 * 1024 };
  const root = JSON.parse(
    (await call(http, apiKey, ref, { fields: FIELDS }, { ...small, path: `/${ref.id}` })).text(),
  ) as DriveFile;
  if (root.mimeType !== FOLDER) {
    if (!root.mimeType.startsWith("image/"))
      throw new AppError("VALIDATION_FAILED", "Bu bağlantı bir klasör ya da fotoğraf değil.");
    return {
      folder: root.name,
      photos: [{ ...toPhoto(root), resourceKey: root.resourceKey ?? ref.resourceKey }],
      skipped: 0,
    };
  }
  const photos: DrivePhoto[] = [];
  let skipped = 0;
  const queue: (DriveRef & { depth: number })[] = [{ ...ref, depth: 0 }];
  // Dizi gezilirken uzar: alt klasörler sıranın sonuna eklenir.
  for (const folder of queue) {
    if (photos.length >= MAX_FILES) break;
    let pageToken = "";
    do {
      const page = JSON.parse(
        (
          await call(
            http,
            apiKey,
            folder,
            {
              q: `'${folder.id}' in parents and trashed = false`,
              fields: `nextPageToken,files(${FIELDS})`,
              orderBy: "name_natural",
              pageSize: "200",
              includeItemsFromAllDrives: "true",
              ...(pageToken ? { pageToken } : {}),
            },
            small,
          )
        ).text(),
      ) as { files?: DriveFile[]; nextPageToken?: string };
      for (const f of page.files ?? []) {
        if (f.mimeType === FOLDER) {
          if (folder.depth < MAX_DEPTH && queue.length < MAX_FOLDERS)
            queue.push({
              id: f.id,
              resourceKey: f.resourceKey ?? null,
              depth: folder.depth + 1,
            });
        } else if (f.mimeType.startsWith("image/")) photos.push(toPhoto(f));
        else skipped++;
      }
      pageToken = page.nextPageToken ?? "";
    } while (pageToken && photos.length < MAX_FILES);
  }
  return { folder: root.name, photos: photos.slice(0, MAX_FILES), skipped };
}

export async function downloadDrivePhoto(
  http: HttpClient,
  apiKey: string,
  ref: DriveRef,
): Promise<{ body: Buffer; contentType: string }> {
  const res = await call(
    http,
    apiKey,
    ref,
    { alt: "media" },
    { path: `/${ref.id}`, timeoutMs: 80_000, maxBytes: IMAGE_LIMITS.maxBytes },
  );
  const contentType = (res.headers.get("content-type") ?? "")
    .replace(/;.*$/, "")
    .trim()
    .toLowerCase();
  if (!isAllowedImageType(contentType))
    throw new AppError("VALIDATION_FAILED", "Bu dosya desteklenen bir fotoğraf değil.");
  return { body: res.bytes(), contentType };
}
