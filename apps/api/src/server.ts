import { serve } from "@hono/node-server";
import { createDatabase } from "@villa/db";
import { Redis } from "ioredis";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";
import { DataCipher } from "./security/crypto.ts";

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

const app = createApp({
  version: env.APP_VERSION,
  healthChecks: {
    database: database.ping,
    redis: async () => (await redis.ping()) === "PONG",
  },
  admin: {
    db: database.db,
    redis,
    cipher: new DataCipher(Buffer.from(env.DATA_ENCRYPTION_KEY, "base64")),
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
