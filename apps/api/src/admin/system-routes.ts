import { maskEmail, normalizeKtbDocumentNumber } from "@villa/domain";
import {
  externalCalendarSources,
  jobRuns,
  mailOutbox,
  villaLicenseCheckRuns,
  villaLicenseStates,
  villas,
} from "@villa/db/schema";
import { count, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../http/audit.ts";
import { AppError } from "../http/errors.ts";
import { parseQuery, uuidParam } from "../http/validate.ts";
import { ktbUrl } from "../integrations/ktb.ts";
import { syncIcalSource } from "../jobs/ical-sync.ts";
import { runLicenseChecks } from "../jobs/ktb.ts";
import { findJob, JOBS } from "../jobs/registry.ts";
import { runJob } from "../jobs/runner.ts";
import { MAX_ATTEMPTS } from "../mail/outbox.ts";
import { access, AdminRouter } from "./router.ts";
import { villaOr404 } from "./villas-routes.ts";

/**
 * SİSTEM VE ENTEGRASYON UÇLARI.
 * - İş durumu, iş geçmişi, mail kuyruğu: `system.view`. Elle iş başlatma, mail yeniden deneme, entegrasyon
 *   yapılandırma: `integrations.update` (kritik izin). KTB durumu: `integrations.view`.
 * - Elle başlatılan iş zamanlanmış işle aynı kilidi kullanır (aynı anda iki kopya çalışmaz) ve denetlenir.
 * - Dış servis hataları yalnız kısa kodla döner (anahtar, URL sorgusu, gövde sızmaz).
 */
export function systemRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/system");

  r.on("GET", "/jobs", access.permission("system.view"), async (c) => {
    const { db } = c.get("services");
    const last = await db.execute(sql`
      SELECT DISTINCT ON (job) job, status, started_at, finished_at, error, summary
        FROM job_runs ORDER BY job, started_at DESC`);
    const byJob = new Map((last as unknown as { job: string }[]).map((row) => [row.job, row]));
    return c.json({
      items: JOBS.map((j) => ({
        name: j.name,
        description: j.description,
        schedule: j.schedule,
        lastRun: byJob.get(j.name) ?? null,
      })),
    });
  });

  r.on("GET", "/jobs/runs", access.permission("system.view"), async (c) => {
    const { db } = c.get("services");
    const q = parseQuery(
      c,
      z.object({
        job: z.string().max(64).optional(),
        limit: z.coerce.number().int().min(1).max(200).default(50),
      }),
    );
    const rows = await db
      .select()
      .from(jobRuns)
      .where(q.job ? eq(jobRuns.job, q.job) : undefined)
      .orderBy(desc(jobRuns.startedAt))
      .limit(q.limit);
    return c.json({ items: rows });
  });

  /** İşi hemen başlatır (arka planda); kilitliyse "zaten çalışıyor" döner. */
  r.on("POST", "/jobs/:name/run", access.permission("integrations.update"), async (c) => {
    const services = c.get("services");
    const job = findJob(c.req.param("name") ?? "");
    if (!job) throw new AppError("NOT_FOUND", "İş bulunamadı.");
    await audit(services.db, c, {
      action: "job.run_manual",
      actorId: c.get("auth").userId,
      entityType: "jobs",
      entityId: job.name,
    });
    void runJob(services, job).catch(() => undefined);
    return c.json({ started: true, job: job.name }, 202);
  });

  r.on("GET", "/mail", access.permission("system.view"), async (c) => {
    const { db } = c.get("services");
    const pii = c.get("auth").authz.permissions.has("guests.view_pii");
    const counts = await db
      .select({ status: mailOutbox.status, n: count() })
      .from(mailOutbox)
      .groupBy(mailOutbox.status);
    const failed = await db
      .select({
        id: mailOutbox.id,
        template: mailOutbox.template,
        toEmail: mailOutbox.toEmail,
        attempts: mailOutbox.attempts,
        lastError: mailOutbox.lastError,
        nextAttemptAt: mailOutbox.nextAttemptAt,
        createdAt: mailOutbox.createdAt,
      })
      .from(mailOutbox)
      .where(eq(mailOutbox.status, "failed"))
      .orderBy(desc(mailOutbox.createdAt))
      .limit(100);
    return c.json({
      /** Gönderici henüz bağlı değil: e-postalar sırada bekler. */
      paused: c.get("services").mailer.name === "paused",
      counts: Object.fromEntries(counts.map((x) => [x.status, x.n])),
      failed: failed.map((f) => ({
        ...f,
        toEmail: pii ? f.toEmail : maskEmail(f.toEmail),
        permanent: f.attempts >= MAX_ATTEMPTS,
      })),
    });
  });

  /** Kalıcı hatalı maili yeniden kuyruğa alır. Bağlantı içeren (davet/sıfırlama) maillerin yükü silinmiştir: yeni bağlantı üretilmeli. */
  r.on("POST", "/mail/:id/retry", access.permission("integrations.update"), async (c) => {
    const { db, now } = c.get("services");
    const id = uuidParam(c, "id");
    const [row] = await db.select().from(mailOutbox).where(eq(mailOutbox.id, id));
    if (!row) throw new AppError("NOT_FOUND", "Mail bulunamadı.");
    if (row.status !== "failed")
      throw new AppError("CONFLICT", "Yalnız başarısız mail yeniden denenebilir.");
    if (
      (row.template === "auth.invite" || row.template === "auth.password_reset") &&
      Object.keys(row.payload as object).length === 0
    )
      throw new AppError(
        "CONFLICT",
        "Bu mailin bağlantısı güvenlik için silindi; kullanıcıya yeni bağlantı gönderin.",
      );
    await db
      .update(mailOutbox)
      .set({ status: "pending", attempts: 0, nextAttemptAt: now(), lastError: null })
      .where(eq(mailOutbox.id, id));
    await audit(db, c, {
      action: "mail.retry",
      actorId: c.get("auth").userId,
      entityType: "mail_outbox",
      entityId: id,
      after: { template: row.template },
    });
    return c.json({ ok: true });
  });

  return r;
}

export function integrationRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/integrations");

  /**
   * Turizm belgeleri: belge numarası olmayanlar dahil bütün villalar. Numara son kontrolden sonra değiştiyse
   * eski numaranın sonucu gösterilmez ("kontrol edilmedi" sayılır).
   */
  r.on("GET", "/ktb", access.permission("integrations.view"), async (c) => {
    const { db, storage } = c.get("services");
    const rows = await db
      .select({
        villaId: villas.id,
        realTitle: villas.realTitle,
        title: sql<
          string | null
        >`(SELECT t.title FROM villa_translations t WHERE t.villa_id = "villas"."id" ORDER BY (t.locale = 'tr') DESC, t.locale LIMIT 1)`,
        isActive: villas.isActive,
        documentNumber: villas.tourismDocumentNumber,
        coverVariants: sql<
          { width: number; key: string }[] | null
        >`(SELECT i.variants FROM villa_images i WHERE i.villa_id = "villas"."id" AND i.is_cover)`,
        state: villaLicenseStates,
      })
      .from(villas)
      .leftJoin(villaLicenseStates, eq(villas.id, villaLicenseStates.villaId))
      .where(isNull(villas.deletedAt))
      .orderBy(sql`lower(coalesce(${villas.realTitle}, ''))`, villas.id);
    const runs = await db
      .select()
      .from(villaLicenseCheckRuns)
      .where(eq(villaLicenseCheckRuns.trigger, "full"))
      .orderBy(desc(villaLicenseCheckRuns.createdAt))
      .limit(10);
    return c.json({
      villas: rows.map(({ coverVariants, state, realTitle, title, documentNumber, ...v }) => {
        const doc = normalizeKtbDocumentNumber(documentNumber);
        const value = doc.ok ? doc.value : null;
        const fresh = state && state.documentNumberNormalized === value ? state : null;
        const thumb = coverVariants?.find((x) => x.width <= 400) ?? coverVariants?.at(-1);
        return {
          ...v,
          name: realTitle ?? title,
          documentNumber: documentNumber?.trim() || null,
          /** Numara bakanlığın yazım biçimine uyuyor mu (ör. 07-1234). */
          readable: doc.ok,
          lookupUrl: value ? ktbUrl(value) : null,
          coverUrl: thumb ? storage.publicUrl(thumb.key) : null,
          status: fresh?.currentStatus ?? "UNCHECKED",
          reviewReason: fresh?.reviewReason ?? null,
          statusChangedAt: fresh?.statusChangedAt ?? null,
          lastCheckedAt: fresh?.lastCheckedAt ?? null,
          /** Son deneme sonuç vermedi (bakanlık sitesi yanıt vermedi vb.); durum eski kontrole aittir. */
          lastFailed: fresh?.lastResultStatus === "CHECK_FAILED",
        };
      }),
      runs,
    });
  });

  r.on("POST", "/ktb/villas/:id/check", access.permission("integrations.update"), async (c) => {
    const services = c.get("services");
    const villaId = uuidParam(c, "id");
    await villaOr404(services.db, villaId);
    try {
      await runLicenseChecks(services, {
        villaIds: [villaId],
        startedByUserId: c.get("auth").userId,
        delayMs: 0,
      });
    } catch {
      throw new AppError(
        "CONFLICT",
        "Bakanlığın sitesi şu an sorguya izin vermiyor. Biraz sonra yeniden deneyin.",
      );
    }
    const [state] = await services.db
      .select()
      .from(villaLicenseStates)
      .where(eq(villaLicenseStates.villaId, villaId));
    await audit(services.db, c, {
      action: "integration.ktb.check",
      actorId: c.get("auth").userId,
      entityType: "villas",
      entityId: villaId,
      after: { status: state?.currentStatus ?? "UNCHECKED" },
    });
    return c.json(state ?? { villaId, currentStatus: "UNCHECKED", lastResultStatus: null });
  });

  return r;
}

/** iCal kaynağını hemen senkronize et (takvim yetkisi). */
export function calendarSyncRoutes(): AdminRouter {
  const r = new AdminRouter("/admin/v1/calendar");
  r.on("POST", "/sources/:sourceId/sync", access.permission("availability.update"), async (c) => {
    const services = c.get("services");
    const sourceId = uuidParam(c, "sourceId");
    const [source] = await services.db
      .select()
      .from(externalCalendarSources)
      .where(eq(externalCalendarSources.id, sourceId));
    if (!source) throw new AppError("NOT_FOUND", "Harici takvim bulunamadı.");
    if (!source.isActive) throw new AppError("CONFLICT", "Kapalı takvim senkronize edilemez.");
    const result = await syncIcalSource(services, sourceId);
    await audit(services.db, c, {
      action: "calendar.source.sync",
      actorId: c.get("auth").userId,
      entityType: "villas",
      entityId: source.villaId,
      after: result,
    });
    if (!result.ok)
      throw new AppError(
        "CONFLICT",
        `Takvim alınamadı (${result.error}). Mevcut kayıtlar değiştirilmedi.`,
      );
    return c.json(result);
  });
  return r;
}
