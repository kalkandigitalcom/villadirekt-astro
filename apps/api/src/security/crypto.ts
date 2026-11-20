import { createCipheriv, createDecipheriv, createHash, randomBytes, randomInt } from "node:crypto";

/**
 * Uygulama seviyesinde şifreleme (AES-256-GCM): 2FA secret'ı, kimlik numarası, IBAN.
 * Biçim: [sürüm=1][iv 12][etiket 16][şifreli veri]. Anahtar yalnız ortam değişkenindedir;
 * veritabanı sızsa bile bu alanlar okunamaz. Sürüm baytı anahtar değişimine yer bırakır.
 */
const VERSION = 1;

export class DataCipher {
  readonly #key: Buffer;
  constructor(key: Buffer) {
    if (key.length !== 32) throw new Error("Şifreleme anahtarı 32 bayt olmalı");
    this.#key = key;
  }

  encrypt(plain: Buffer): Buffer {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.#key, iv);
    const body = Buffer.concat([cipher.update(plain), cipher.final()]);
    return Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), body]);
  }

  decrypt(data: Buffer): Buffer {
    if (data.length < 29 || data[0] !== VERSION) throw new Error("Desteklenmeyen şifreli veri");
    const decipher = createDecipheriv("aes-256-gcm", this.#key, data.subarray(1, 13));
    decipher.setAuthTag(data.subarray(13, 29));
    return Buffer.concat([decipher.update(data.subarray(29)), decipher.final()]);
  }
}

/** URL'de taşınabilir rastgele token (256 bit). */
export function randomToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Token'lar veritabanında yalnız bu hash ile saklanır. */
export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const RECOVERY_CODE_COUNT = 10;

/** Kurtarma kodu: `XXXXX-XXXXX` (≈50 bit). Karışabilecek karakterler (0/O, 1/I) yok. */
export function generateRecoveryCode(): string {
  let out = "";
  for (let i = 0; i < 10; i++) out += RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)];
  return `${out.slice(0, 5)}-${out.slice(5)}`;
}

export function normalizeRecoveryCode(input: string): string {
  return input.replace(/[\s-]/g, "").toUpperCase();
}
