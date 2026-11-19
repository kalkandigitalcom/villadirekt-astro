/**
 * Kültür ve Turizm Bakanlığı "turizm amaçlı kiralanan konut" belge numarası:
 * "<il plaka kodu>-<sıra no>" (ör. "07-6195"). Plaka kodu 01–81.
 *
 * Normalizasyon yalnız güvenli dönüşümlerdir: kenar boşlukları, tire benzeri
 * Unicode karakterler → "-", tirenin yanındaki boşluklar. Rakamlar değiştirilmez.
 */
const PATTERN = /^(0[1-9]|[1-7][0-9]|8[01])-[0-9]{1,7}$/;
const DASH_LIKE = /[‐‑‒–—―−]/g;

export type KtbDocumentNumber =
  | { readonly ok: true; readonly value: string }
  | { readonly ok: false; readonly reason: "EMPTY" | "UNSUPPORTED_FORMAT" };

export function normalizeKtbDocumentNumber(raw: string | null | undefined): KtbDocumentNumber {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return { ok: false, reason: "EMPTY" };
  const value = trimmed.replace(DASH_LIKE, "-").replace(/\s*-\s*/g, "-");
  return PATTERN.test(value) ? { ok: true, value } : { ok: false, reason: "UNSUPPORTED_FORMAT" };
}
