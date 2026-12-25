import { fileURLToPath } from "node:url";
import { createDatabase } from "@villa/db";
import { Redis } from "ioredis";
import type { Env } from "./env.ts";
import type { AdminServices } from "./http/context.ts";
import { createSafeHttp } from "./integrations/http.ts";
import { MemoryTransport, pausedTransport, resendTransport } from "./mail/transport.ts";
import { DataCipher } from "./security/crypto.ts";
import { verifyEncryptionKeys } from "./security/key-check.ts";
import { MemoryStorage } from "./storage/memory.ts";
import { LocalStorage } from "./storage/local.ts";
import { R2Storage } from "./storage/r2.ts";

/** Depo kökü/var/storage (bu dosyanın konumuna göre; çalışma klasöründen bağımsız). */
const DEFAULT_LOCAL_STORAGE_DIR = fileURLToPath(new URL("../../../var/storage", import.meta.url));

/** API sunucusu ve iş giriş noktası aynı servis kurulumunu kullanır. */
export async function createServices(env: Env, applicationName: string) {
  const database = createDatabase({
    url: env.DATABASE_URL,
    maxConnections: env.DATABASE_POOL_MAX,
    applicationName,
  });
  const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 2, enableOfflineQueue: false });
  redis.on("error", (err) =>
    console.error(JSON.stringify({ level: "error", msg: "redis error", error: err.message })),
  );
  const cipher = new DataCipher(Buffer.from(env.DATA_ENCRYPTION_KEY, "base64"), {
    keyId: env.DATA_ENCRYPTION_KEY_ID,
    previous: env.DATA_ENCRYPTION_PREVIOUS_KEYS,
  });
  // Yanlış anahtarla açılıp okunamayacak veri yazmaya başlamaz.
  await verifyEncryptionKeys(database.db, cipher);
  const required = (value: string | undefined, name: string) => {
    if (!value) throw new Error(`${name} tanımlı değil`);
    return value;
  };
  const storage =
    env.STORAGE_DRIVER === "memory"
      ? new MemoryStorage({ browserUploads: false })
      : env.STORAGE_DRIVER === "local"
        ? new LocalStorage({
            root: env.LOCAL_STORAGE_DIR ?? DEFAULT_LOCAL_STORAGE_DIR,
            // Admin aynı origin'den (`/api` → API) yükler: CORS gerekmez, oturum çerezi kapsamı değişmez.
            uploadBaseUrl: `${env.ADMIN_ORIGIN}/api/local-storage/upload`,
            // Site `/media/*` köprüsü açık kovayı aynı origin'den sunar: CSP gevşetilmez.
            publicBaseUrl: env.MEDIA_PUBLIC_BASE_URL ?? `${env.PUBLIC_SITE_ORIGIN ?? ""}/media`,
            secret: Buffer.from(env.DATA_ENCRYPTION_KEY, "base64"),
          })
        : new R2Storage({
            accountId: required(env.R2_ACCOUNT_ID, "R2_ACCOUNT_ID"),
            accessKeyId: required(env.R2_ACCESS_KEY_ID, "R2_ACCESS_KEY_ID"),
            secretAccessKey: required(env.R2_SECRET_ACCESS_KEY, "R2_SECRET_ACCESS_KEY"),
            publicBucket: required(env.R2_PUBLIC_BUCKET, "R2_PUBLIC_BUCKET"),
            privateBucket: required(env.R2_PRIVATE_BUCKET, "R2_PRIVATE_BUCKET"),
            publicBaseUrl: required(env.MEDIA_PUBLIC_BASE_URL, "MEDIA_PUBLIC_BASE_URL"),
          });
  const http = createSafeHttp({
    userAgent: `villa-platform/${env.APP_VERSION} (+${env.ADMIN_ORIGIN})`,
  });
  const mailer =
    env.MAIL_DRIVER === "memory"
      ? new MemoryTransport()
      : env.MAIL_DRIVER === "paused"
        ? pausedTransport()
        : resendTransport(http, required(env.RESEND_API_KEY, "RESEND_API_KEY"));
  const services: AdminServices = {
    db: database.db,
    redis,
    cipher,
    storage,
    adminOrigin: env.ADMIN_ORIGIN,
    trustProxy: env.TRUST_PROXY,
    totpIssuer: env.TOTP_ISSUER,
    now: () => new Date(),
    http,
    mailer,
    integrations: {
      publicSiteOrigin: env.PUBLIC_SITE_ORIGIN ?? null,
      publicApiOrigin: env.PUBLIC_API_ORIGIN ?? null,
      mapSatelliteKey: env.ARCGIS_API_KEY ?? null,
      geminiKey: env.GEMINI_API_KEY ?? null,
      driveKey: env.GOOGLE_DRIVE_API_KEY ?? null,
      mail: {
        from: env.MAIL_FROM ?? null,
        fromName: env.MAIL_FROM_NAME ?? null,
        adminNotifyTo: env.MAIL_ADMIN_NOTIFY_TO,
      },
    },
  };
  return {
    services,
    database,
    async close() {
      await database.close();
      redis.disconnect();
    },
  };
}
