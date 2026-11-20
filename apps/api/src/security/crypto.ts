import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
} from "node:crypto";

/**
 * Uygulama seviyesinde şifreleme (AES-256-GCM): 2FA secret'ı, kimlik numarası, IBAN.
 * Biçim: [anahtar kimliği 1 bayt][iv 12][etiket 16][şifreli veri]. Anahtarlar yalnız ortam
 * değişkenindedir; veritabanı sızsa bile bu alanlar okunamaz.
 *
 * ANAHTAR DEĞİŞİMİ: yeni anahtar yeni kimlikle "geçerli" olur, eskiler "önceki" listesinde
 * kalır. Okuma her zaman verinin kendi anahtar kimliğiyle yapılır; yazma geçerli anahtarla.
 * `rotate-encryption-key` komutu eski anahtarla yazılmış kayıtları yeniden şifreler.
 * Prosedür: docs/sifreleme-anahtari.md
 */
export interface KeyEntry {
  id: number;
  key: Buffer;
}

const FINGERPRINT_LABEL = "villa:encryption-key-check:v1";

export class DataCipher {
  readonly #keys = new Map<number, Buffer>();
  readonly #current: Buffer;
  readonly currentKeyId: number;

  constructor(key: Buffer, options: { keyId?: number; previous?: readonly KeyEntry[] } = {}) {
    this.currentKeyId = options.keyId ?? 1;
    for (const entry of [{ id: this.currentKeyId, key }, ...(options.previous ?? [])]) {
      if (entry.key.length !== 32) throw new Error("Şifreleme anahtarı 32 bayt olmalı");
      if (!Number.isInteger(entry.id) || entry.id < 1 || entry.id > 255)
        throw new Error("Anahtar kimliği 1–255 olmalı");
      if (this.#keys.has(entry.id)) throw new Error(`Anahtar kimliği tekrarlanmış: ${entry.id}`);
      this.#keys.set(entry.id, entry.key);
    }
    this.#current = key;
  }

  get keyIds(): number[] {
    return [...this.#keys.keys()].sort((a, b) => a - b);
  }

  encrypt(plain: Buffer): Buffer {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.#current, iv);
    const body = Buffer.concat([cipher.update(plain), cipher.final()]);
    return Buffer.concat([Buffer.from([this.currentKeyId]), iv, cipher.getAuthTag(), body]);
  }

  decrypt(data: Buffer): Buffer {
    const key = data.length >= 29 ? this.#keys.get(data[0] ?? 0) : undefined;
    if (!key) throw new Error(`Şifreli veri için anahtar yok (kimlik ${data[0] ?? "?"})`);
    const decipher = createDecipheriv("aes-256-gcm", key, data.subarray(1, 13));
    decipher.setAuthTag(data.subarray(13, 29));
    return Buffer.concat([decipher.update(data.subarray(29)), decipher.final()]);
  }

  /** Veri geçerli anahtarla mı şifrelenmiş? (Değilse anahtar değişiminde yeniden şifrelenir.) */
  isCurrent(data: Buffer): boolean {
    return data[0] === this.currentKeyId;
  }

  static keyIdOf(data: Buffer): number | null {
    return data.length >= 29 ? (data[0] ?? null) : null;
  }

  /**
   * Anahtarın parmak izi: HMAC-SHA256(anahtar, sabit etiket). Anahtarı açığa çıkarmaz;
   * veritabanında saklanır ve açılışta "doğru anahtar mı" kontrolüne yarar.
   */
  fingerprint(keyId: number): string {
    const key = this.#keys.get(keyId);
    if (!key) throw new Error(`Anahtar yok: ${keyId}`);
    return createHmac("sha256", key).update(FINGERPRINT_LABEL).digest("hex");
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
