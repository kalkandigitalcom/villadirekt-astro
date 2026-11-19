import { Hono } from "hono";
import type { HealthResponse } from "@villa/contracts";

export type HealthCheck = () => Promise<boolean>;

/**
 * /health/live  → süreç ayakta mı (bağımlılıklara bakmaz; orchestrator yeniden başlatma kararı için)
 * /health/ready → bağımlılıklar (veritabanı vb.) hazır mı (trafik verme kararı için)
 */
export function healthRoutes(version: string, checks: Record<string, HealthCheck>) {
  return new Hono()
    .get("/live", (c) => c.json({ status: "ok" as const }))
    .get("/ready", async (c) => {
      const entries = await Promise.all(
        Object.entries(checks).map(async ([name, check]) => {
          const ok = await check().catch(() => false);
          return [name, ok ? "ok" : "fail"] as const;
        }),
      );
      const results = Object.fromEntries(entries);
      const healthy = entries.every(([, status]) => status === "ok");
      const response: HealthResponse = {
        status: healthy ? "ok" : "degraded",
        version,
        checks: results,
      };
      return c.json(response, healthy ? 200 : 503);
    });
}
