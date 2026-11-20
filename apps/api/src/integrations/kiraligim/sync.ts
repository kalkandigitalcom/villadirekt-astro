import {
  externalCalendarEvents,
  externalCalendarSources,
  kiraligimConnections,
  kiraligimSettings,
  kiraligimWebhookEvents,
  villas,
} from "@villa/db/schema";
import { and, eq, inArray, isNull, notInArray } from "drizzle-orm";
import type { Database } from "@villa/db";
import { bumpCache } from "../../http/cache.ts";
import type { AdminServices } from "../../http/context.ts";
import type { Tx } from "../../http/db.ts";
import { lockCalendars } from "../../reservations/service.ts";
import { createKiraligimClient, KiraligimApiError, type KiraligimClient } from "./client.ts";
import { applyChange, externalUidFor, normalizeRanges } from "./ranges.ts";
import type { BusyRange, KiraligimAccountChange } from "./types.ts";
import { verifyWebhook } from "./webhook.ts";

/**
 * KİRALIGIM SENKRONU (eski eklentinin yeni mimariye taşınmış hâli; davranış aynı).
 *
 * - Doluluk yalnız `external_calendar_*` tablolarına (kind = 'kiraligim') yazılır; rezervasyonlara yazılmaz.
 * - Bağlama: önce hesap cursor'ı, sonra snapshot (arada değişiklik kaçmaz).
 * - Değişiklik akışı: her sayfa ve yeni cursor TEK transaction'da; kesinti sonrası aynı sayfa yeniden
 *   uygulanır, sonuç değişmez. Başka süreç cursor'ı ilerlettiyse sayfa uygulanmaz.
 * - 410 cursor süresi doldu → yeni cursor + bütün güncel bağlantılara snapshot.
 * - Duraklatılan bağlantının dolulukları korunur; kesilen/izni kaldırılanın dolulukları kalkar, kaynak pasifleşir.
 * - Webhook yalnız tetikleyicidir; veri her zaman imzalı API'den aynı yolla alınır.
 * - Webhook sırrı veritabanında uygulama anahtarıyla şifreli (ayrı anahtar yok; anahtar değişimine dahil).
 */
type Services = Pick<AdminServices, "db" | "redis" | "cipher" | "now" | "http" | "integrations">;

export class KiraligimNotConfigured extends Error {
  readonly code = "not_configured";
  constructor() {
    super("kiraligim_not_configured");
  }
}

export function kiraligimClient(services: Services): KiraligimClient {
  const cfg = services.integrations.kiraligim;
  if (!cfg) throw new KiraligimNotConfigured();
  return createKiraligimClient({ base: cfg.base, apiKey: cfg.apiKey, http: services.http });
}

export function kiraligimErrorCode(err: unknown): string {
  if (err instanceof KiraligimApiError) return err.code.slice(0, 64);
  if (err && typeof err === "object" && "code" in err && typeof err.code === "string")
    return err.code.slice(0, 64);
  if (err instanceof Error && /^[a-z_]{1,64}$/.test(err.message)) return err.message;
  return "error";
}

/* ───────── Depo ───────── */

async function settings(db: Database | Tx) {
  await db.insert(kiraligimSettings).values({ id: 1 }).onConflictDoNothing();
  const [row] = await db.select().from(kiraligimSettings).where(eq(kiraligimSettings.id, 1));
  if (!row) throw new Error("settings_missing");
  return row;
}

async function updateSettings(
  db: Database | Tx,
  values: Partial<typeof kiraligimSettings.$inferInsert>,
) {
  await db.insert(kiraligimSettings).values({ id: 1 }).onConflictDoNothing();
  await db
    .update(kiraligimSettings)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(kiraligimSettings.id, 1));
}

async function readBusy(tx: Tx, sourceId: string): Promise<BusyRange[]> {
  const rows = await tx
    .select({ period: externalCalendarEvents.period })
    .from(externalCalendarEvents)
    .where(eq(externalCalendarEvents.sourceId, sourceId));
  return rows.map((r) => {
    const m = /^\[(\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})\)$/.exec(r.period);
    return { start_date: m?.[1] ?? "", end_date: m?.[2] ?? "" };
  });
}

/** Kaynağın dolulukları verilen kümeyle değiştirilir (fark uygulanır; aynı küme → değişiklik yok). */
async function replaceBusy(
  tx: Tx,
  sourceId: string,
  villaId: string,
  ranges: readonly BusyRange[],
  now: Date,
) {
  const wanted = normalizeRanges(ranges);
  const uids = wanted.map(externalUidFor);
  await lockCalendars(tx, villaId);
  await tx
    .delete(externalCalendarEvents)
    .where(
      and(
        eq(externalCalendarEvents.sourceId, sourceId),
        uids.length ? notInArray(externalCalendarEvents.externalUid, uids) : undefined,
      ),
    );
  for (const r of wanted)
    await tx
      .insert(externalCalendarEvents)
      .values({
        sourceId,
        villaId,
        externalUid: externalUidFor(r),
        period: `[${r.start_date},${r.end_date})`,
        summary: "Kiraligim",
        isActive: true,
        lastSeenAt: now,
      })
      .onConflictDoUpdate({
        target: [externalCalendarEvents.villaId, externalCalendarEvents.externalUid],
        set: { lastSeenAt: now, isActive: true, manuallyDeactivated: false },
      });
  return wanted.length;
}

async function clearSource(tx: Tx, sourceId: string) {
  await tx.delete(externalCalendarEvents).where(eq(externalCalendarEvents.sourceId, sourceId));
  await tx
    .update(externalCalendarSources)
    .set({ isActive: false })
    .where(eq(externalCalendarSources.id, sourceId));
}

async function lockConnection(tx: Tx, id: string) {
  const [row] = await tx
    .select()
    .from(kiraligimConnections)
    .where(eq(kiraligimConnections.id, id))
    .for("update");
  return row ?? null;
}

const currentStatuses = ["active", "paused"] as const;

/* ───────── Bağlama ve snapshot ───────── */

export async function ensureAccountCursor(services: Services, client: KiraligimClient) {
  const s = await settings(services.db);
  if (s.accountCursor) return;
  const page = await client.accountChanges(null, 1);
  await updateSettings(services.db, {
    accountCursor: page.next_cursor,
    cursorUpdatedAt: services.now(),
  });
}

export async function connectVilla(
  services: Services,
  input: { propertyId: string; propertyName: string | null; villaId: string },
): Promise<{ connectionId: string; busy: number }> {
  const client = kiraligimClient(services);
  const [villa] = await services.db
    .select({ id: villas.id })
    .from(villas)
    .where(and(eq(villas.id, input.villaId), isNull(villas.deletedAt)));
  if (!villa) throw Object.assign(new Error("villa_not_found"), { code: "villa_not_found" });
  const remote = await client.connect(input.propertyId, input.villaId);
  if (remote.external_property_id !== input.villaId) {
    await client.disconnect(remote.id).catch(() => undefined);
    throw Object.assign(new Error("external_id_mismatch"), { code: "external_id_mismatch" });
  }
  try {
    await services.db.transaction(async (tx) => {
      let [source] = await tx
        .select()
        .from(externalCalendarSources)
        .where(
          and(
            eq(externalCalendarSources.villaId, input.villaId),
            eq(externalCalendarSources.kind, "kiraligim"),
          ),
        );
      if (!source)
        [source] = await tx
          .insert(externalCalendarSources)
          .values({ villaId: input.villaId, name: "Kiraligim", kind: "kiraligim", isActive: true })
          .returning();
      else
        await tx
          .update(externalCalendarSources)
          .set({ isActive: true })
          .where(eq(externalCalendarSources.id, source.id));
      if (!source) throw new Error("source_missing");
      await tx.insert(kiraligimConnections).values({
        id: remote.id,
        villaId: input.villaId,
        sourceId: source.id,
        propertyId: remote.property_id,
        propertyName: input.propertyName,
        status: "active",
      });
    });
  } catch (err) {
    // Yerel kayıt başarısızsa uzak bağlantı da kapatılır (yarım eşleşme kalmaz).
    await client.disconnect(remote.id).catch(() => undefined);
    throw err;
  }
  await ensureAccountCursor(services, client);
  const busy = await snapshotConnection(services, remote.id, client);
  return { connectionId: remote.id, busy };
}

export async function snapshotConnection(
  services: Services,
  connectionId: string,
  client = kiraligimClient(services),
) {
  let snap;
  try {
    snap = await client.snapshot(connectionId);
  } catch (err) {
    if (err instanceof KiraligimApiError && err.status === 404) {
      const st = await refreshConnectionStatus(services, connectionId, client);
      throw Object.assign(new Error("snapshot_unavailable"), {
        code: st === "active" ? "not_found" : `connection_${st}`,
      });
    }
    await services.db
      .update(kiraligimConnections)
      .set({ lastErrorCode: kiraligimErrorCode(err) })
      .where(eq(kiraligimConnections.id, connectionId));
    throw err;
  }
  const result = await services.db.transaction(async (tx) => {
    const row = await lockConnection(tx, connectionId);
    if (!row || !(currentStatuses as readonly string[]).includes(row.status))
      throw Object.assign(new Error("connection_not_current"), { code: "connection_not_current" });
    const n = await replaceBusy(tx, row.sourceId, row.villaId, snap.busy_dates, services.now());
    await tx
      .update(kiraligimConnections)
      .set({
        status: "active",
        snapshotAt: services.now(),
        windowFrom: snap.from,
        windowTo: snap.to,
        lastErrorCode: null,
      })
      .where(eq(kiraligimConnections.id, connectionId));
    return { n, villaId: row.villaId };
  });
  await bumpCache(services.redis, `villa:${result.villaId}`);
  return result.n;
}

export async function refreshConnectionStatus(
  services: Services,
  connectionId: string,
  client = kiraligimClient(services),
) {
  let status: "active" | "paused" | "disconnected" | "revoked" | "not_found";
  try {
    status = (await client.connection(connectionId)).status;
  } catch (err) {
    if (err instanceof KiraligimApiError && err.status === 404) status = "not_found";
    else throw err;
  }
  if (status === "active" || status === "paused") {
    await services.db
      .update(kiraligimConnections)
      .set({ status, lastErrorCode: null })
      .where(eq(kiraligimConnections.id, connectionId));
    return status;
  }
  await services.db.transaction(async (tx) => {
    const row = await lockConnection(tx, connectionId);
    if (!row) return;
    await clearSource(tx, row.sourceId);
    await tx
      .update(kiraligimConnections)
      .set({ status: "disconnected", lastErrorCode: status })
      .where(eq(kiraligimConnections.id, connectionId));
  });
  return status;
}

export async function disconnectVilla(services: Services, connectionId: string) {
  const client = kiraligimClient(services);
  try {
    await client.disconnect(connectionId);
  } catch (err) {
    if (!(err instanceof KiraligimApiError && err.status === 404)) throw err;
  }
  let villaId: string | null = null;
  await services.db.transaction(async (tx) => {
    const row = await lockConnection(tx, connectionId);
    if (!row) return;
    villaId = row.villaId;
    await clearSource(tx, row.sourceId);
    await tx
      .update(kiraligimConnections)
      .set({ status: "disconnected" })
      .where(eq(kiraligimConnections.id, connectionId));
  });
  if (villaId) await bumpCache(services.redis, `villa:${villaId}`);
}

/* ───────── Hesap geneli değişiklik akışı ───────── */

const MAX_PAGES = 50;

async function applyPage(
  services: Services,
  expectedCursor: string | null,
  changes: readonly KiraligimAccountChange[],
  nextCursor: string,
) {
  const touched = new Set<string>();
  const result = await services.db.transaction(async (tx) => {
    const [cur] = await tx
      .select({ cursor: kiraligimSettings.accountCursor })
      .from(kiraligimSettings)
      .where(eq(kiraligimSettings.id, 1))
      .for("update");
    if ((cur?.cursor ?? null) !== expectedCursor) return { applied: 0, skipped: 0, moved: false };
    let applied = 0;
    let skipped = 0;
    const byConnection = new Map<string, KiraligimAccountChange[]>();
    for (const ch of changes)
      byConnection.set(ch.connection_id, [...(byConnection.get(ch.connection_id) ?? []), ch]);
    for (const [connectionId, list] of byConnection) {
      const row = await lockConnection(tx, connectionId);
      if (
        !row ||
        !(currentStatuses as readonly string[]).includes(row.status) ||
        row.villaId !== list[0]?.external_property_id
      ) {
        skipped += list.length;
        continue;
      }
      let busy = await readBusy(tx, row.sourceId);
      const ordered = [...list].sort((a, b) => Number(a.change_id) - Number(b.change_id));
      for (const ch of ordered) busy = applyChange(busy, ch);
      await replaceBusy(tx, row.sourceId, row.villaId, busy, services.now());
      await tx
        .update(kiraligimConnections)
        .set({
          status: "active",
          lastChangeId: Number(ordered.at(-1)?.change_id ?? 0),
          lastErrorCode: null,
        })
        .where(eq(kiraligimConnections.id, connectionId));
      touched.add(row.villaId);
      applied += list.length;
    }
    await tx
      .update(kiraligimSettings)
      .set({
        accountCursor: nextCursor,
        cursorUpdatedAt: services.now(),
        updatedAt: services.now(),
      })
      .where(eq(kiraligimSettings.id, 1));
    return { applied, skipped, moved: true };
  });
  if (touched.size) await bumpCache(services.redis, ...[...touched].map((v) => `villa:${v}`));
  return result;
}

export async function resyncAll(services: Services, client: KiraligimClient) {
  const page = await client.accountChanges(null, 1);
  await updateSettings(services.db, {
    accountCursor: page.next_cursor,
    cursorUpdatedAt: services.now(),
  });
  let n = 0;
  const conns = await services.db
    .select({ id: kiraligimConnections.id })
    .from(kiraligimConnections)
    .where(inArray(kiraligimConnections.status, [...currentStatuses]));
  for (const c of conns) {
    try {
      await snapshotConnection(services, c.id, client);
      n += 1;
    } catch {
      // tek bağlantının hatası diğerlerini durdurmaz (bağlantıya hata kodu yazıldı)
    }
  }
  return n;
}

export async function pullChanges(services: Services) {
  const client = kiraligimClient(services);
  const sum = { pages: 0, applied: 0, skipped: 0, resnapshotted: 0, statusChecked: 0 };
  try {
    await ensureAccountCursor(services, client);
    for (let i = 0; i < MAX_PAGES; i++) {
      const s = await settings(services.db);
      let page;
      try {
        page = await client.accountChanges(s.accountCursor, 200);
      } catch (err) {
        if (
          err instanceof KiraligimApiError &&
          (err.code === "cursor_expired" || err.code === "invalid_cursor")
        ) {
          sum.resnapshotted += await resyncAll(services, client);
          break;
        }
        throw err;
      }
      sum.pages += 1;
      const r = await applyPage(services, s.accountCursor, page.changes, page.next_cursor);
      sum.applied += r.applied;
      sum.skipped += r.skipped;
      if (!r.moved || !page.has_more) break;
    }
    // Duraklatılmış veya hata almış bağlantıların durumu sorulur; etkinleşen hatalı bağlantıya yeniden snapshot.
    const conns = await services.db
      .select()
      .from(kiraligimConnections)
      .where(inArray(kiraligimConnections.status, [...currentStatuses]));
    for (const conn of conns) {
      if (conn.status !== "paused" && !conn.lastErrorCode) continue;
      try {
        const st = await refreshConnectionStatus(services, conn.id, client);
        sum.statusChecked += 1;
        if (st === "active" && conn.lastErrorCode)
          await snapshotConnection(services, conn.id, client);
      } catch {
        // bir sonraki çalışmada yeniden denenir
      }
    }
    await updateSettings(services.db, {
      lastSyncAt: services.now(),
      lastSyncOk: true,
      lastErrorCode: null,
    });
  } catch (err) {
    await updateSettings(services.db, {
      lastSyncAt: services.now(),
      lastSyncOk: false,
      lastErrorCode: kiraligimErrorCode(err),
    }).catch(() => undefined);
    throw Object.assign(new Error("kiraligim_sync_failed"), { code: kiraligimErrorCode(err) });
  }
  return sum;
}

/* ───────── Webhook ───────── */

export async function registerWebhook(services: Services) {
  const client = kiraligimClient(services);
  const origin = services.integrations.publicApiOrigin;
  if (!origin)
    throw Object.assign(new Error("public_api_origin_missing"), {
      code: "public_api_origin_missing",
    });
  const url = `${origin}/webhooks/kiraligim`;
  const r = await client.putWebhook(url);
  let secret = r.secret ?? null;
  if (!secret) {
    // Adres zaten kayıtlıydı (sır dönmez) ve yerelde okunabilir sır yoksa sır yenilenir.
    const s = await settings(services.db);
    let usable: boolean;
    try {
      usable =
        s.webhookSecretEncrypted !== null &&
        services.cipher.decrypt(s.webhookSecretEncrypted).length > 0;
    } catch {
      usable = false;
    }
    if (!usable) secret = (await client.rotateWebhookSecret()).secret;
  }
  await updateSettings(services.db, {
    webhookUrl: url,
    webhookRegisteredAt: services.now(),
    ...(secret
      ? { webhookSecretEncrypted: services.cipher.encrypt(Buffer.from(secret, "utf8")) }
      : {}),
  });
}

export async function rotateWebhookSecret(services: Services) {
  const r = await kiraligimClient(services).rotateWebhookSecret();
  await updateSettings(services.db, {
    webhookSecretEncrypted: services.cipher.encrypt(Buffer.from(r.secret, "utf8")),
  });
}

export async function deleteWebhook(services: Services) {
  try {
    await kiraligimClient(services).deleteWebhook();
  } catch (err) {
    if (!(err instanceof KiraligimApiError && err.status === 404)) throw err;
  }
  await updateSettings(services.db, {
    webhookUrl: null,
    webhookSecretEncrypted: null,
    webhookRegisteredAt: null,
  });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type WebhookReceipt =
  { status: 204; trigger: boolean } | { status: 400 | 401 | 413 | 503; error: string };

/** Alıcı: imza + zaman damgası + tekrar koruması. `trigger` true ise çağıran senkronu başlatır. */
export async function receiveWebhook(
  services: Pick<Services, "db" | "cipher" | "now">,
  input: { rawBody: string; headers: Headers },
): Promise<WebhookReceipt> {
  if (Buffer.byteLength(input.rawBody, "utf8") > 64 * 1024)
    return { status: 413, error: "payload_too_large" };
  const s = await settings(services.db);
  let secret: string | null;
  try {
    secret = s.webhookSecretEncrypted
      ? services.cipher.decrypt(s.webhookSecretEncrypted).toString("utf8")
      : null;
  } catch {
    secret = null;
  }
  if (!secret) return { status: 503, error: "not_configured" };
  const ok = verifyWebhook({
    secret,
    signature: input.headers.get("kiraligim-signature"),
    timestamp: input.headers.get("kiraligim-timestamp"),
    rawBody: input.rawBody,
    nowSeconds: Math.floor(services.now().getTime() / 1000),
  });
  if (!ok) return { status: 401, error: "invalid_signature" };
  let body: { id?: unknown; type?: unknown };
  try {
    body = JSON.parse(input.rawBody) as { id?: unknown; type?: unknown };
  } catch {
    return { status: 400, error: "invalid_body" };
  }
  const eventId = input.headers.get("kiraligim-event-id");
  if (typeof body.id !== "string" || !UUID.test(body.id) || body.id !== eventId)
    return { status: 400, error: "invalid_event_id" };
  if (body.type !== "calendar.changed") return { status: 204, trigger: false };
  const inserted = await services.db
    .insert(kiraligimWebhookEvents)
    .values({ eventId: body.id })
    .onConflictDoNothing()
    .returning({ id: kiraligimWebhookEvents.eventId });
  return { status: 204, trigger: inserted.length > 0 };
}

export async function kiraligimStatus(db: Database) {
  const s = await settings(db);
  const connections = await db.select().from(kiraligimConnections);
  return {
    accountCursorSet: Boolean(s.accountCursor),
    webhookUrl: s.webhookUrl,
    webhookRegisteredAt: s.webhookRegisteredAt,
    webhookSecretStored: s.webhookSecretEncrypted !== null,
    lastSyncAt: s.lastSyncAt,
    lastSyncOk: s.lastSyncOk,
    lastErrorCode: s.lastErrorCode,
    connections: connections.map((c) => ({
      id: c.id,
      villaId: c.villaId,
      propertyId: c.propertyId,
      propertyName: c.propertyName,
      status: c.status,
      snapshotAt: c.snapshotAt,
      lastErrorCode: c.lastErrorCode,
    })),
  };
}
