import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { AdminServices } from "./http/context.ts";
import { receiveWebhook } from "./integrations/kiraligim/sync.ts";
import { kiraligimJob } from "./jobs/registry.ts";
import { runJob } from "./jobs/runner.ts";

/**
 * /webhooks/* — dış servislerin bildirimleri. Kimlik doğrulama yalnız imzayla (oturum/CSRF yok).
 * Kiraligim: imza + zaman damgası + olay tekrar koruması; gövde yalnız tetikleyicidir, veri imzalı API'den
 * aynı senkron yoluyla (iş kilidiyle) alınır. Yanıt hemen döner; senkron arka planda çalışır.
 */
export function createWebhookApi(
  services: AdminServices,
  options: { onTrigger?: (p: Promise<unknown>) => void } = {},
) {
  return new Hono()
    .use(
      bodyLimit({
        maxSize: 64 * 1024,
        onError: (c) => c.json({ error: "payload_too_large" }, 413),
      }),
    )
    .post("/kiraligim", async (c) => {
      const receipt = await receiveWebhook(services, {
        rawBody: await c.req.text(),
        headers: c.req.raw.headers,
      });
      if (receipt.status !== 204) return c.json({ error: receipt.error }, receipt.status);
      if (receipt.trigger && services.integrations.kiraligim) {
        const p = runJob(services, kiraligimJob).catch(() => undefined);
        options.onTrigger?.(p);
      }
      return c.body(null, 204);
    });
}
