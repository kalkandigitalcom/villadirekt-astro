import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, id } from "./_shared.ts";
import { users } from "./identity.ts";
import { villas } from "./villas.ts";

/*
 * KTB (Kültür ve Turizm Bakanlığı) turizm belgesi kontrolleri.
 * Toplu ve tekil kontrol çalıştırmaları, kontrol sonuçları ve villa bazında son durum.
 * Durum makinesi entegrasyon fazında domain'e alınır.
 */

export const licenseRunStatus = pgEnum("license_run_status", [
  "queued",
  "running",
  "completed",
  "aborted",
]);
export const licenseRunTrigger = pgEnum("license_run_trigger", ["full", "single"]);
export const licenseCheckResult = pgEnum("license_check_result", [
  "VALID",
  "NOT_FOUND",
  "INVALID",
  "CHECK_FAILED",
]);
export const licenseStatus = pgEnum("license_status", [
  "UNCHECKED",
  "VALID",
  "NOT_FOUND",
  "INVALID",
]);
export const licenseReviewState = pgEnum("license_review_state", ["ok", "needs_review"]);

export const villaLicenseCheckRuns = pgTable(
  "villa_license_check_runs",
  {
    id: id(),
    trigger: licenseRunTrigger().notNull().default("full"),
    status: licenseRunStatus().notNull().default("queued"),
    startedByUserId: uuid().references(() => users.id, { onDelete: "set null" }),
    leaseOwner: text(),
    leaseUntil: timestamp({ withTimezone: true }),
    totalDocuments: integer().notNull().default(0),
    processedDocuments: integer().notNull().default(0),
    validCount: integer().notNull().default(0),
    notFoundCount: integer().notNull().default(0),
    invalidCount: integer().notNull().default(0),
    checkFailedCount: integer().notNull().default(0),
    abortReason: text(),
    startedAt: timestamp({ withTimezone: true }),
    finishedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("villa_license_check_runs_one_active_full")
      .on(sql`(true)`)
      .where(sql`${t.trigger} = 'full' AND ${t.status} IN ('queued', 'running')`),
    index("villa_license_check_runs_created_idx").on(t.createdAt.desc()),
    check(
      "villa_license_check_runs_progress",
      sql`${t.processedDocuments} BETWEEN 0 AND greatest(${t.totalDocuments}, 0)`,
    ),
  ],
);

export const villaLicenseChecks = pgTable(
  "villa_license_checks",
  {
    id: id(),
    runId: uuid()
      .notNull()
      .references(() => villaLicenseCheckRuns.id, { onDelete: "cascade" }),
    villaId: uuid()
      .notNull()
      .references(() => villas.id, { onDelete: "cascade" }),
    documentNumberRaw: text().notNull(),
    documentNumberNormalized: text(),
    resultStatus: licenseCheckResult(),
    previousStatus: licenseStatus(),
    reasonCode: text(),
    httpStatus: integer(),
    responseSha256: text(),
    attemptCount: integer().notNull().default(0),
    claimedAt: timestamp({ withTimezone: true }),
    checkedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("villa_license_checks_run_pending_idx")
      .on(t.runId, t.documentNumberNormalized)
      .where(sql`${t.resultStatus} IS NULL`),
    index("villa_license_checks_villa_idx").on(t.villaId, t.checkedAt.desc()),
    check("villa_license_checks_doc_raw_len", sql`char_length(${t.documentNumberRaw}) <= 64`),
  ],
);

export const villaLicenseStates = pgTable("villa_license_states", {
  villaId: uuid()
    .primaryKey()
    .references(() => villas.id, { onDelete: "cascade" }),
  documentNumberNormalized: text(),
  currentStatus: licenseStatus().notNull().default("UNCHECKED"),
  previousStatus: licenseStatus(),
  statusChangedAt: timestamp({ withTimezone: true }),
  firstValidAt: timestamp({ withTimezone: true }),
  lastValidAt: timestamp({ withTimezone: true }),
  lastCheckedAt: timestamp({ withTimezone: true }),
  lastSuccessAt: timestamp({ withTimezone: true }),
  lastResultStatus: licenseCheckResult(),
  lastReasonCode: text(),
  consecutiveFailures: integer().notNull().default(0),
  consecutiveNotFound: integer().notNull().default(0),
  consecutiveInvalid: integer().notNull().default(0),
  lastCheckId: uuid(),
  reviewState: licenseReviewState().notNull().default("ok"),
  reviewReason: text(),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});
