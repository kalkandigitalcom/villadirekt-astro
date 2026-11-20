import { jobRuns } from "@villa/db/schema";
import { eq } from "drizzle-orm";
import type { AdminServices } from "../http/context.ts";
import { single } from "../http/db.ts";

/**
 * ZAMANLANMIŞ İŞ ÇALIŞTIRICISI (ADR 0007).
 *
 * - Aynı işin ikinci kopyası çalışmaz: ayrılmış bir veritabanı bağlantısında oturum düzeyinde advisory
 *   lock (`pg_try_advisory_lock`) alınır; kilit alınamazsa iş "atlandı" döner (hata değil).
 *   Süreç çökerse bağlantı kapanır ve kilit kendiliğinden bırakılır.
 * - Her çalışma `job_runs`'a yazılır: başlangıç, bitiş, durum, özet, hata kodu (sır/kişisel veri yok).
 * - İşlerin kendisi idempotent yazılır: aynı iş iki kez çalışsa sonuç değişmez.
 */
export type JobServices = AdminServices;

export interface JobDefinition {
  name: string;
  description: string;
  /** Coolify Scheduled Task için önerilen cron (UTC). */
  schedule: string;
  run(services: JobServices): Promise<Record<string, unknown>>;
}

export type JobOutcome =
  | { status: "skipped"; reason: "already_running" }
  | { status: "succeeded"; runId: string; summary: Record<string, unknown> }
  | { status: "failed"; runId: string; error: string };

/** Hata → kısa kod (mesajlar sır/kişisel veri içerebilir; DB'ye yalnız kod yazılır). */
export function errorCode(err: unknown): string {
  if (err && typeof err === "object" && "code" in err && typeof err.code === "string")
    return String(err.code).slice(0, 64);
  if (err instanceof Error && /^[a-z0-9_]{1,64}$/.test(err.message)) return err.message;
  return "error";
}

export async function runJob(services: JobServices, job: JobDefinition): Promise<JobOutcome> {
  const { db } = services;
  const reserved = await db.$client.reserve();
  try {
    const [lock] = await reserved<{ ok: boolean }[]>`
      SELECT pg_try_advisory_lock(hashtextextended(${`job:${job.name}`}, 0)) AS ok`;
    if (!lock?.ok) return { status: "skipped", reason: "already_running" };
    try {
      const run = single(
        await db.insert(jobRuns).values({ job: job.name, startedAt: services.now() }).returning(),
      );
      try {
        const summary = await job.run(services);
        await db
          .update(jobRuns)
          .set({ status: "succeeded", finishedAt: services.now(), summary })
          .where(eq(jobRuns.id, run.id));
        return { status: "succeeded", runId: run.id, summary };
      } catch (err) {
        const error = errorCode(err);
        await db
          .update(jobRuns)
          .set({ status: "failed", finishedAt: services.now(), error })
          .where(eq(jobRuns.id, run.id));
        return { status: "failed", runId: run.id, error };
      }
    } finally {
      await reserved`SELECT pg_advisory_unlock(hashtextextended(${`job:${job.name}`}, 0))`;
    }
  } finally {
    reserved.release();
  }
}
