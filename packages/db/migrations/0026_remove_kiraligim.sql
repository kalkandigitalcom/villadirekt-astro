-- Kiraligim entegrasyonu kaldırıldı (proje iptal). Elle eklenenler: Kiraligim takvim kaynakları (ve bağlı olaylar /
-- takvim kapatmaları, FK cascade), Kiraligim iş kayıtları silinir; izin açıklaması güncellenir.
DELETE FROM "external_calendar_sources" WHERE "kind" = 'kiraligim';--> statement-breakpoint
DELETE FROM "job_runs" WHERE "job" = 'kiraligim-sync';--> statement-breakpoint
DROP TABLE "kiraligim_connections" CASCADE;--> statement-breakpoint
DROP TABLE "kiraligim_settings" CASCADE;--> statement-breakpoint
DROP TABLE "kiraligim_webhook_events" CASCADE;--> statement-breakpoint
ALTER TABLE "external_calendar_sources" DROP CONSTRAINT "external_calendar_sources_ical_url";--> statement-breakpoint
ALTER TABLE "external_calendar_sources" ALTER COLUMN "kind" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "external_calendar_sources" ALTER COLUMN "kind" SET DEFAULT 'ical'::text;--> statement-breakpoint
DROP TYPE "public"."calendar_source_kind";--> statement-breakpoint
CREATE TYPE "public"."calendar_source_kind" AS ENUM('ical');--> statement-breakpoint
ALTER TABLE "external_calendar_sources" ALTER COLUMN "kind" SET DEFAULT 'ical'::"public"."calendar_source_kind";--> statement-breakpoint
ALTER TABLE "external_calendar_sources" ALTER COLUMN "kind" SET DATA TYPE "public"."calendar_source_kind" USING "kind"::"public"."calendar_source_kind";--> statement-breakpoint
ALTER TABLE "external_calendar_sources" ADD CONSTRAINT "external_calendar_sources_ical_url" CHECK ("external_calendar_sources"."kind" <> 'ical' OR "external_calendar_sources"."ical_url" IS NOT NULL);--> statement-breakpoint
DROP TYPE "public"."kiraligim_connection_status";--> statement-breakpoint
UPDATE "permissions" SET "description" = 'Entegrasyonları (KTB, mail) yapılandırma' WHERE "key" = 'integrations.update';
