ALTER TABLE "site_settings" ADD COLUMN "privacy_page_id" uuid;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "terms_page_id" uuid;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_privacy_page_id_pages_id_fk" FOREIGN KEY ("privacy_page_id") REFERENCES "public"."pages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_terms_page_id_pages_id_fk" FOREIGN KEY ("terms_page_id") REFERENCES "public"."pages"("id") ON DELETE set null ON UPDATE no action;