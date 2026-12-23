ALTER TABLE "site_settings" ADD COLUMN "cookie_page_id" uuid;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "gtm_container_id" text;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_cookie_page_id_pages_id_fk" FOREIGN KEY ("cookie_page_id") REFERENCES "public"."pages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_gtm_container_id" CHECK ("site_settings"."gtm_container_id" IS NULL OR "site_settings"."gtm_container_id" ~ '^GTM-[A-Z0-9]{4,15}$');