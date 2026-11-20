import type { AdminServices } from "../http/context.ts";
import { processOutbox } from "./outbox.ts";

/**
 * API sürecindeki mail gönderici döngüsü: her 10 sn'de bir kuyruğu boşaltır. Birden çok API kopyası
 * güvenle çalışır (satırlar SKIP LOCKED ile paylaşılır). Hata döngüyü durdurmaz; yalnız kod loglanır.
 */
export function startMailWorker(services: AdminServices, intervalMs = 10_000) {
  let running: Promise<void> | null = null;
  let stopped = false;
  const tick = async () => {
    try {
      for (let i = 0; i < 10 && !stopped; i++) {
        const r = await processOutbox(services, { batch: 20 });
        if (r.claimed > 0)
          console.warn(JSON.stringify({ level: "info", msg: "mail outbox", ...r }));
        if (r.claimed < 20) break;
      }
    } catch (err) {
      console.error(
        JSON.stringify({
          level: "error",
          msg: "mail outbox error",
          error: err instanceof Error ? err.name : "error",
        }),
      );
    }
  };
  const timer = setInterval(() => {
    if (!running && !stopped) running = tick().finally(() => (running = null));
  }, intervalMs);
  timer.unref();
  return {
    async stop() {
      stopped = true;
      clearInterval(timer);
      await running;
    },
  };
}
