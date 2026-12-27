import { normalizePhone } from "@villa/domain";

/**
 * Seçilen ülke kodu + yazılan numara → uluslararası biçim (+49151…); geçersizse null.
 * Numara "+" veya "00" ile başlıyorsa kod ondan alınır; baştaki yerel sıfır atılır (İtalya hariç);
 * ülke kodu "+" olmadan yazıldıysa ("90 532 …") ikinci kez eklenmez.
 */
export function composePhone(dial: string, raw: string): string | null {
  const value = raw.trim();
  if (/^(\+|00)/.test(value)) return normalizePhone(value);
  const typed = value.replace(/\D/g, "");
  if (!typed) return null;
  const national =
    typed.startsWith(dial) && typed.length - dial.length >= 10
      ? typed.slice(dial.length)
      : dial === "39"
        ? typed
        : typed.replace(/^0+/, "");
  if (dial === "90" && national.length !== 10) return null;
  if (national.length < 6) return null;
  return normalizePhone(`+${dial}${national}`);
}
