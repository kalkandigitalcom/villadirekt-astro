/**
 * NESNE DEPOSU (Cloudflare R2, S3 uyumlu). İki ayrı kova:
 *   private → yüklenen ham dosyalar ve doğrulanmış orijinaller (herkese kapalı)
 *   public  → işlenmiş WebP görseller (CDN üzerinden sunulur)
 * Kullanıcının yüklediği, henüz doğrulanmamış hiçbir dosya herkese açık adresten sunulmaz.
 */
export type Bucket = "public" | "private";

export interface PresignedUpload {
  url: string;
  method: "PUT";
  /** İstemcinin isteğe aynen eklemesi gereken başlıklar (imzaya dahil). */
  headers: Record<string, string>;
  expiresAt: string;
}

export interface ObjectStorage {
  /**
   * Tarayıcı `presignPut` adresine doğrudan yükleyebilir mi? Bellek deposu (geliştirme sunucusunda) false:
   * `memory://` adresine tarayıcı istek atamaz; yükleme isteği anlaşılır bir hatayla reddedilir.
   */
  readonly browserUploads?: boolean;
  presignPut(
    bucket: Bucket,
    key: string,
    input: { contentType: string; contentLength: number; expiresInSeconds: number },
  ): Promise<PresignedUpload>;
  /** Nesneyi okur; yoksa null. `maxBytes` aşılırsa okumayı keser ve hata verir. */
  get(bucket: Bucket, key: string, maxBytes: number): Promise<Buffer | null>;
  put(bucket: Bucket, key: string, body: Buffer, contentType: string): Promise<void>;
  /** Yoksa da başarılı sayılır (idempotent). */
  delete(bucket: Bucket, key: string): Promise<void>;
  /** Herkese açık kovadaki nesnenin CDN adresi. */
  publicUrl(key: string): string;
}

export class ObjectTooLarge extends Error {
  override readonly name = "ObjectTooLarge";
}
