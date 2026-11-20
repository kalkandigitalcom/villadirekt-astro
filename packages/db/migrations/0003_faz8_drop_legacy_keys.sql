-- regions_effective görünümü regions.* kullanır: kolon değişikliği süresince düşürülür, 0005'te yeniden kurulur.
DROP VIEW IF EXISTS regions_effective;--> statement-breakpoint
DROP INDEX "blog_posts_category_idx";--> statement-breakpoint
DROP INDEX "shared_villa_lists_token_key";--> statement-breakpoint
ALTER TABLE "site_settings" DROP COLUMN "site_logo_key";--> statement-breakpoint
ALTER TABLE "site_settings" DROP COLUMN "footer_logo_key";--> statement-breakpoint
ALTER TABLE "site_settings" DROP COLUMN "hero_background_key";--> statement-breakpoint
ALTER TABLE "site_settings" DROP COLUMN "page_hero_background_key";--> statement-breakpoint
ALTER TABLE "site_settings" DROP COLUMN "watermark_logo_key";--> statement-breakpoint
ALTER TABLE "regions" DROP COLUMN "cover_image_key";--> statement-breakpoint
ALTER TABLE "villa_types" DROP COLUMN "cover_image_key";--> statement-breakpoint
ALTER TABLE "blog_posts" DROP COLUMN "category";--> statement-breakpoint
ALTER TABLE "blog_posts" DROP COLUMN "cover_image_key";--> statement-breakpoint
ALTER TABLE "blog_posts" DROP COLUMN "og_image_key";--> statement-breakpoint
ALTER TABLE "pages" DROP COLUMN "cover_image_key";--> statement-breakpoint
ALTER TABLE "shared_villa_lists" DROP COLUMN "token";