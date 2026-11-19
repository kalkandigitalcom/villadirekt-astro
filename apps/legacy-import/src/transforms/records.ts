import { isReservationStatus, normalizePhone, type ReservationStatus } from "@villa/domain";
import { fail, ok, warning, type Issue, type Transformed } from "./result.ts";

/** Eski durum metni ("Confirmed ", "PENDING") → enum. Bilinmeyen durum HATA. */
export function toReservationStatus(value: unknown): Transformed<ReservationStatus> {
  const key = String(value ?? "")
    .trim()
    .toLowerCase();
  return isReservationStatus(key)
    ? ok(key)
    : fail("STATUS_UNKNOWN", "Bilinmeyen rezervasyon durumu", value);
}

/**
 * Telefon: E.164'e çevrilebiliyorsa çevrilir; çevrilemiyorsa ORİJİNAL değer korunur
 * ve uyarı üretilir (eski kayıt bilgisi kaybolmamalı; admin sonradan düzeltir).
 */
export function toPhone(value: unknown): Transformed<string | null> {
  const raw = String(value ?? "").trim();
  if (!raw) return ok(null);
  const normalized = normalizePhone(raw);
  return normalized
    ? ok(normalized)
    : ok(raw, [warning("PHONE_NOT_E164", "Telefon E.164 değil; olduğu gibi aktarıldı", raw)]);
}

/**
 * Eski izin dizisi (`sidebar_permissions`) → izin anahtarları. Katalogda olmayan
 * anahtarlar aktarılmaz ve raporlanır (yetki uydurulmaz, sessizce de kaybolmaz).
 */
export function toPermissions(value: unknown, catalog: ReadonlySet<string>): Transformed<string[]> {
  if (value === null || value === undefined) return ok([]);
  if (!Array.isArray(value)) return fail("PERMISSIONS_INVALID", "İzinler dizi değil", value);
  const keys = [...new Set(value.map((v) => String(v).trim()).filter(Boolean))];
  const unknown = keys.filter((k) => !catalog.has(k));
  const warnings: Issue[] = unknown.map((k) =>
    warning("PERMISSION_UNKNOWN", "Katalogda olmayan izin aktarılmadı", k),
  );
  return ok(
    keys.filter((k) => catalog.has(k)),
    warnings,
  );
}

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

/** YouTube bağlantısı veya kimliği → 11 karakterlik video kimliği. */
export function toYoutubeId(value: unknown): Transformed<string> {
  const raw = String(value ?? "").trim();
  if (YOUTUBE_ID.test(raw)) return ok(raw);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return fail("YOUTUBE_INVALID", "YouTube bağlantısı çözülemedi", value);
  }
  const host = url.hostname.replace(/^www\.|^m\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = url.pathname.slice(1);
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    id =
      url.searchParams.get("v") ??
      url.pathname.match(/^\/(?:embed|shorts|live)\/([^/?]+)/)?.[1] ??
      null;
  }
  return id && YOUTUBE_ID.test(id)
    ? ok(id)
    : fail("YOUTUBE_INVALID", "YouTube bağlantısı çözülemedi", value);
}

/**
 * Eski villa `youtube_videos` jsonb → video kimlikleri. Biçim (dizi / nesne dizisi)
 * dökümle kesinleşecek; şimdilik metin veya `{ url }` / `{ id }` öğeleri kabul edilir.
 */
export function toYoutubeIds(value: unknown): { ids: string[]; issues: Issue[] } {
  if (value === null || value === undefined) return { ids: [], issues: [] };
  const items = Array.isArray(value) ? value : [value];
  const ids: string[] = [];
  const issues: Issue[] = [];
  for (const item of items) {
    const candidate =
      typeof item === "object" && item !== null
        ? ((item as Record<string, unknown>)["url"] ?? (item as Record<string, unknown>)["id"])
        : item;
    const result = toYoutubeId(candidate);
    if (result.ok) {
      if (!ids.includes(result.value)) ids.push(result.value);
    } else issues.push(result.error);
  }
  return { ids, issues };
}

/**
 * Görsel URL'i → depolama anahtarı. Yalnız bilinen depolama adreslerinin altındaki
 * dosyalar anahtara çevrilir; başka bir alan adındaki görsel HATA (sessizce dış
 * bağlantı olarak bırakılmaz — dosya R2'ye taşınmalı mı, karar gerekir).
 */
export function toStorageKey(
  value: unknown,
  storageBaseUrls: readonly string[],
): Transformed<string> {
  const raw = String(value ?? "").trim();
  if (!raw) return fail("IMAGE_MISSING", "Görsel adresi boş");
  if (!/^https?:\/\//.test(raw)) {
    const key = raw.replace(/^\/+/, "");
    return key ? ok(key) : fail("IMAGE_MISSING", "Görsel adresi boş");
  }
  for (const base of storageBaseUrls) {
    const prefix = base.endsWith("/") ? base : `${base}/`;
    if (raw.startsWith(prefix)) {
      const key = decodeURIComponent(raw.slice(prefix.length).split("?")[0] ?? "");
      if (key) return ok(key);
    }
  }
  return fail("IMAGE_EXTERNAL", "Görsel bilinen depolama alanında değil", raw);
}
