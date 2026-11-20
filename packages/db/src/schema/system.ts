import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, id, timestamps } from "./_shared.ts";

/**
 * Site dilleri. Çeviri tablolarındaki `locale` kolonları buraya yabancı anahtarla
 * bağlıdır: yeni bir dil eklemek tek satır eklemektir.
 * Varsayılan dil kapatılamaz/silinemez (trigger, migration 0002).
 */
export const locales = pgTable(
  "locales",
  {
    code: text().primaryKey(),
    isEnabled: boolean().notNull().default(false),
    sortOrder: smallint().notNull().default(0),
    ...timestamps(),
  },
  (t) => [check("locales_code_format", sql`${t.code} ~ '^[a-z]{2,3}(-[a-z]{2,4})?$'`)],
);

export const jobStatus = pgEnum("job_status", ["running", "succeeded", "failed"]);

/**
 * Zamanlanmış işlerin çalışma kaydı. Admin "son senkron ne zaman, başarılı mı"
 * sorusunu buradan görür; başarısız veya hiç çalışmayan iş fark edilir.
 */
export const jobRuns = pgTable(
  "job_runs",
  {
    id: id(),
    job: text().notNull(),
    status: jobStatus().notNull().default("running"),
    startedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp({ withTimezone: true }),
    summary: jsonb(),
    error: text(),
  },
  (t) => [
    index("job_runs_job_started_idx").on(t.job, t.startedAt.desc()),
    check(
      "job_runs_finished_after_start",
      sql`${t.finishedAt} IS NULL OR ${t.finishedAt} >= ${t.startedAt}`,
    ),
  ],
);

export const mailStatus = pgEnum("mail_status", ["pending", "sending", "sent", "failed"]);

/**
 * Mail outbox: iş akışı maili aynı transaction'da buraya yazar; gönderici
 * döngü `FOR UPDATE SKIP LOCKED` ile alır, başarısızları artan aralıkla dener.
 * Gönderim geçmişi de bu tablodadır.
 */
export const mailOutbox = pgTable(
  "mail_outbox",
  {
    id: id(),
    template: text().notNull(),
    toEmail: text().notNull(),
    locale: text()
      .notNull()
      .references(() => locales.code),
    payload: jsonb().notNull(),
    /** İlgili kayıt (ör. rezervasyon) — raporlama için, yabancı anahtar değil. */
    entityType: text(),
    entityId: text(),
    status: mailStatus().notNull().default("pending"),
    attempts: integer().notNull().default(0),
    nextAttemptAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp({ withTimezone: true }),
    providerMessageId: text(),
    lastError: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index("mail_outbox_due_idx")
      .on(t.nextAttemptAt)
      .where(sql`${t.status} IN ('pending', 'failed')`),
    index("mail_outbox_entity_idx").on(t.entityType, t.entityId),
    check("mail_outbox_attempts_nonneg", sql`${t.attempts} >= 0`),
  ],
);

/**
 * Panel yazma işlemlerinin ve TÜM yetki değişikliklerinin ekleme-yalnız denetim kaydı.
 * Satırlar güncellenemez/silinemez (trigger, migration 0002); temizlik yalnız
 * saklama süresi işi tarafından, ayrı bir yetkiyle yapılır.
 */
export const auditEvents = pgTable(
  "audit_events",
  {
    id: id(),
    /** İşlemi yapan kullanıcı (silinse bile kayıt kalır; e-posta anlık görüntüsü saklanır). */
    actorId: uuid(),
    actorEmail: text(),
    action: text().notNull(),
    entityType: text(),
    entityId: text(),
    entityTitle: text(),
    before: jsonb(),
    after: jsonb(),
    changedFields: text().array(),
    ip: text(),
    userAgent: text(),
    route: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index("audit_events_created_idx").on(t.createdAt.desc()),
    index("audit_events_actor_idx").on(t.actorId, t.createdAt.desc()),
    index("audit_events_entity_idx").on(t.entityType, t.entityId),
  ],
);
