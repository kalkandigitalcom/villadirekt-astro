import {
  ObjectTooLarge,
  type Bucket,
  type ObjectStorage,
  type PresignedUpload,
} from "./storage.ts";

/** Testler ve yerel geliştirme için bellek içi depo. İmzalı yükleme `simulateUpload` ile yapılır. */
export class MemoryStorage implements ObjectStorage {
  /** Testler `simulateUpload` ile yükler (true); geliştirme sunucusunda false (tarayıcı yükleyemez). */
  readonly browserUploads: boolean;
  constructor(options: { browserUploads?: boolean } = {}) {
    this.browserUploads = options.browserUploads ?? true;
  }

  readonly objects = new Map<string, { body: Buffer; contentType: string }>();
  readonly uploads = new Map<string, { contentType: string; contentLength: number }>();
  /** Hata senaryoları için: true ise silme başarısız olur. */
  failDeletes = false;

  #id = (bucket: Bucket, key: string) => `${bucket}:${key}`;

  async presignPut(
    bucket: Bucket,
    key: string,
    input: { contentType: string; contentLength: number; expiresInSeconds: number },
  ): Promise<PresignedUpload> {
    this.uploads.set(this.#id(bucket, key), input);
    return {
      url: `memory://${bucket}/${key}`,
      method: "PUT",
      headers: { "content-type": input.contentType },
      expiresAt: new Date(Date.now() + input.expiresInSeconds * 1000).toISOString(),
    };
  }

  /** İstemcinin imzalı bağlantıya yaptığı PUT. İmza koşulları (tip, boyut) burada da zorlanır. */
  simulateUpload(url: string, body: Buffer, contentType: string) {
    const match = /^memory:\/\/(public|private)\/(.+)$/.exec(url);
    if (!match) throw new Error("geçersiz bağlantı");
    const [, bucket, key] = match as unknown as [string, Bucket, string];
    const grant = this.uploads.get(this.#id(bucket, key));
    if (!grant || grant.contentType !== contentType || grant.contentLength !== body.length)
      throw new Error("İmza koşulları karşılanmadı");
    this.objects.set(this.#id(bucket, key), { body, contentType });
  }

  async get(bucket: Bucket, key: string, maxBytes: number) {
    const object = this.objects.get(this.#id(bucket, key));
    if (!object) return null;
    if (object.body.length > maxBytes) throw new ObjectTooLarge(`${object.body.length}`);
    return object.body;
  }

  async put(bucket: Bucket, key: string, body: Buffer, contentType: string) {
    this.objects.set(this.#id(bucket, key), { body, contentType });
  }

  async delete(bucket: Bucket, key: string) {
    if (this.failDeletes) throw new Error("depo erişilemez");
    this.objects.delete(this.#id(bucket, key));
  }

  publicUrl(key: string) {
    return `https://media.test/${key}`;
  }

  has(bucket: Bucket, key: string) {
    return this.objects.has(this.#id(bucket, key));
  }

  keys(bucket: Bucket) {
    return [...this.objects.keys()]
      .filter((k) => k.startsWith(`${bucket}:`))
      .map((k) => k.slice(bucket.length + 1));
  }
}
