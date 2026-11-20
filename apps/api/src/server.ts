import { serve } from "@hono/node-server";
import { createDatabase } from "@villa/db";
import { Redis } from "ioredis";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";
import { DataCipher } from "./security/crypto.ts";
import { verifyEncryptionKeys } from "./security/key-check.ts";
import { MemoryStorage } from "./storage/memory.ts";
import { R2Storage } from "./storage/r2.ts";

const env = loadEnv(process.env);

const database = createDatabase({
  url: env.DATABASE_URL,
  maxConnections: env.DATABASE_POOL_MAX,
  applicationName: "villa-api",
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

function required(value: string | undefined, name: string): string {
  if (!value) throw new Error(`${name} tanımlı değil`);
  return value;
}

const storage =
  env.STORAGE_DRIVER === "memory"
    ? new MemoryStorage()
    : new R2Storage({
        accountId: required(env.R2_ACCOUNT_ID, "R2_ACCOUNT_ID"),
        accessKeyId: required(env.R2_ACCESS_KEY_ID, "R2_ACCESS_KEY_ID"),
        secretAccessKey: required(env.R2_SECRET_ACCESS_KEY, "R2_SECRET_ACCESS_KEY"),
        publicBucket: required(env.R2_PUBLIC_BUCKET, "R2_PUBLIC_BUCKET"),
        privateBucket: required(env.R2_PRIVATE_BUCKET, "R2_PRIVATE_BUCKET"),
        publicBaseUrl: required(env.MEDIA_PUBLIC_BASE_URL, "MEDIA_PUBLIC_BASE_URL"),
      });

const app = createApp({
  version: env.APP_VERSION,
  healthChecks: {
    database: database.ping,
    redis: async () => (await redis.ping()) === "PONG",
  },
  admin: {
    db: database.db,
    redis,
    cipher,
    storage,
    adminOrigin: env.ADMIN_ORIGIN,
    trustProxy: env.TRUST_PROXY,
    totpIssuer: env.TOTP_ISSUER,
    now: () => new Date(),
  },
});

const server = serve({ fetch: app.fetch, hostname: env.HOST, port: env.PORT }, (info) => {
  console.warn(
    JSON.stringify({
      level: "info",
      msg: "api started",
      port: info.port,
      version: env.APP_VERSION,
    }),
  );
});

/** Düzgün kapanış: yeni istek kabul etme, açık istekleri bitir, bağlantıları kapat. */
let shuttingDown = false;
function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.warn(JSON.stringify({ level: "info", msg: "shutting down", signal }));
  server.close(async () => {
    await database.close();
    redis.disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
