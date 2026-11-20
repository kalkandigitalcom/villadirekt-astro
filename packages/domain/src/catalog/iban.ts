/**
 * IBAN (ISO 13616): biçim + mod-97 kontrolü. Türkiye IBAN'ı 26 karakterdir.
 * Mülk sahibi ödemelerinde yanlış IBAN para kaybıdır; kaydetmeden önce doğrulanır.
 */
const LENGTHS: Readonly<Record<string, number>> = {
  TR: 26,
  DE: 22,
  GB: 22,
  NL: 18,
  FR: 27,
  CH: 21,
  AT: 20,
};

export function normalizeIban(raw: string): string {
  return raw.replace(/[\s-]/g, "").toUpperCase();
}

export function isValidIban(raw: string): boolean {
  const iban = normalizeIban(raw);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const expected = LENGTHS[iban.slice(0, 2)];
  if (expected !== undefined && iban.length !== expected) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const ch of rearranged) {
    const digits = /\d/.test(ch) ? ch : String(ch.charCodeAt(0) - 55);
    for (const d of digits) remainder = (remainder * 10 + Number(d)) % 97;
  }
  return remainder === 1;
}

/** Görüntüleme: ülke kodu ve son 4 hane açık (TR** **** … 1234). */
export function maskIban(raw: string): string {
  const iban = normalizeIban(raw);
  return `${iban.slice(0, 2)}** **** **** ${iban.slice(-4)}`;
}

/** Okunabilir gruplama: TR12 0006 1005 … */
export function formatIban(raw: string): string {
  return normalizeIban(raw)
    .replace(/(.{4})/g, "$1 ")
    .trim();
}
