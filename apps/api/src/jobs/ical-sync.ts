import { isPastExternalEvent } from "@villa/domain";
import { externalCalendarEvents, externalCalendarSources, villas } from "@villa/db/schema";
import { and, eq, inArray, isNull, lt, notInArray, sql } from "drizzle-orm";
import { bumpCache } from "../http/cache.ts";
import { HttpError } from "../integrations/http.ts";
import { IcalParseError, parseIcal } from "../integrations/ical.ts";
import { lockCalendars, today } from "../reservations/service.ts";
import { errorCode, type JobDefinition, type JobServices } from "./runner.ts";

/**
 * iCAL SENKRONU (kaynak başına bir transaction).
 *
 * - Feed SSRF korumalı istemciyle alınır (≤ 5 MB, 20 sn, ≤ 3 yönlendirme, yalnız https).
 * - HATA GÜVENLİ: indirme/ayrıştırma hatasında olaylara DOKUNULMAZ (geçici kanal hatası takvimi açmaz);
 *   kaynağa yalnız hata kodu ve zaman yazılır.
 * - Görülen olay eklenir/güncellenir; elle kapatılan olay kapalı kalır. Bu senkronda görülmeyen olay pasifleşir
 *   (silinmez, denetlenebilir). Bitmiş (çıkışı bugünden önce) olaylar alınmaz ve kaynaktan silinir.
 * - Aynı UID aynı villada başka kaynağa aitse atlanır (iki kanal birbirinin kaydını ezmez).
 * - Kiraligim kaynakları bu işte değil, kendi senkronundadır.
 */
export const ICAL_LIMITS = { maxBytes: 5 * 1024 * 1024, timeoutMs: 20_000, maxRedirects: 3 };

export interface SourceSyncResult {
  sourceId: string;
  ok: boolean;
  error?: string;
  upserted?: number;
  deactivated?: number;
  deletedPast?: number;
  skipped?: number;
}

export async function syncIcalSource(
  services: JobServices,
  sourceId: string,
): Promise<SourceSyncResult> {
  const { db, http, now } = services;
  const [source] = await db
    .select()
    .from(externalCalendarSources)
    .where(eq(externalCalendarSources.id, sourceId));
  if (!source || source.kind !== "ical" || !source.icalUrl)
    return { sourceId, ok: false, error: "not_ical" };
  const fail = async (error: string) => {
    await db
      .update(externalCalendarSources)
      .set({ lastSyncedAt: now(), lastError: error })
      .where(eq(externalCalendarSources.id, sourceId));
    return { sourceId, ok: false, error };
  };
  let events;
  try {
    const res = await http(source.icalUrl, {
      headers: { accept: "text/calendar, text/plain;q=0.9, */*;q=0.1" },
      ...ICAL_LIMITS,
    });
    if (res.status !== 200) return fail(`http_${res.status}`);
    const parsed = parseIcal(res.text());
    events = parsed;
  } catch (err) {
    if (err instanceof HttpError || err instanceof IcalParseError) return fail(err.code);
    return fail(errorCode(err));
  }
  const day = today(now());
  const current = events.events.filter(
    (e) => !isPastExternalEvent({ start: e.start, end: e.end }, day),
  );
  const result = await db.transaction(async (tx) => {
    await lockCalendars(tx, source.villaId);
    const [fresh] = await tx
      .select()
      .from(externalCalendarSources)
      .where(eq(externalCalendarSources.id, sourceId))
      .for("update");
    if (!fresh) return null;
    const uids = current.map((e) => e.uid);
    const existing = uids.length
      ? await tx
          .select()
          .from(externalCalendarEvents)
          .where(
            and(
              eq(externalCalendarEvents.villaId, source.villaId),
              inArray(externalCalendarEvents.externalUid, uids),
            ),
          )
      : [];
    const byUid = new Map(existing.map((e) => [e.externalUid, e]));
    let upserted = 0;
    let skipped = events.skipped;
    for (const e of current) {
      const period = `[${e.start},${e.end})`;
      const prev = byUid.get(e.uid);
      if (prev && prev.sourceId !== sourceId) {
        skipped += 1;
        continue;
      }
      if (prev) {
        await tx
          .update(externalCalendarEvents)
          .set({
            period,
            summary: e.summary,
            lastSeenAt: now(),
            isActive: fresh.isActive && !prev.manuallyDeactivated,
          })
          .where(eq(externalCalendarEvents.id, prev.id));
      } else {
        await tx.insert(externalCalendarEvents).values({
          sourceId,
          villaId: source.villaId,
          externalUid: e.uid,
          period,
          summary: e.summary,
          isActive: fresh.isActive,
          lastSeenAt: now(),
        });
      }
      upserted += 1;
    }
    const seenUids = current.map((e) => e.uid);
    const deactivated = await tx
      .update(externalCalendarEvents)
      .set({ isActive: false })
      .where(
        and(
          eq(externalCalendarEvents.sourceId, sourceId),
          eq(externalCalendarEvents.isActive, true),
          seenUids.length ? notInArray(externalCalendarEvents.externalUid, seenUids) : undefined,
        ),
      )
      .returning({ id: externalCalendarEvents.id });
    const deletedPast = await tx
      .delete(externalCalendarEvents)
      .where(
        and(
          eq(externalCalendarEvents.sourceId, sourceId),
          lt(sql`upper(${externalCalendarEvents.period})`, day),
        ),
      )
      .returning({ id: externalCalendarEvents.id });
    await tx
      .update(externalCalendarSources)
      .set({ lastSyncedAt: now(), lastSuccessAt: now(), lastError: null, lastEventCount: upserted })
      .where(eq(externalCalendarSources.id, sourceId));
    return { upserted, deactivated: deactivated.length, deletedPast: deletedPast.length, skipped };
  });
  if (!result) return { sourceId, ok: false, error: "source_deleted" };
  await bumpCache(services.redis, `villa:${source.villaId}`);
  return { sourceId, ok: true, ...result };
}

export async function syncAllIcal(services: JobServices) {
  const sources = await services.db
    .select({ id: externalCalendarSources.id })
    .from(externalCalendarSources)
    .innerJoin(villas, eq(villas.id, externalCalendarSources.villaId))
    .where(
      and(
        eq(externalCalendarSources.kind, "ical"),
        eq(externalCalendarSources.isActive, true),
        isNull(villas.deletedAt),
      ),
    );
  const results: SourceSyncResult[] = [];
  for (const s of sources) {
    try {
      results.push(await syncIcalSource(services, s.id));
    } catch (err) {
      results.push({ sourceId: s.id, ok: false, error: errorCode(err) });
    }
  }
  return {
    sources: results.length,
    succeeded: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).map((r) => ({ sourceId: r.sourceId, error: r.error })),
  };
}

export const icalSyncJob: JobDefinition = {
  name: "ical-sync",
  description: "Harici iCal takvimlerini senkronize eder",
  schedule: "0 */2 * * *",
  run: syncAllIcal,
};
