ALTER TABLE "house_rules" ADD COLUMN "icon" text;--> statement-breakpoint
ALTER TABLE "price_inclusions" ADD COLUMN "icon" text;--> statement-breakpoint
ALTER TABLE "house_rules" ADD CONSTRAINT "house_rules_icon" CHECK ("house_rules"."icon" IS NULL OR "house_rules"."icon" ~ '^[a-z0-9-]{1,64}$');--> statement-breakpoint
ALTER TABLE "price_inclusions" ADD CONSTRAINT "price_inclusions_icon" CHECK ("price_inclusions"."icon" IS NULL OR "price_inclusions"."icon" ~ '^[a-z0-9-]{1,64}$');