import {
  applyLicenseCheck,
  normalizeKtbDocumentNumber,
  type LicenseCheckResult,
  type LicenseState,
} from "@villa/domain";
import {
  villaLicenseCheckRuns,
  villaLicenseChecks,
  villaLicenseStates,
  villas,
} from "@villa/db/schema";
import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { createHash } from "node:crypto";
import { single } from "../http/db.ts";
import { fetchKtbPage, parseKtbPage } from "../integrations/ktb.ts";
import type { JobDefinition, JobServices } from "./runner.ts";

/**
 * KTB BELGE KONTROLÜ. Tam tarama (haftalık iş) veya tek villa (admin).
 * - Aynı belge numarası bir taramada bir kez sorgulanır; sonuç o numaralı tüm villalara yazılır.
 * - İstekler arası bekleme (KTB'ye nazik): varsayılan 1,5 sn.
 * - 403/429/CAPTCHA → tarama hemen durur ("aborted"); art arda 3 yapısal hata → durur (sayfa değişmiş olabilir).
 *   İşlenmemiş villaların durumu DEĞİŞMEZ.
 * - Sonuç otomatik işlem yapmaz (villa pasife alınmaz); "inceleme gerekli" işaretlenir.
 */
const MAX_STRUCTURAL_IN_A_ROW = 3;

type Outcome = {
  status: LicenseCheckResult;
  reason: string | null;
  httpStatus: number | null;
  sha256: string | null;
};

export async function runLicenseChecks(
  services: JobServices,
  options: { villaIds?: string[]; startedByUserId?: string | null; delayMs?: number } = {},
) {
  const { db, http, now } = services;
  const delay = options.delayMs ?? 1500;
  const rows = await db
    .select({ id: villas.id, doc: villas.tourismDocumentNumber })
    .from(villas)
    .where(
      and(
        isNull(villas.deletedAt),
        isNotNull(villas.tourismDocumentNumber),
        options.villaIds ? inArray(villas.id, options.villaIds) : undefined,
      ),
    );
  if (!options.villaIds)
    // İş kilidi altında çalışılır: "running" kalmış eski tam tarama çökmüş bir süreçtendir.
    await db
      .update(villaLicenseCheckRuns)
      .set({ status: "aborted", abortReason: "stale", finishedAt: now() })
      .where(
        and(
          eq(villaLicenseCheckRuns.trigger, "full"),
          inArray(villaLicenseCheckRuns.status, ["queued", "running"]),
        ),
      );
  const run = single(
    await db
      .insert(villaLicenseCheckRuns)
      .values({
        trigger: options.villaIds ? "single" : "full",
        status: "running",
        startedByUserId: options.startedByUserId ?? null,
        totalDocuments: rows.length,
        startedAt: now(),
      })
      .returning(),
  );
  const byNumber = new Map<string, Outcome>();
  const counts = { VALID: 0, NOT_FOUND: 0, INVALID: 0, CHECK_FAILED: 0 };
  let structuralRow = 0;
  let abortReason: string | null = null;
  let processed = 0;
  for (const row of rows) {
    const raw = (row.doc ?? "").slice(0, 64);
    const normalized = normalizeKtbDocumentNumber(raw);
    let outcome: Outcome;
    if (!normalized.ok)
      outcome = {
        status: "CHECK_FAILED",
        reason: "unsupported_format",
        httpStatus: null,
        sha256: null,
      };
    else if (byNumber.has(normalized.value)) outcome = byNumber.get(normalized.value) as Outcome;
    else {
      if (byNumber.size > 0 && delay > 0) await new Promise((r) => setTimeout(r, delay));
      const page = await fetchKtbPage(http, normalized.value);
      if (!page.ok) {
        outcome = {
          status: "CHECK_FAILED",
          reason: page.reason,
          httpStatus: page.httpStatus,
          sha256: null,
        };
        if (page.stopRun) abortReason = page.reason;
        structuralRow = page.structural ? structuralRow + 1 : 0;
      } else {
        const parsed = parseKtbPage(page.body, normalized.value);
        outcome = {
          status: parsed.status,
          reason: parsed.reason,
          httpStatus: page.httpStatus,
          sha256: createHash("sha256").update(page.body).digest("hex"),
        };
        if (parsed.reason === "captcha") abortReason = "captcha";
        structuralRow = parsed.structural ? structuralRow + 1 : 0;
      }
      byNumber.set(normalized.value, outcome);
      if (structuralRow >= MAX_STRUCTURAL_IN_A_ROW) abortReason = abortReason ?? "html_changed";
    }
    if (abortReason) break;
    const checkedAt = now();
    await db.transaction(async (tx) => {
      const check = single(
        await tx
          .insert(villaLicenseChecks)
          .values({
            runId: run.id,
            villaId: row.id,
            documentNumberRaw: raw,
            documentNumberNormalized: normalized.ok ? normalized.value : null,
            resultStatus: outcome.status,
            reasonCode: outcome.reason,
            httpStatus: outcome.httpStatus,
            responseSha256: outcome.sha256,
            attemptCount: 1,
            claimedAt: checkedAt,
            checkedAt,
          })
          .returning(),
      );
      const [prevRow] = await tx
        .select()
        .from(villaLicenseStates)
        .where(eq(villaLicenseStates.villaId, row.id))
        .for("update");
      const prev: LicenseState | null = prevRow
        ? {
            documentNumberNormalized: prevRow.documentNumberNormalized,
            currentStatus: prevRow.currentStatus,
            previousStatus: prevRow.previousStatus,
            statusChangedAt: prevRow.statusChangedAt,
            firstValidAt: prevRow.firstValidAt,
            lastValidAt: prevRow.lastValidAt,
            lastCheckedAt: prevRow.lastCheckedAt,
            lastSuccessAt: prevRow.lastSuccessAt,
            lastResultStatus: prevRow.lastResultStatus,
            lastReasonCode: prevRow.lastReasonCode,
            consecutiveFailures: prevRow.consecutiveFailures,
            consecutiveNotFound: prevRow.consecutiveNotFound,
            consecutiveInvalid: prevRow.consecutiveInvalid,
            reviewState: prevRow.reviewState,
            reviewReason: prevRow.reviewReason,
          }
        : null;
      const { next, previousReliable } = applyLicenseCheck(prev, {
        documentNumber: normalized.ok ? normalized.value : null,
        result: outcome.status,
        reasonCode: outcome.reason,
        checkedAt,
      });
      await tx
        .update(villaLicenseChecks)
        .set({ previousStatus: previousReliable })
        .where(eq(villaLicenseChecks.id, check.id));
      const values = { ...next, lastCheckId: check.id, updatedAt: checkedAt };
      await tx
        .insert(villaLicenseStates)
        .values({ villaId: row.id, ...values })
        .onConflictDoUpdate({ target: villaLicenseStates.villaId, set: values });
    });
    counts[outcome.status] += 1;
    processed += 1;
  }
  await db
    .update(villaLicenseCheckRuns)
    .set({
      status: abortReason ? "aborted" : "completed",
      abortReason,
      processedDocuments: processed,
      validCount: counts.VALID,
      notFoundCount: counts.NOT_FOUND,
      invalidCount: counts.INVALID,
      checkFailedCount: counts.CHECK_FAILED,
      finishedAt: now(),
    })
    .where(eq(villaLicenseCheckRuns.id, run.id));
  if (abortReason)
    throw Object.assign(new Error("ktb_aborted"), { code: `ktb_aborted_${abortReason}` });
  return { runId: run.id, total: rows.length, processed, ...counts };
}

export const ktbJob: JobDefinition = {
  name: "ktb-license-check",
  description: "Villaların KTB turizm belgelerini kontrol eder",
  schedule: "30 2 * * 1",
  run: (services) => runLicenseChecks(services),
};
