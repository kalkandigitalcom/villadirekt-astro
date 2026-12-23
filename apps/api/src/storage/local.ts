import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import {
  ObjectTooLarge,
  type Bucket,
  type ObjectStorage,
  type PresignedUpload,
} from "./storage.ts";

/**
 * YEREL DOSYA DEPOSU — yalnız geliştirme (`STORAGE_DRIVER=local`; üretimde açılış reddedilir, bkz. env.ts).
 *
 * R2 ile aynı sözleşme ve güvenlik modeli:
 * - İki ayrı kök klasör: `private/` (ham yüklemeler, orijinaller — HİÇBİR adresten sunulmaz) ve `public/`
 *   (işlenmiş WebP; `/local-storage/public/*` ve site `/media/*` köprüsünden).
 * - Tarayıcı yüklemesi kısa ömürlü İMZALI adrese PUT ile yapılır: imza kova + anahtar + içerik tipi + boyut +
 *   son geçerlilik zamanını bağlar (HMAC-SHA256; anahtar veri şifreleme anahtarından HKDF ile türetilir).
 *   Yükleme yalnız kapalı kovaya yazabilir.
 * - Anahtarlar sunucu üretir; yine de klasör dışına çıkan (`..`, mutlak yol) anahtar reddedilir.
 * - Dosyalar kalıcıdır (API yeniden başlasa da kalır). İçerik tipi yan dosyada (`.meta.json`) tutulur.
 */
export interface LocalStorageConfig {
  /** Kök klasör (mutlak). */
  root: string;
  /** Tarayıcının PUT yapacağı adresin tabanı, ör. http://localhost:5173/api/local-storage/upload */
  uploadBaseUrl: string;
  /** Açık kovanın herkese açık adres tabanı, ör. http://localhost:4321/media */
  publicBaseUrl: string;
  /** İmza anahtarı türetilecek gizli değer (veri şifreleme anahtarı). Verilmezse süreç başına rastgele. */
  secret?: Buffer;
}

interface UploadGrant {
  b: Bucket;
  k: string;
  t: string;
  n: number;
  e: number;
}

const KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;

export class InvalidUpload extends Error {
  override readonly name = "InvalidUpload";
}

const b64url = (b: Buffer) => b.toString("base64url");

export class LocalStorage implements ObjectStorage {
  readonly browserUploads = true;
  readonly #root: string;
  readonly #signingKey: Buffer;

  constructor(private readonly config: LocalStorageConfig) {
    this.#root = resolve(config.root);
    this.#signingKey = Buffer.from(
      hkdfSync(
        "sha256",
        config.secret ?? randomBytes(32),
        Buffer.alloc(0),
        "villa/local-storage/upload/v1",
        32,
      ),
    );
  }

  /** Anahtar → dosya yolu; kök klasör dışına çıkış veya biçimsiz anahtar reddedilir. */
  #path(bucket: Bucket, key: string): string {
    if (!KEY_RE.test(key) || key.split("/").some((p) => p === "." || p === ".."))
      throw new InvalidUpload("Geçersiz nesne anahtarı");
    const base = join(this.#root, bucket);
    const full = resolve(base, key);
    if (!full.startsWith(base + sep)) throw new InvalidUpload("Geçersiz nesne anahtarı");
    return full;
  }

  #sign(payload: string): string {
    return b64url(createHmac("sha256", this.#signingKey).update(payload).digest());
  }

  async presignPut(
    bucket: Bucket,
    key: string,
    input: { contentType: string; contentLength: number; expiresInSeconds: number },
  ): Promise<PresignedUpload> {
    this.#path(bucket, key); // anahtar doğrulaması
    const expiresAt = new Date(Date.now() + input.expiresInSeconds * 1000);
    const grant: UploadGrant = {
      b: bucket,
      k: key,
      t: input.contentType,
      n: input.contentLength,
      e: Math.floor(expiresAt.getTime() / 1000),
    };
    const payload = b64url(Buffer.from(JSON.stringify(grant)));
    return {
      url: `${this.config.uploadBaseUrl.replace(/\/$/, "")}/${payload}.${this.#sign(payload)}`,
      method: "PUT",
      headers: { "content-type": input.contentType },
      expiresAt: expiresAt.toISOString(),
    };
  }

  /** İmzalı yükleme belirtecini doğrular; geçerliyse izin verilen kova/anahtar/tip/boyutu döner. */
  verifyUpload(token: string, now = new Date()): UploadGrant {
    const [payload, signature] = token.split(".");
    if (!payload || !signature) throw new InvalidUpload("Geçersiz yükleme bağlantısı");
    const expected = Buffer.from(this.#sign(payload));
    const given = Buffer.from(signature);
    if (expected.length !== given.length || !timingSafeEqual(expected, given))
      throw new InvalidUpload("Geçersiz yükleme bağlantısı");
    let grant: UploadGrant;
    try {
      grant = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as UploadGrant;
    } catch {
      throw new InvalidUpload("Geçersiz yükleme bağlantısı");
    }
    if (grant.e * 1000 < now.getTime())
      throw new InvalidUpload("Yükleme bağlantısının süresi doldu");
    // Tarayıcı yalnız kapalı kovaya (doğrulanmamış ham dosya) yükleyebilir.
    if (grant.b !== "private") throw new InvalidUpload("Geçersiz yükleme bağlantısı");
    this.#path(grant.b, grant.k);
    return grant;
  }

  /** İmzalı PUT: tip ve boyut imzadakiyle birebir aynı olmalı (R2'deki imza koşulları gibi). */
  async acceptUpload(
    token: string,
    contentType: string | undefined,
    body: Buffer,
    now = new Date(),
  ) {
    const grant = this.verifyUpload(token, now);
    if (contentType !== grant.t) throw new InvalidUpload("İçerik tipi imzayla uyuşmuyor");
    if (body.length !== grant.n) throw new InvalidUpload("Dosya boyutu imzayla uyuşmuyor");
    await this.put(grant.b, grant.k, body, grant.t);
  }

  async get(bucket: Bucket, key: string, maxBytes: number): Promise<Buffer | null> {
    const file = this.#path(bucket, key);
    let size: number;
    try {
      size = (await stat(file)).size;
    } catch {
      return null;
    }
    if (size > maxBytes) throw new ObjectTooLarge(`${size}`);
    return readFile(file);
  }

  /** Açık kovadan okuma (site köprüsü); içerik tipiyle. Kapalı kova için yöntem yoktur. */
  async readPublic(
    key: string,
    maxBytes: number,
  ): Promise<{ body: Buffer; contentType: string } | null> {
    // Yardımcı dosyalar (içerik tipi, yarım yazım) nesne değildir; sunulmaz.
    if (key.endsWith(".meta.json") || key.endsWith(".tmp")) return null;
    const body = await this.get("public", key, maxBytes);
    if (!body) return null;
    let contentType = "application/octet-stream";
    try {
      const meta = JSON.parse(await readFile(`${this.#path("public", key)}.meta.json`, "utf8")) as {
        contentType?: string;
      };
      if (meta.contentType) contentType = meta.contentType;
    } catch {
      // meta yoksa güvenli varsayılan; nosniff ile tarayıcı tahmin etmez
    }
    return { body, contentType };
  }

  async put(bucket: Bucket, key: string, body: Buffer, contentType: string): Promise<void> {
    const file = this.#path(bucket, key);
    await mkdir(dirname(file), { recursive: true });
    const tmp = `${file}.${randomBytes(6).toString("hex")}.tmp`;
    await writeFile(`${file}.meta.json`, JSON.stringify({ contentType }));
    await writeFile(tmp, body);
    await rename(tmp, file); // yarım dosya okunmasın
  }

  async delete(bucket: Bucket, key: string): Promise<void> {
    const file = this.#path(bucket, key);
    await rm(file, { force: true });
    await rm(`${file}.meta.json`, { force: true });
  }

  publicUrl(key: string): string {
    return `${this.config.publicBaseUrl.replace(/\/$/, "")}/${key.split("/").map(encodeURIComponent).join("/")}`;
  }
}
