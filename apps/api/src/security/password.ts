import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

/**
 * ŞİFRE SAKLAMA — scrypt (Node yerleşik; yerel/native bağımlılık yok).
 * Parametreler OWASP önerisi: N=2^15, r=8, p=3 (≈32 MiB bellek, tek hash ~100 ms).
 * Biçim kendini tanımlar: `$scrypt$ln=15,r=8,p=3$<tuz>$<hash>`; parametreler ileride
 * artırılırsa eski hash'ler girişte otomatik yükseltilir (`needsRehash`).
 */
const CURRENT = { ln: 15, r: 8, p: 3 } as const;
const KEY_LENGTH = 32;
const SALT_LENGTH = 16;

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

interface Params {
  ln: number;
  r: number;
  p: number;
}

function derive(password: string, salt: Buffer, params: Params): Promise<Buffer> {
  const N = 2 ** params.ln;
  const options: ScryptOptions = { N, r: params.r, p: params.p, maxmem: 256 * N * params.r };
  return new Promise((resolve, reject) => {
    scrypt(password.normalize("NFKC"), salt, KEY_LENGTH, options, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

function parse(stored: string): { params: Params; salt: Buffer; hash: Buffer } | null {
  const match =
    /^\$scrypt\$ln=(\d{1,2}),r=(\d{1,2}),p=(\d{1,2})\$([A-Za-z0-9_-]+)\$([A-Za-z0-9_-]+)$/.exec(
      stored,
    );
  if (!match) return null;
  const [, ln, r, p, salt, hash] = match as unknown as [
    string,
    string,
    string,
    string,
    string,
    string,
  ];
  const params = { ln: Number(ln), r: Number(r), p: Number(p) };
  if (params.ln < 14 || params.ln > 20) return null;
  return { params, salt: Buffer.from(salt, "base64url"), hash: Buffer.from(hash, "base64url") };
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const key = await derive(password, salt, CURRENT);
  return `$scrypt$ln=${CURRENT.ln},r=${CURRENT.r},p=${CURRENT.p}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

/** Sabit sürede karşılaştırır. Bozuk/bilinmeyen biçim her zaman `false`. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parse(stored);
  if (!parsed) return false;
  const key = await derive(password, parsed.salt, parsed.params);
  return key.length === parsed.hash.length && timingSafeEqual(key, parsed.hash);
}

export function needsRehash(stored: string): boolean {
  const parsed = parse(stored);
  return (
    !parsed ||
    parsed.params.ln !== CURRENT.ln ||
    parsed.params.r !== CURRENT.r ||
    parsed.params.p !== CURRENT.p
  );
}

let dummy: Promise<string> | undefined;
/**
 * Olmayan kullanıcı için de aynı süre harcanır: yanıt süresinden e-postanın kayıtlı olup
 * olmadığı anlaşılamaz.
 */
export async function burnPasswordCheck(password: string): Promise<false> {
  dummy ??= hashPassword(randomBytes(16).toString("hex"));
  await verifyPassword(password, await dummy);
  return false;
}

/* ───────────── Şifre politikası ───────────── */

const COMMON = new Set([
  "123456789012",
  "password1234",
  "qwertyuiop12",
  "111111111111",
  "123123123123",
  "aaaaaaaaaaaa",
  "abcdefghijkl",
  "abc123abc123",
  "iloveyou1234",
  "sifre1234567",
  "parola123456",
  "admin1234567",
  "welcome12345",
  "letmein12345",
  "passw0rd1234",
  "1q2w3e4r5t6y",
  "qwerty123456",
  "villa1234567",
]);

export type PasswordIssue = "TOO_SHORT" | "TOO_LONG" | "COMMON" | "CONTAINS_EMAIL" | "REPETITIVE";

/**
 * Uzunluk esas alınır (NIST 800-63B): en az 12 karakter, karakter sınıfı zorunluluğu yok.
 * Yaygın şifreler, tek karakter tekrarı ve e-postanın kendisini içeren şifreler reddedilir.
 */
export function checkPasswordPolicy(password: string, context: { email: string }): PasswordIssue[] {
  const issues: PasswordIssue[] = [];
  const length = [...password].length;
  if (length < PASSWORD_MIN_LENGTH) issues.push("TOO_SHORT");
  if (length > PASSWORD_MAX_LENGTH) issues.push("TOO_LONG");
  const lower = password.toLocaleLowerCase("tr");
  if (COMMON.has(lower)) issues.push("COMMON");
  if (/^(.)\1+$/u.test(password) || new Set(password).size < 4) issues.push("REPETITIVE");
  const local = context.email.split("@")[0]?.toLocaleLowerCase("tr") ?? "";
  if (local.length >= 4 && lower.includes(local)) issues.push("CONTAINS_EMAIL");
  return issues;
}

export const PASSWORD_ISSUE_MESSAGES: Record<PasswordIssue, string> = {
  TOO_SHORT: `Şifre en az ${PASSWORD_MIN_LENGTH} karakter olmalı.`,
  TOO_LONG: `Şifre en fazla ${PASSWORD_MAX_LENGTH} karakter olabilir.`,
  COMMON: "Bu şifre çok yaygın; başka bir şifre seçin.",
  CONTAINS_EMAIL: "Şifre e-posta adresinizi içermemeli.",
  REPETITIVE: "Şifre yeterince çeşitli değil.",
};
