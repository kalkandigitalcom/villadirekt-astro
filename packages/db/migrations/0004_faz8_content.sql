CREATE TYPE "public"."asset_purpose" AS ENUM('site_logo', 'footer_logo', 'hero_background', 'page_hero_background', 'watermark_logo', 'page_cover', 'blog_cover', 'og_image', 'region_cover', 'villa_type_cover');--> statement-breakpoint
CREATE TYPE "public"."asset_status" AS ENUM('pending', 'ready', 'failed');--> statement-breakpoint
ALTER TYPE "public"."menu_source_type" ADD VALUE 'blog_category';--> statement-breakpoint
ALTER TYPE "public"."redirect_entity_kind" ADD VALUE 'blog_category';--> statement-breakpoint
CREATE TABLE "media_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"purpose" "asset_purpose" NOT NULL,
	"status" "asset_status" DEFAULT 'pending' NOT NULL,
	"file_base" text NOT NULL,
	"original_key" text,
	"variants" jsonb,
	"content_type" text,
	"byte_size" integer,
	"width" integer,
	"height" integer,
	"alt" text,
	"error_message" text,
	"created_by_user_id" uuid,
	"processed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_assets_ready_shape" CHECK ("media_assets"."status" <> 'ready' OR ("media_assets"."variants" IS NOT NULL AND jsonb_typeof("media_assets"."variants") = 'array' AND "media_assets"."width" > 0 AND "media_assets"."height" > 0 AND "media_assets"."original_key" IS NOT NULL)),
	CONSTRAINT "media_assets_bytes" CHECK ("media_assets"."byte_size" IS NULL OR "media_assets"."byte_size" > 0),
	CONSTRAINT "media_assets_alt_length" CHECK ("media_assets"."alt" IS NULL OR char_length("media_assets"."alt") <= 250)
);
--> statement-breakpoint
CREATE TABLE "blog_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "blog_category_translations" (
	"category_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text,
	"seo_title" text,
	"seo_description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blog_category_translations_category_id_locale_pk" PRIMARY KEY("category_id","locale"),
	CONSTRAINT "blog_category_translations_slug_format" CHECK ("blog_category_translations"."slug" IS NULL OR (char_length("blog_category_translations"."slug") BETWEEN 1 AND 160 AND "blog_category_translations"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'))
);
--> statement-breakpoint
ALTER TABLE "menu_items" DROP CONSTRAINT "menu_items_source";--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "site_logo_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "footer_logo_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "default_og_image_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "hero_background_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "page_hero_background_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "watermark_logo_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "regions" ADD COLUMN "cover_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "villa_types" ADD COLUMN "cover_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "blog_posts" ADD COLUMN "category_id" uuid;--> statement-breakpoint
ALTER TABLE "blog_posts" ADD COLUMN "cover_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "blog_posts" ADD COLUMN "og_image_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "cover_asset_id" uuid;--> statement-breakpoint
ALTER TABLE "shared_villa_lists" ADD COLUMN "token_hash" text NOT NULL;--> statement-breakpoint
ALTER TABLE "blog_category_translations" ADD CONSTRAINT "blog_category_translations_category_id_blog_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."blog_categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_category_translations" ADD CONSTRAINT "blog_category_translations_locale_locales_code_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "media_assets_pending_idx" ON "media_assets" USING btree ("created_at") WHERE "media_assets"."status" <> 'ready';--> statement-breakpoint
CREATE UNIQUE INDEX "blog_category_translations_locale_slug_key" ON "blog_category_translations" USING btree ("locale","slug");--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_site_logo_asset_id_media_assets_id_fk" FOREIGN KEY ("site_logo_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_footer_logo_asset_id_media_assets_id_fk" FOREIGN KEY ("footer_logo_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_default_og_image_asset_id_media_assets_id_fk" FOREIGN KEY ("default_og_image_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_hero_background_asset_id_media_assets_id_fk" FOREIGN KEY ("hero_background_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_page_hero_background_asset_id_media_assets_id_fk" FOREIGN KEY ("page_hero_background_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_watermark_logo_asset_id_media_assets_id_fk" FOREIGN KEY ("watermark_logo_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "regions" ADD CONSTRAINT "regions_cover_asset_id_media_assets_id_fk" FOREIGN KEY ("cover_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_types" ADD CONSTRAINT "villa_types_cover_asset_id_media_assets_id_fk" FOREIGN KEY ("cover_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_category_id_blog_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."blog_categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_cover_asset_id_media_assets_id_fk" FOREIGN KEY ("cover_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_og_image_asset_id_media_assets_id_fk" FOREIGN KEY ("og_image_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_cover_asset_id_media_assets_id_fk" FOREIGN KEY ("cover_asset_id") REFERENCES "public"."media_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "blog_posts_category_idx" ON "blog_posts" USING btree ("category_id");--> statement-breakpoint
CREATE UNIQUE INDEX "shared_villa_lists_token_hash_key" ON "shared_villa_lists" USING btree ("token_hash");--> statement-breakpoint
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_source" CHECK (("menu_items"."source_type" = 'custom' AND "menu_items"."href" IS NOT NULL) OR ("menu_items"."source_type" = 'blog' AND "menu_items"."source_id" IS NULL) OR ("menu_items"."source_type" NOT IN ('custom', 'blog') AND "menu_items"."source_id" IS NOT NULL));