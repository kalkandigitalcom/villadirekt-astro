import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, daterange, id, timestamps } from "./_shared.ts";
import { adminUsers } from "./identity.ts";
import { reservations } from "./reservations.ts";
import { villas } from "./villas.ts";

export const calendarSourceKind = pgEnum("calendar_source_kind", ["ical", "kiraligim"]);

/** Harici takvim kaynakları (iCal bağlantıları ve Kiraligim). */
export const externalCalendarSources = pgTable(
  "external_calendar_sources",
  {
    id: id(),
    villaId: uuid()
      .notNull()
      .references(() => villas.id, { onDelete: "cascade" }),
    name: text().notNull(),
    kind: calendarSourceKind().notNull().default("ical"),
    icalUrl: text(),
    isActive: boolean().notNull().default(true),
    lastSyncedAt: timestamp({ withTimezone: true }),
    lastSuccessAt: timestamp({ withTimezone: true }),
    lastError: text(),
    lastEventCount: integer(),
    ...timestamps(),
  },
  (t) => [
    index("external_calendar_sources_villa_idx").on(t.villaId, t.isActive),
    uniqueIndex("external_calendar_sources_villa_url_key")
      .on(t.villaId, t.icalUrl)
      .where(sql`${t.icalUrl} IS NOT NULL`),
    check(
      "external_calendar_sources_ical_url",
      sql`${t.kind} <> 'ical' OR ${t.icalUrl} IS NOT NULL`,
    ),
  ],
);

/**
 * Harici takvim olayları. Aktif olay, `villa_blocks` tablosunda bir "external" bloğu
 * üretir (trigger, migration 0003). Admin bir olayı elle pasifleştirebilir; senkron bunu ezmez.
 */
export const externalCalendarEvents = pgTable(
  "external_calendar_events",
  {
    id: id(),
    sourceId: uuid()
      .notNull()
      .references(() => externalCalendarSources.id, { onDelete: "cascade" }),
    villaId: uuid()
      .notNull()
      .references(() => villas.id, { onDelete: "cascade" }),
    externalUid: text().notNull(),
    period: daterange().notNull(),
    summary: text(),
    description: text(),
    status: text(),
    isActive: boolean().notNull().default(true),
    manuallyDeactivated: boolean().notNull().default(false),
    lastSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("external_calendar_events_villa_uid_key").on(t.villaId, t.externalUid),
    index("external_calendar_events_source_idx").on(t.sourceId),
    index("external_calendar_events_last_seen_idx").on(t.lastSeenAt),
    check(
      "external_calendar_events_period",
      sql`NOT isempty(${t.period}) AND NOT upper_inf(${t.period}) AND NOT lower_inf(${t.period})`,
    ),
    check(
      "external_calendar_events_manual_inactive",
      sql`NOT ${t.manuallyDeactivated} OR NOT ${t.isActive}`,
    ),
  ],
);

export const blockKind = pgEnum("block_kind", ["reservation", "owner", "external"]);

/**
 * DOLULUK — tek kaynak (ADR 0005, DLL-02).
 *
 *   reservation → pending/confirmed rezervasyon (satırı reservations trigger'ı yönetir)
 *   owner       → admin'in kapattığı dönem (eski manual_reservations; id'ler korunur)
 *   external    → aktif harici takvim olayı (satırı external_calendar_events trigger'ı yönetir)
 *
 * VERİTABANI GARANTİLERİ (migration 0003):
 *   1. reservation + owner blokları birbiriyle çakışamaz → EXCLUDE USING gist.
 *   2. reservation/owner bloğu aktif bir external blokla çakışamaz → trigger (villa bazlı kilit).
 *      External bloklar birbirleriyle çakışabilir (aynı villa birden çok kanalda listelenebilir).
 *   3. Rezervasyon durumu/tarihi değişince blok AYNI transaction'da güncellenir/silinir;
 *      uygulama blok satırına doğrudan yazmaz (owner hariç).
 */
export const villaBlocks = pgTable(
  "villa_blocks",
  {
    id: id(),
    villaId: uuid()
      .notNull()
      .references(() => villas.id, { onDelete: "cascade" }),
    period: daterange().notNull(),
    kind: blockKind().notNull(),
    reservationId: uuid().references(() => reservations.id, { onDelete: "cascade" }),
    externalEventId: uuid().references(() => externalCalendarEvents.id, { onDelete: "cascade" }),
    /** Yalnız owner: açıklama ve kaynak (ör. "sahip kullanımı", "bakım"). */
    note: text(),
    source: text(),
    createdByAdminId: uuid().references(() => adminUsers.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("villa_blocks_reservation_key")
      .on(t.reservationId)
      .where(sql`${t.reservationId} IS NOT NULL`),
    uniqueIndex("villa_blocks_external_event_key")
      .on(t.externalEventId)
      .where(sql`${t.externalEventId} IS NOT NULL`),
    index("villa_blocks_villa_period_idx").using("gist", t.villaId, t.period),
    check(
      "villa_blocks_period",
      sql`NOT isempty(${t.period}) AND NOT upper_inf(${t.period}) AND NOT lower_inf(${t.period})`,
    ),
    check(
      "villa_blocks_kind_shape",
      sql`(${t.kind} = 'reservation' AND ${t.reservationId} IS NOT NULL AND ${t.externalEventId} IS NULL)
       OR (${t.kind} = 'external' AND ${t.externalEventId} IS NOT NULL AND ${t.reservationId} IS NULL)
       OR (${t.kind} = 'owner' AND ${t.reservationId} IS NULL AND ${t.externalEventId} IS NULL)`,
    ),
  ],
);

/** Kısa boşluklar önbelleği (2–6 gece). Zamanlanmış iş domain `findShortGaps` ile yeniden üretir. */
export const shortGaps = pgTable(
  "short_gaps",
  {
    id: id(),
    villaId: uuid()
      .notNull()
      .references(() => villas.id, { onDelete: "cascade" }),
    period: daterange().notNull(),
    nights: smallint().notNull(),
    month: date().notNull(),
    computedAt: createdAt(),
  },
  (t) => [
    index("short_gaps_month_nights_idx").on(t.month, t.nights),
    index("short_gaps_villa_idx").on(t.villaId),
    check("short_gaps_nights_range", sql`${t.nights} BETWEEN 2 AND 6`),
    check("short_gaps_nights_match", sql`${t.nights} = upper(${t.period}) - lower(${t.period})`),
    check("short_gaps_month_first_day", sql`extract(day from ${t.month}) = 1`),
  ],
);

/* ───────────── Kiraligim eklentisi ───────────── */

export const kiraligimConnectionStatus = pgEnum("kiraligim_connection_status", [
  "active",
  "paused",
  "disconnected",
]);

/** Kiraligim hesap ayarları (tek satır). Webhook secret uygulama anahtarıyla şifreli. */
export const kiraligimSettings = pgTable(
  "kiraligim_settings",
  {
    id: smallint().primaryKey().default(1),
    accountId: uuid(),
    accountName: text(),
    accountCursor: text(),
    cursorUpdatedAt: timestamp({ withTimezone: true }),
    webhookUrl: text(),
    webhookSecretEncrypted: text(),
    webhookRegisteredAt: timestamp({ withTimezone: true }),
    lastSyncAt: timestamp({ withTimezone: true }),
    lastSyncOk: boolean(),
    lastErrorCode: text(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("kiraligim_settings_singleton", sql`${t.id} = 1`)],
);

export const kiraligimConnections = pgTable(
  "kiraligim_connections",
  {
    id: uuid().primaryKey(),
    villaId: uuid()
      .notNull()
      .references(() => villas.id, { onDelete: "cascade" }),
    sourceId: uuid()
      .notNull()
      .references(() => externalCalendarSources.id, { onDelete: "cascade" }),
    propertyId: uuid().notNull(),
    propertyName: text(),
    status: kiraligimConnectionStatus().notNull().default("active"),
    lastChangeId: bigint({ mode: "number" }),
    snapshotAt: timestamp({ withTimezone: true }),
    windowFrom: date(),
    windowTo: date(),
    lastErrorCode: text(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("kiraligim_connections_current_villa_key")
      .on(t.villaId)
      .where(sql`${t.status} IN ('active', 'paused')`),
    uniqueIndex("kiraligim_connections_current_property_key")
      .on(t.propertyId)
      .where(sql`${t.status} IN ('active', 'paused')`),
    index("kiraligim_connections_source_idx").on(t.sourceId),
  ],
);

/** Webhook tekrar koruması: aynı olay iki kez işlenmez. */
export const kiraligimWebhookEvents = pgTable(
  "kiraligim_webhook_events",
  {
    eventId: uuid().primaryKey(),
    receivedAt: createdAt(),
  },
  (t) => [index("kiraligim_webhook_events_received_idx").on(t.receivedAt)],
);
