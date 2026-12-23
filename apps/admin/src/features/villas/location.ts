/**
 * Konum yardımcıları (harita bileşeninden ayrı: haritayı yüklemeden de kullanılır ve test edilir).
 * Veritabanı enlem/boylamı 6 ondalıkla tutar (numeric(9,6)).
 */
export interface LatLng {
  lat: number;
  lng: number;
}

/** Kalkan merkezi: kayıtlı konum yoksa harita buradan açılır. */
export const DEFAULT_CENTER: LatLng = { lat: 36.2646, lng: 29.4134 };

export const fmtCoord = (n: number) => n.toFixed(6);

/**
 * "36.267460, 29.400911" gibi metni okur (Google Haritalar'dan kopyalanan biçim). Boşluk, virgül veya
 * noktalı virgülle ayrılmış iki sayı; ondalık ayırıcı nokta. Geçersiz veya aralık dışıysa null.
 */
export function parseLatLng(text: string): LatLng | null {
  const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(text);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat: Number(fmtCoord(lat)), lng: Number(fmtCoord(lng)) };
}

/** Kayıtlı (metin) enlem/boylamı noktaya çevirir; biri yoksa null. */
export function pointOf(lat: string | null | undefined, lng: string | null | undefined) {
  if (lat === null || lat === undefined || lat === "") return null;
  if (lng === null || lng === undefined || lng === "") return null;
  return parseLatLng(`${lat}, ${lng}`);
}
