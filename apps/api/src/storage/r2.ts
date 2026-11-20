import { AwsClient } from "aws4fetch";
import {
  ObjectTooLarge,
  type Bucket,
  type ObjectStorage,
  type PresignedUpload,
} from "./storage.ts";

export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicBucket: string;
  privateBucket: string;
  /** CDN adresi, ör. https://media.alanadi.com */
  publicBaseUrl: string;
}

const encodeKey = (key: string) => key.split("/").map(encodeURIComponent).join("/");

/** R2 istemcisi (S3 API + SigV4 imzası). Erişim anahtarı yalnız ortam değişkenindedir. */
export class R2Storage implements ObjectStorage {
  readonly #client: AwsClient;
  readonly #config: R2Config;

  constructor(config: R2Config) {
    this.#config = config;
    this.#client = new AwsClient({
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
      service: "s3",
      region: "auto",
    });
  }

  url(bucket: Bucket, key: string): string {
    const name = bucket === "public" ? this.#config.publicBucket : this.#config.privateBucket;
    return `https://${this.#config.accountId}.r2.cloudflarestorage.com/${name}/${encodeKey(key)}`;
  }

  async presignPut(
    bucket: Bucket,
    key: string,
    input: { contentType: string; contentLength: number; expiresInSeconds: number },
  ): Promise<PresignedUpload> {
    const url = new URL(this.url(bucket, key));
    url.searchParams.set("X-Amz-Expires", String(input.expiresInSeconds));
    const headers = {
      "content-type": input.contentType,
      "content-length": String(input.contentLength),
    };
    // İçerik tipi ve boyut imzaya dahildir: istemci başka tipte veya boyutta dosya yükleyemez.
    const signed = await this.#client.sign(new Request(url, { method: "PUT", headers }), {
      aws: { signQuery: true, allHeaders: true },
    });
    return {
      url: signed.url,
      method: "PUT",
      headers: { "content-type": input.contentType },
      expiresAt: new Date(Date.now() + input.expiresInSeconds * 1000).toISOString(),
    };
  }

  async get(bucket: Bucket, key: string, maxBytes: number): Promise<Buffer | null> {
    const res = await this.#client.fetch(this.url(bucket, key));
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`R2 GET ${res.status}`);
    const declared = Number(res.headers.get("content-length") ?? "0");
    if (declared > maxBytes) {
      await res.body?.cancel();
      throw new ObjectTooLarge(`${declared} > ${maxBytes}`);
    }
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of res.body ?? []) {
      total += chunk.length;
      if (total > maxBytes) throw new ObjectTooLarge(`>${maxBytes}`);
      chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }

  async put(bucket: Bucket, key: string, body: Buffer, contentType: string): Promise<void> {
    const res = await this.#client.fetch(this.url(bucket, key), {
      method: "PUT",
      body,
      headers: {
        "content-type": contentType,
        // Görsel adresleri içerikle birlikte değişir (yeni kimlik): uzun süre önbelleklenebilir.
        "cache-control": "public, max-age=31536000, immutable",
      },
    });
    if (!res.ok) throw new Error(`R2 PUT ${res.status}`);
  }

  async delete(bucket: Bucket, key: string): Promise<void> {
    const res = await this.#client.fetch(this.url(bucket, key), { method: "DELETE" });
    if (!res.ok && res.status !== 404) throw new Error(`R2 DELETE ${res.status}`);
  }

  publicUrl(key: string): string {
    return `${this.#config.publicBaseUrl.replace(/\/$/, "")}/${encodeKey(key)}`;
  }
}
