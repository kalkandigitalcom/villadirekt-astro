/**
 * Arama metni normalizasyonu: Türkçe büyük/küçük harf kuralları ve aksan
 * katlama. "KAŞ", "Kas", "kaş" aynı anahtara iner ("kas").
 * Önce Türkçe küçültme (İ→i, I→ı), sonra harf katlama (ı→i, ş→s …).
 */
const FOLD: Readonly<Record<string, string>> = {
  ç: "c",
  ğ: "g",
  ı: "i",
  ö: "o",
  ş: "s",
  ü: "u",
  â: "a",
  î: "i",
  û: "u",
  ä: "a",
  ß: "ss",
};

export function normalizeSearchText(raw: string | null | undefined): string {
  return (raw ?? "")
    .toLocaleLowerCase("tr-TR")
    .replace(/[çğıöşüâîûäß]/g, (ch) => FOLD[ch] ?? ch)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}
