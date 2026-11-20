import { pullChanges } from "../integrations/kiraligim/sync.ts";
import { processOutbox } from "../mail/outbox.ts";
import { expireRequestsJob } from "./expire-requests.ts";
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

export const kiraligimJob: JobDefinition = {
  name: "kiraligim-sync",
  description: "Kiraligim değişiklik akışını uygular (webhook kaçarsa yedek yol)",
  schedule: "*/5 * * * *",
  run: async (services) =>
    services.integrations.kiraligim ? pullChanges(services) : { skipped: "not_configured" },
};

/** Tüm zamanlanmış işler. Coolify Scheduled Tasks: `node dist/jobs.js <ad>`. */
export const JOBS: readonly JobDefinition[] = [
  expireRequestsJob,
  mailJob,
  icalSyncJob,
  kiraligimJob,
  tcmbJob,
  shortGapsJob,
  ktbJob,
  cleanupJob,
];

export function findJob(name: string): JobDefinition | undefined {
  return JOBS.find((j) => j.name === name);
}
