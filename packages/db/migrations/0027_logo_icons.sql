ALTER TYPE "public"."asset_purpose" ADD VALUE 'favicon';--> statement-breakpoint
ALTER TYPE "public"."asset_purpose" ADD VALUE 'admin_logo';--> statement-breakpoint
ALTER TYPE "public"."asset_purpose" ADD VALUE 'admin_icon';--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "favicon_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "admin_logo_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "admin_icon_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_favicon_asset_id_media_assets_id_fk" FOREIGN KEY ("favicon_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_admin_logo_asset_id_media_assets_id_fk" FOREIGN KEY ("admin_logo_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_admin_icon_asset_id_media_assets_id_fk" FOREIGN KEY ("admin_icon_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;