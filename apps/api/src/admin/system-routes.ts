import { maskEmail } from "@villa/domain";
import {
  externalCalendarSources,
  jobRuns,
  mailOutbox,
  villaLicenseCheckRuns,
  villaLicenseStates,
  villas,
} from "@villa/db/schema";
import { count, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { audit } from "../http/audit.ts";
import { AppError } from "../http/errors.ts";
import { parseBody, parseQuery, uuidParam } from "../http/validate.ts";
import {
  connectVilla,
  deleteWebhook,
  disconnectVilla,
  kiraligimClient,
  kiraligimErrorCode,
  kiraligimStatus,
  registerWebhook,
  rotateWebhookSecret,
  snapshotConnection,
} from "../integrations/kiraligim/sync.ts";
import { syncIcalSource } from "../jobs/ical-sync.ts";
import { runLicenseChecks } from "../jobs/ktb.ts";
import { findJob, JOBS, kiraligimJob } from "../jobs/registry.ts";
import { runJob } from "../jobs/runner.ts";
import { MAX_ATTEMPTS } from "../mail/outbox.ts";
import { access, AdminRouter } from "./router.ts";
import { villaOr404 } from "./villas-routes.ts";

/**
 * SİSTEM VE ENTEGRASYON UÇLARI.
 * - İş durumu, iş geçmişi, mail kuyruğu: `system.view`. Elle iş başlatma, mail yeniden deneme, entegrasyon
 *   yapılandırma: `integrations.update` (kritik izin). Kiraligim/KTB durumu: `integrations.view`.
 * - Elle başlatılan iş zamanlanmış işle aynı kilidi kullanır (aynı anda iki kopya çalışmaz) ve denetlenir.
 * - Dış servis hataları yalnız kısa kodla döner (anahtar, URL sorgusu, gövde sızmaz).
 */
const integrationError = (service: string, err: unknown) =>
  new AppError("CONFLICT", `${service} işlemi başarısız (${kiraligimErrorCode(err)}).`);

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

  r.on("GET", "/kiraligim", access.permission("integrations.view"), async (c) => {
    const services = c.get("services");
    return c.json({
      configured: services.integrations.kiraligim !== null,
      ...(await kiraligimStatus(services.db)),
    });
  });

  r.on("GET", "/kiraligim/properties", access.permission("integrations.update"), async (c) => {
    try {
      return c.json({ items: await kiraligimClient(c.get("services")).properties() });
    } catch (err) {
      throw integrationError("Kiraligim", err);
    }
  });

  r.on("POST", "/kiraligim/connections", access.permission("integrations.update"), async (c) => {
    const services = c.get("services");
    const input = await parseBody(
      c,
      z.object({
        propertyId: z.uuid(),
        propertyName: z.string().trim().max(200).nullable().default(null),
        villaId: z.uuid(),
      }),
    );
    let result;
    try {
      result = await connectVilla(services, input);
    } catch (err) {
      throw integrationError("Kiraligim bağlama", err);
    }
    await audit(services.db, c, {
      action: "integration.kiraligim.connect",
      actorId: c.get("auth").userId,
      entityType: "villas",
      entityId: input.villaId,
      after: {
        connectionId: result.connectionId,
        propertyId: input.propertyId,
        busyRanges: result.busy,
      },
    });
    return c.json(result, 201);
  });

  r.on(
    "DELETE",
    "/kiraligim/connections/:id",
    access.permission("integrations.update"),
    async (c) => {
      const services = c.get("services");
      const id = uuidParam(c, "id");
      try {
        await disconnectVilla(services, id);
      } catch (err) {
        throw integrationError("Kiraligim bağlantı kesme", err);
      }
      await audit(services.db, c, {
        action: "integration.kiraligim.disconnect",
        actorId: c.get("auth").userId,
        entityType: "kiraligim_connections",
        entityId: id,
      });
      return c.body(null, 204);
    },
  );

  r.on(
    "POST",
    "/kiraligim/connections/:id/snapshot",
    access.permission("integrations.update"),
    async (c) => {
      try {
        return c.json({
          busyRanges: await snapshotConnection(c.get("services"), uuidParam(c, "id")),
        });
      } catch (err) {
        throw integrationError("Kiraligim snapshot", err);
      }
    },
  );

  for (const [path, method, action, fn] of [
    ["/kiraligim/webhook", "POST", "integration.kiraligim.webhook_register", registerWebhook],
    [
      "/kiraligim/webhook/rotate",
      "POST",
      "integration.kiraligim.webhook_rotate",
      rotateWebhookSecret,
    ],
    ["/kiraligim/webhook", "DELETE", "integration.kiraligim.webhook_delete", deleteWebhook],
  ] as const)
    r.on(method, path, access.permission("integrations.update"), async (c) => {
      const services = c.get("services");
      try {
        await fn(services);
      } catch (err) {
        throw integrationError("Kiraligim webhook", err);
      }
      await audit(services.db, c, {
        action,
        actorId: c.get("auth").userId,
        entityType: "integrations",
        entityId: "kiraligim",
      });
      return c.json(await kiraligimStatus(services.db));
    });

  r.on("POST", "/kiraligim/sync", access.permission("integrations.update"), async (c) => {
    const outcome = await runJob(c.get("services"), kiraligimJob);
    return c.json(outcome, outcome.status === "failed" ? 409 : 200);
  });

  r.on("GET", "/ktb", access.permission("integrations.view"), async (c) => {
    const { db } = c.get("services");
    const states = await db
      .select({
        villaId: villaLicenseStates.villaId,
        realTitle: villas.realTitle,
        documentNumber: villas.tourismDocumentNumber,
        state: villaLicenseStates,
      })
      .from(villaLicenseStates)
      .innerJoin(villas, eq(villas.id, villaLicenseStates.villaId))
      .orderBy(desc(sql`${villaLicenseStates.reviewState} = 'needs_review'`), villas.realTitle);
    const runs = await db
      .select()
      .from(villaLicenseCheckRuns)
      .orderBy(desc(villaLicenseCheckRuns.createdAt))
      .limit(10);
    return c.json({
      states: states.map((s) => ({
        ...s.state,
        realTitle: s.realTitle,
        documentNumber: s.documentNumber,
      })),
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
    } catch (err) {
      throw integrationError("KTB kontrolü", err);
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
    return c.json(state ?? { villaId, currentStatus: "UNCHECKED" });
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
    if (source.kind !== "ical")
      throw new AppError("CONFLICT", "Kiraligim takvimi entegrasyon ekranından yönetilir.");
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
