/**
 * Misafir bilgisi doğrulamaları (saf). Form şemaları (Zod) bunları kullanır;
 * böylece tarayıcı ve sunucu aynı kuralı uygular.
 */

const TC_IDENTITY = /^\d{11}$/;
const PASSPORT = /^[A-Z][A-Z0-9]{5,11}$/;
/** Harfle başlamayan yaygın pasaportlar: İngiltere/ABD (9 rakam), Fransa (2 rakam + 2 harf + 5 rakam). */
const PASSPORT_NUMERIC = /^(\d{9}|\d{2}[A-Z]{2}\d{5})$/;

/**
 * TC kimlik (11 hane) VEYA pasaport numarası.
 * Pasaport: harfle başlar, harf/rakam, 6–12 karakter, en az bir rakam.
 * İngiltere/ABD (9 rakam) ve Fransa (12AB34567) numaraları da geçerlidir; bunların dışında 11 hane olmayan salt
 * rakamlı değer pasaport sayılmaz (geçersiz TC reddedilir).
 * Doğrulama değeri değiştirmez; boşluk/tire yalnız kontrol sırasında yok sayılır.
 */
export function isValidIdentityOrPassport(raw: string | null | undefined): boolean {
  const value = (raw ?? "").trim();
  if (!value) return false;
  if (TC_IDENTITY.test(value)) return true;
  const passport = value.replace(/[\s-]/g, "").toUpperCase();
  if (PASSPORT_NUMERIC.test(passport)) return true;
  return PASSPORT.test(passport) && /\d/.test(passport);
}

const E164 = /^\+[1-9]\d{7,14}$/;

/**
 * Uluslararası telefonu E.164 biçimine çevirir: "+" + yalnız rakamlar.
 * Boşluk, tire, nokta, eğik çizgi ve parantezler atılır; "00" öneki "+" olur.
 * Geçersizse null.
 */
export function normalizePhone(raw: string | null | undefined): string | null {
  const compact = (raw ?? "").trim().replace(/[\s()./-]/g, "");
  const withPlus = compact.startsWith("00") ? `+${compact.slice(2)}` : compact;
  return E164.test(withPlus) ? withPlus : null;
}

export function isValidPhone(raw: string | null | undefined): boolean {
  return normalizePhone(raw) !== null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(raw: string | null | undefined): boolean {
  const value = (raw ?? "").trim();
  return value.length <= 254 && EMAIL.test(value);
}

/** Kişi sayısı en az 1 ve villa kapasitesini aşamaz (kapasite tanımsızsa yalnız alt sınır). */
export function isValidGuestCount(guests: number, capacity: number | null | undefined): boolean {
  if (!Number.isInteger(guests) || guests < 1) return false;
  return typeof capacity === "number" && capacity > 0 ? guests <= capacity : true;
}
