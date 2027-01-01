import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, daterange, id, timestamps } from "./_shared.ts";
import { users } from "./identity.ts";
import { villas } from "./villas.ts";

/**
 * WHATSAPP'TAN TAKVİM KAPATMA
 *
 * Acentadaki cihaz (Mac ya da Android telefon) villa gruplarının mesajlarını gönderir. Yalnız villayla eşleştirilmiş
 * grupların mesajı saklanır. Cihaz kendi anahtarıyla tanınır; veritabanında anahtarın yalnız SHA-256 özeti durur.
 */
export const whatsappDevices = pgTable(
  "whatsapp_devices",
  {
    id: id(),
    name: text().notNull(),
    /** "mac" mesaj dosyasını, "phone" WhatsApp bildirimlerini okur. */
    kind: text().notNull().default("mac"),
    tokenHash: text().notNull(),
    lastSeenAt: timestamp({ withTimezone: true }),
    createdByUserId: uuid().references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("whatsapp_devices_token_hash_key").on(t.tokenHash),
    check("whatsapp_devices_kind", sql`${t.kind} IN ('mac', 'phone')`),
  ],
);

export const whatsappGroups = pgTable(
  "whatsapp_groups",
  {
    id: id(),
    /** WhatsApp'ın grup kimliği ("…@g.us"). */
    externalId: text().notNull(),
    name: text().notNull(),
    villaId: uuid().references(() => villas.id, { onDelete: "set null" }),
    /** Eşleştirme anı: bundan önce yazılan mesajlar alınmaz. */
    pairedAt: timestamp({ withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("whatsapp_groups_external_key").on(t.externalId),
    index("whatsapp_groups_villa_idx").on(t.villaId),
  ],
);

/** Mesajdan çıkan her tarih aralığı bir satırdır (`part`); tarihsiz ya da anlaşılmayan mesaj tek satır. */
export const whatsappRequests = pgTable(
  "whatsapp_requests",
  {
    id: id(),
    groupId: uuid().references(() => whatsappGroups.id, { onDelete: "set null" }),
    villaId: uuid()
      .notNull()
      .references(() => villas.id, { onDelete: "cascade" }),
    externalId: text().notNull(),
    part: smallint().notNull().default(0),
    sender: text(),
    body: text().notNull(),
    sentAt: timestamp({ withTimezone: true }).notNull(),
    /** close | open | option | unclear | ignore */
    kind: text().notNull(),
    period: daterange(),
    /** Tarih açıkça yazılmış mı. */
    sure: boolean().notNull().default(true),
    /** pending | applied | dismissed | undone | ignored */
    status: text().notNull(),
    /** Onaylanınca takvimde açılan bloklar ("Geri al" bunları kaldırır). */
    blockIds: uuid()
      .array()
      .notNull()
      .default(sql`'{}'`),
    decidedByUserId: uuid().references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("whatsapp_requests_external_key").on(t.externalId, t.part),
    index("whatsapp_requests_status_idx").on(t.status, t.sentAt),
    index("whatsapp_requests_villa_idx").on(t.villaId),
    check(
      "whatsapp_requests_kind",
      sql`${t.kind} IN ('close', 'open', 'option', 'unclear', 'ignore')`,
    ),
    check(
      "whatsapp_requests_status",
      sql`${t.status} IN ('pending', 'applied', 'dismissed', 'undone', 'ignored')`,
    ),
  ],
);
