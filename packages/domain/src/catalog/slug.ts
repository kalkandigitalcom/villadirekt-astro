/**
 * URL parçası (slug): küçük harf, rakam ve tek tire; 1–160 karakter.
 * Veritabanındaki CHECK ile aynı kural.
 */
export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const SLUG_MAX_LENGTH = 160;

export function isValidSlug(value: string): boolean {
  return value.length <= SLUG_MAX_LENGTH && SLUG_PATTERN.test(value);
}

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
  ä: "ae",
  ß: "ss",
};

/**
 * Başlıktan slug önerisi (admin formunda otomatik doldurma):
 * "Kaş'ta Deniz Manzaralı Villa" → "kasta-deniz-manzarali-villa".
 * Sonuç boşsa null (ör. yalnız simgelerden oluşan başlık); kullanıcı elle girmelidir.
 */
export function slugify(text: string): string | null {
  const slug = text
    .toLocaleLowerCase("tr-TR")
    .replace(/[çğıöşüâîûäß]/g, (ch) => FOLD[ch] ?? ch)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX_LENGTH)
    .replace(/-+$/, "");
  return slug.length > 0 ? slug : null;
}
