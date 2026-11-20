import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { createServices } from "./bootstrap.ts";
import { loadEnv } from "./env.ts";
import { startMailWorker } from "./mail/worker.ts";

const env = loadEnv(process.env);
const { services, database, close } = await createServices(env, "villa-api");

const app = createApp({
  version: env.APP_VERSION,
  healthChecks: {
    database: database.ping,
    redis: async () => (await services.redis.ping()) === "PONG",
  },
  admin: services,
});

const mailWorker = env.MAIL_WORKER_ENABLED ? startMailWorker(services) : null;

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

/** Düzgün kapanış: yeni istek kabul etme, açık istekleri ve mail turunu bitir, bağlantıları kapat. */
let shuttingDown = false;
function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.warn(JSON.stringify({ level: "info", msg: "shutting down", signal }));
  server.close(async () => {
    await mailWorker?.stop();
    await close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
