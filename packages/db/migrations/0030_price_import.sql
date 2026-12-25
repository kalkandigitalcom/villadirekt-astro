ALTER TABLE "site_settings" ADD COLUMN "price_import_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "price_import_whatsapp" text;