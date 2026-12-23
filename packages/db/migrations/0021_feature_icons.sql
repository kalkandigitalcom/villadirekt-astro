ALTER TABLE "site_settings" ADD COLUMN "feature_icon_color" text;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "feature_icon_size" integer;--> statement-breakpoint
ALTER TABLE "features" ADD COLUMN "icon" text;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_feature_icon_color" CHECK ("site_settings"."feature_icon_color" IS NULL OR "site_settings"."feature_icon_color" ~ '^#[0-9a-fA-F]{6}$');--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_feature_icon_size" CHECK ("site_settings"."feature_icon_size" IS NULL OR "site_settings"."feature_icon_size" BETWEEN 16 AND 48);--> statement-breakpoint
ALTER TABLE "features" ADD CONSTRAINT "features_icon" CHECK ("features"."icon" IS NULL OR "features"."icon" ~ '^[a-z0-9-]{1,64}$');