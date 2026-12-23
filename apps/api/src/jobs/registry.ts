import { processOutbox } from "../mail/outbox.ts";
import { icalSyncJob } from "./ical-sync.ts";
import { ktbJob } from "./ktb.ts";
import { cleanupJob, shortGapsJob } from "./maintenance.ts";
import type { JobDefinition } from "./runner.ts";
import { tcmbJob } from "./tcmb.ts";

export const mailJob: JobDefinition = {
  name: "mail-send",
  description: "Mail kuyruğunu gönderir (API süreci de sürekli gönderir; bu iş yedek yoldur)",
  schedule: "*/5 * * * *",
  run: async (services) => {
    const total = { claimed: 0, sent: 0, retried: 0, failedPermanently: 0 };
    for (let i = 0; i < 20; i++) {
      const r = await processOutbox(services, { batch: 50 });
      total.claimed += r.claimed;
      total.sent += r.sent;
      total.retried += r.retried;
      total.failedPermanently += r.failedPermanently;
      if (r.claimed < 50) break;
    }
    return total;
  },
};

/** Tüm zamanlanmış işler. Coolify Scheduled Tasks: `node dist/jobs.js <ad>`. */
export const JOBS: readonly JobDefinition[] = [
  mailJob,
  icalSyncJob,
  tcmbJob,
  shortGapsJob,
  ktbJob,
  cleanupJob,
];

export function findJob(name: string): JobDefinition | undefined {
  return JOBS.find((j) => j.name === name);
}
