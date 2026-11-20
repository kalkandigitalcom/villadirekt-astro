import { createServices } from "./bootstrap.ts";
import { loadEnv } from "./env.ts";
import { findJob, JOBS } from "./jobs/registry.ts";
import { runJob } from "./jobs/runner.ts";

/**
 * ZAMANLANMIŞ İŞ GİRİŞ NOKTASI (ADR 0007): `node dist/jobs.js <iş>` — Coolify Scheduled Tasks çağırır.
 * HTTP'ye açık değildir. Çıkış kodu: 0 başarılı/atlandı, 1 başarısız, 2 kullanım hatası.
 *   node dist/jobs.js list     → işler ve önerilen zamanlamalar
 */
const name = process.argv[2];
if (!name || name === "list") {
  for (const j of JOBS)
    console.log(`${j.name.padEnd(26)} ${j.schedule.padEnd(16)} ${j.description}`);
  process.exit(name ? 0 : 2);
}
const job = findJob(name);
if (!job) {
  console.error(`Bilinmeyen iş: ${name}`);
  process.exit(2);
}
const env = loadEnv(process.env);
const { services, close } = await createServices(env, `villa-job-${job.name}`);
const outcome = await runJob(services, job);
console.log(
  JSON.stringify({
    level: outcome.status === "failed" ? "error" : "info",
    job: job.name,
    ...outcome,
  }),
);
await close();
process.exit(outcome.status === "failed" ? 1 : 0);
