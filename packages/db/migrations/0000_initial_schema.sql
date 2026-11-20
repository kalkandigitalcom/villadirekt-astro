-- Gerekli eklentiler: citext (e-posta), btree_gist (uuid + daterange EXCLUDE), pg_trgm (arama).
CREATE EXTENSION IF NOT EXISTS citext;--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS btree_gist;--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE TYPE "public"."currency" AS ENUM('TRY', 'USD', 'EUR', 'GBP');--> statement-breakpoint
CREATE TYPE "public"."job_status" AS ENUM('running', 'succeeded', 'failed');--> statement-breakpoint
CREATE TYPE "public"."mail_status" AS ENUM('pending', 'sending', 'sent', 'failed');--> statement-breakpoint
CREATE TYPE "public"."watermark_position" AS ENUM('top-left', 'top-right', 'bottom-left', 'bottom-right', 'center');--> statement-breakpoint
CREATE TYPE "public"."permission_override_effect" AS ENUM('grant', 'deny');--> statement-breakpoint
CREATE TYPE "public"."user_token_purpose" AS ENUM('invite', 'password_reset');--> statement-breakpoint
CREATE TYPE "public"."image_status" AS ENUM('pending', 'ready', 'failed');--> statement-breakpoint
CREATE TYPE "public"."pool_kind" AS ENUM('main', 'indoor', 'child');--> statement-breakpoint
CREATE TYPE "public"."discount_kind" AS ENUM('percent', 'fixed');--> statement-breakpoint
CREATE TYPE "public"."rate_source" AS ENUM('manual', 'tcmb');--> statement-breakpoint
CREATE TYPE "public"."block_kind" AS ENUM('reservation', 'owner', 'external');--> statement-breakpoint
CREATE TYPE "public"."calendar_source_kind" AS ENUM('ical', 'kiraligim');--> statement-breakpoint
CREATE TYPE "public"."kiraligim_connection_status" AS ENUM('active', 'paused', 'disconnected');--> statement-breakpoint
CREATE TYPE "public"."ledger_entry_kind" AS ENUM('payment', 'refund', 'deposit_received', 'deposit_returned', 'deposit_withheld');--> statement-breakpoint
CREATE TYPE "public"."payment_link_status" AS ENUM('pending', 'sent', 'paid', 'expired');--> statement-breakpoint
CREATE TYPE "public"."payment_method_type" AS ENUM('credit_card', 'bank_transfer', 'western_union', 'cash');--> statement-breakpoint
CREATE TYPE "public"."payment_preference" AS ENUM('prepayment', 'full_payment');--> statement-breakpoint
CREATE TYPE "public"."reservation_source" AS ENUM('public', 'admin');--> statement-breakpoint
CREATE TYPE "public"."reservation_status" AS ENUM('pending', 'confirmed', 'rejected', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."menu_source_type" AS ENUM('custom', 'page', 'villa_type', 'region', 'blog');--> statement-breakpoint
CREATE TYPE "public"."offer_request_status" AS ENUM('pending', 'contacted', 'closed');--> statement-breakpoint
CREATE TYPE "public"."popup_dismiss_duration" AS ENUM('session', 'day', 'week', 'forever');--> statement-breakpoint
CREATE TYPE "public"."popup_display_scope" AS ENUM('home', 'all');--> statement-breakpoint
CREATE TYPE "public"."redirect_entity_kind" AS ENUM('villa', 'villa_type', 'region', 'page', 'blog_post');--> statement-breakpoint
CREATE TYPE "public"."license_check_result" AS ENUM('VALID', 'NOT_FOUND', 'INVALID', 'CHECK_FAILED');--> statement-breakpoint
CREATE TYPE "public"."license_review_state" AS ENUM('ok', 'needs_review');--> statement-breakpoint
CREATE TYPE "public"."license_run_status" AS ENUM('queued', 'running', 'completed', 'aborted');--> statement-breakpoint
CREATE TYPE "public"."license_run_trigger" AS ENUM('full', 'single');--> statement-breakpoint
CREATE TYPE "public"."license_status" AS ENUM('UNCHECKED', 'VALID', 'NOT_FOUND', 'INVALID');--> statement-breakpoint
CREATE TABLE "audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_id" uuid,
	"actor_email" text,
	"action" text NOT NULL,
	"entity_type" text,
	"entity_id" text,
	"entity_title" text,
	"before" jsonb,
	"after" jsonb,
	"changed_fields" text[],
	"ip" text,
	"user_agent" text,
	"route" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "encryption_keys" (
	"key_id" smallint PRIMARY KEY NOT NULL,
	"fingerprint" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"retired_at" timestamp with time zone,
	CONSTRAINT "encryption_keys_id_range" CHECK ("encryption_keys"."key_id" BETWEEN 1 AND 255)
);
--> statement-breakpoint
CREATE TABLE "job_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job" text NOT NULL,
	"status" "job_status" DEFAULT 'running' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"summary" jsonb,
	"error" text,
	CONSTRAINT "job_runs_finished_after_start" CHECK ("job_runs"."finished_at" IS NULL OR "job_runs"."finished_at" >= "job_runs"."started_at")
);
--> statement-breakpoint
CREATE TABLE "locales" (
	"code" text PRIMARY KEY NOT NULL,
	"is_enabled" boolean DEFAULT false NOT NULL,
	"sort_order" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "locales_code_format" CHECK ("locales"."code" ~ '^[a-z]{2,3}(-[a-z]{2,4})?$')
);
--> statement-breakpoint
CREATE TABLE "mail_outbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template" text NOT NULL,
	"to_email" text NOT NULL,
	"locale" text NOT NULL,
	"payload" jsonb NOT NULL,
	"entity_type" text,
	"entity_id" text,
	"status" "mail_status" DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	"provider_message_id" text,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mail_outbox_attempts_nonneg" CHECK ("mail_outbox"."attempts" >= 0)
);
--> statement-breakpoint
CREATE TABLE "storage_deletions" (
	"bucket" text NOT NULL,
	"key" text NOT NULL,
	"reason" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "storage_deletions_bucket_key_pk" PRIMARY KEY("bucket","key")
);
--> statement-breakpoint
CREATE TABLE "site_settings" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"site_name" text,
	"site_logo_key" text,
	"footer_logo_key" text,
	"contact_email" text,
	"contact_phone" text,
	"contact_address" text,
	"mail_from_address" text,
	"mail_from_name" text,
	"default_locale" text DEFAULT 'tr' NOT NULL,
	"multilingual_enabled" boolean DEFAULT false NOT NULL,
	"prepayment_rate_bp" integer DEFAULT 2000 NOT NULL,
	"max_stay_nights" integer DEFAULT 90 NOT NULL,
	"orphan_gap_rule_enabled" boolean DEFAULT true NOT NULL,
	"hero_enabled" boolean DEFAULT true NOT NULL,
	"hero_background_key" text,
	"hero_overlay_opacity" numeric(3, 2),
	"hero_primary_cta_href" text,
	"hero_secondary_cta_href" text,
	"page_hero_background_key" text,
	"watermark_enabled" boolean DEFAULT false NOT NULL,
	"watermark_logo_key" text,
	"watermark_opacity" numeric(3, 2),
	"watermark_position" "watermark_position",
	"watermark_size_percent" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_settings_singleton" CHECK ("site_settings"."id" = 1),
	CONSTRAINT "site_settings_prepayment_rate" CHECK ("site_settings"."prepayment_rate_bp" BETWEEN 1 AND 10000),
	CONSTRAINT "site_settings_max_stay_nights" CHECK ("site_settings"."max_stay_nights" BETWEEN 1 AND 365),
	CONSTRAINT "site_settings_hero_opacity" CHECK ("site_settings"."hero_overlay_opacity" IS NULL OR "site_settings"."hero_overlay_opacity" BETWEEN 0 AND 1),
	CONSTRAINT "site_settings_watermark_opacity" CHECK ("site_settings"."watermark_opacity" IS NULL OR "site_settings"."watermark_opacity" BETWEEN 0 AND 1),
	CONSTRAINT "site_settings_watermark_size" CHECK ("site_settings"."watermark_size_percent" IS NULL OR "site_settings"."watermark_size_percent" BETWEEN 1 AND 100)
);
--> statement-breakpoint
CREATE TABLE "site_settings_translations" (
	"settings_id" smallint NOT NULL,
	"locale" text NOT NULL,
	"hero_title" text,
	"hero_subtitle" text,
	"hero_badge_text" text,
	"hero_primary_cta_text" text,
	"hero_secondary_cta_text" text,
	"footer_copyright" text,
	"business_hours" text,
	"default_meta_title" text,
	"default_meta_description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_settings_translations_settings_id_locale_pk" PRIMARY KEY("settings_id","locale")
);
--> statement-breakpoint
CREATE TABLE "permissions" (
	"key" text PRIMARY KEY NOT NULL,
	"module" text NOT NULL,
	"action" text NOT NULL,
	"description" text NOT NULL,
	"is_critical" boolean DEFAULT false NOT NULL,
	CONSTRAINT "permissions_key_format" CHECK ("permissions"."key" ~ '^[a-z][a-z_]*\.[a-z][a-z_]*$' AND "permissions"."key" = "permissions"."module" || '.' || "permissions"."action")
);
--> statement-breakpoint
CREATE TABLE "role_permissions" (
	"role_id" uuid NOT NULL,
	"permission_key" text NOT NULL,
	"granted_by_user_id" uuid,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "role_permissions_role_id_permission_key_pk" PRIMARY KEY("role_id","permission_key")
);
--> statement-breakpoint
CREATE TABLE "roles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"is_system" boolean DEFAULT false NOT NULL,
	"grants_all" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "roles_key_format" CHECK ("roles"."key" ~ '^[a-z][a-z0-9_]{1,49}$'),
	CONSTRAINT "roles_name_length" CHECK (char_length(btrim("roles"."name")) BETWEEN 1 AND 80),
	CONSTRAINT "roles_grants_all_is_system" CHECK (NOT "roles"."grants_all" OR "roles"."is_system")
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"family_id" uuid NOT NULL,
	"refresh_token_hash" text NOT NULL,
	"replaced_by_session_id" uuid,
	"replaced_at" timestamp with time zone,
	"remember_me" boolean DEFAULT false NOT NULL,
	"ip" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "sessions_expiry_after_create" CHECK ("sessions"."expires_at" > "sessions"."created_at")
);
--> statement-breakpoint
CREATE TABLE "totp_recovery_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"code_hash" text NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_permission_overrides" (
	"user_id" uuid NOT NULL,
	"permission_key" text NOT NULL,
	"effect" "permission_override_effect" NOT NULL,
	"reason" text NOT NULL,
	"granted_by_user_id" uuid,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_permission_overrides_user_id_permission_key_pk" PRIMARY KEY("user_id","permission_key"),
	CONSTRAINT "user_permission_overrides_reason" CHECK (char_length(btrim("user_permission_overrides"."reason")) >= 3),
	CONSTRAINT "user_permission_overrides_expiry" CHECK ("user_permission_overrides"."expires_at" IS NULL OR "user_permission_overrides"."expires_at" > "user_permission_overrides"."created_at")
);
--> statement-breakpoint
CREATE TABLE "user_roles" (
	"user_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	"granted_by_user_id" uuid,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_roles_user_id_role_id_pk" PRIMARY KEY("user_id","role_id")
);
--> statement-breakpoint
CREATE TABLE "user_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"purpose" "user_token_purpose" NOT NULL,
	"token_hash" text NOT NULL,
	"created_by_user_id" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_tokens_expiry_after_create" CHECK ("user_tokens"."expires_at" > "user_tokens"."created_at")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" "citext" NOT NULL,
	"full_name" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"password_hash" text,
	"password_changed_at" timestamp with time zone,
	"failed_login_attempts" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"last_login_at" timestamp with time zone,
	"totp_secret" "bytea",
	"totp_enabled_at" timestamp with time zone,
	"totp_failed_attempts" integer DEFAULT 0 NOT NULL,
	"totp_locked_until" timestamp with time zone,
	"totp_last_used_step" integer,
	"authz_version" integer DEFAULT 1 NOT NULL,
	"deactivated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_failed_nonneg" CHECK ("users"."failed_login_attempts" >= 0 AND "users"."totp_failed_attempts" >= 0),
	CONSTRAINT "users_totp_consistency" CHECK ("users"."totp_enabled_at" IS NULL OR "users"."totp_secret" IS NOT NULL),
	CONSTRAINT "users_full_name" CHECK (char_length(btrim("users"."full_name")) BETWEEN 1 AND 120)
);
--> statement-breakpoint
CREATE TABLE "feature_translations" (
	"feature_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "feature_translations_feature_id_locale_pk" PRIMARY KEY("feature_id","locale")
);
--> statement-breakpoint
CREATE TABLE "features" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "house_rule_translations" (
	"rule_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"title" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "house_rule_translations_rule_id_locale_pk" PRIMARY KEY("rule_id","locale")
);
--> statement-breakpoint
CREATE TABLE "house_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "price_inclusion_translations" (
	"inclusion_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"title" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "price_inclusion_translations_inclusion_id_locale_pk" PRIMARY KEY("inclusion_id","locale")
);
--> statement-breakpoint
CREATE TABLE "price_inclusions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "property_owners" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"first_name" text,
	"last_name" text,
	"phone" text,
	"email" text,
	"iban_encrypted" "bytea",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "region_translations" (
	"region_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text,
	"seo_title" text,
	"seo_description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "region_translations_region_id_locale_pk" PRIMARY KEY("region_id","locale"),
	CONSTRAINT "region_translations_slug_format" CHECK ("region_translations"."slug" IS NULL OR (char_length("region_translations"."slug") BETWEEN 1 AND 160 AND "region_translations"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')),
	CONSTRAINT "region_translations_name" CHECK (char_length(btrim("region_translations"."name")) BETWEEN 1 AND 120)
);
--> statement-breakpoint
CREATE TABLE "regions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"parent_id" uuid,
	"path" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"depth" smallint DEFAULT 0 NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"show_in_filter" boolean DEFAULT true NOT NULL,
	"cover_image_key" text,
	"latitude" numeric(9, 6),
	"longitude" numeric(9, 6),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "regions_not_own_parent" CHECK ("regions"."parent_id" IS NULL OR "regions"."parent_id" <> "regions"."id"),
	CONSTRAINT "regions_depth_range" CHECK ("regions"."depth" BETWEEN 0 AND 5),
	CONSTRAINT "regions_path_shape" CHECK (cardinality("regions"."path") = "regions"."depth" + 1 AND "regions"."path"["regions"."depth" + 1] = "regions"."id"),
	CONSTRAINT "regions_root_shape" CHECK (("regions"."parent_id" IS NULL) = ("regions"."depth" = 0)),
	CONSTRAINT "regions_coordinates" CHECK (("regions"."latitude" IS NULL OR "regions"."latitude" BETWEEN -90 AND 90) AND ("regions"."longitude" IS NULL OR "regions"."longitude" BETWEEN -180 AND 180))
);
--> statement-breakpoint
CREATE TABLE "villa_type_translations" (
	"type_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "villa_type_translations_type_id_locale_pk" PRIMARY KEY("type_id","locale"),
	CONSTRAINT "villa_type_translations_slug_format" CHECK ("villa_type_translations"."slug" IS NULL OR (char_length("villa_type_translations"."slug") BETWEEN 1 AND 160 AND "villa_type_translations"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'))
);
--> statement-breakpoint
CREATE TABLE "villa_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cover_image_key" text,
	"show_on_homepage" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "villa_distances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"villa_id" uuid NOT NULL,
	"title" text NOT NULL,
	"distance" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "villa_feature_links" (
	"villa_id" uuid NOT NULL,
	"feature_id" uuid NOT NULL,
	CONSTRAINT "villa_feature_links_villa_id_feature_id_pk" PRIMARY KEY("villa_id","feature_id")
);
--> statement-breakpoint
CREATE TABLE "villa_image_translations" (
	"image_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"alt" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "villa_image_translations_image_id_locale_pk" PRIMARY KEY("image_id","locale"),
	CONSTRAINT "villa_image_translations_alt" CHECK (char_length(btrim("villa_image_translations"."alt")) BETWEEN 1 AND 200)
);
--> statement-breakpoint
CREATE TABLE "villa_images" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"villa_id" uuid NOT NULL,
	"status" "image_status" DEFAULT 'pending' NOT NULL,
	"file_base" text NOT NULL,
	"original_key" text,
	"variants" jsonb,
	"content_type" text,
	"byte_size" integer,
	"width" integer,
	"height" integer,
	"is_cover" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"error_message" text,
	"created_by_user_id" uuid,
	"processed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "villa_images_cover_ready" CHECK (NOT "villa_images"."is_cover" OR "villa_images"."status" = 'ready'),
	CONSTRAINT "villa_images_ready_shape" CHECK ("villa_images"."status" <> 'ready' OR ("villa_images"."variants" IS NOT NULL AND jsonb_typeof("villa_images"."variants") = 'array' AND "villa_images"."width" > 0 AND "villa_images"."height" > 0 AND "villa_images"."original_key" IS NOT NULL)),
	CONSTRAINT "villa_images_bytes" CHECK ("villa_images"."byte_size" IS NULL OR "villa_images"."byte_size" > 0)
);
--> statement-breakpoint
CREATE TABLE "villa_inclusion_links" (
	"villa_id" uuid NOT NULL,
	"inclusion_id" uuid NOT NULL,
	CONSTRAINT "villa_inclusion_links_villa_id_inclusion_id_pk" PRIMARY KEY("villa_id","inclusion_id")
);
--> statement-breakpoint
CREATE TABLE "villa_pools" (
	"villa_id" uuid NOT NULL,
	"kind" "pool_kind" NOT NULL,
	"pool_type" text,
	"width_m" numeric(5, 2),
	"length_m" numeric(5, 2),
	"depth_m" numeric(4, 2),
	"sheltered" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "villa_pools_villa_id_kind_pk" PRIMARY KEY("villa_id","kind"),
	CONSTRAINT "villa_pools_dimensions_positive" CHECK (coalesce("villa_pools"."width_m", 1) > 0 AND coalesce("villa_pools"."length_m", 1) > 0 AND coalesce("villa_pools"."depth_m", 1) > 0)
);
--> statement-breakpoint
CREATE TABLE "villa_rule_links" (
	"villa_id" uuid NOT NULL,
	"rule_id" uuid NOT NULL,
	CONSTRAINT "villa_rule_links_villa_id_rule_id_pk" PRIMARY KEY("villa_id","rule_id")
);
--> statement-breakpoint
CREATE TABLE "villa_translations" (
	"villa_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"title" text NOT NULL,
	"title_search" text GENERATED ALWAYS AS (btrim(regexp_replace(lower(translate(coalesce(title, ''), 'çÇğĞıİöÖşŞüÜâÂîÎûÛ', 'ccggiioossuuaaiiuu')), '[^a-z0-9]+', ' ', 'g'))) STORED,
	"slug" text NOT NULL,
	"description" text,
	"badge" text,
	"seo_title" text,
	"seo_description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "villa_translations_villa_id_locale_pk" PRIMARY KEY("villa_id","locale"),
	CONSTRAINT "villa_translations_slug_format" CHECK ("villa_translations"."slug" IS NULL OR (char_length("villa_translations"."slug") BETWEEN 1 AND 160 AND "villa_translations"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'))
);
--> statement-breakpoint
CREATE TABLE "villa_type_links" (
	"villa_id" uuid NOT NULL,
	"type_id" uuid NOT NULL,
	CONSTRAINT "villa_type_links_villa_id_type_id_pk" PRIMARY KEY("villa_id","type_id")
);
--> statement-breakpoint
CREATE TABLE "villa_videos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"villa_id" uuid NOT NULL,
	"youtube_id" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "villa_videos_youtube_id" CHECK ("villa_videos"."youtube_id" ~ '^[A-Za-z0-9_-]{11}$')
);
--> statement-breakpoint
CREATE TABLE "villas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"real_title" text,
	"real_title_search" text GENERATED ALWAYS AS (btrim(regexp_replace(lower(translate(coalesce(real_title, ''), 'çÇğĞıİöÖşŞüÜâÂîÎûÛ', 'ccggiioossuuaaiiuu')), '[^a-z0-9]+', ' ', 'g'))) STORED,
	"region_id" uuid,
	"owner_id" uuid,
	"max_guests" integer,
	"bedrooms" integer,
	"bathrooms" integer,
	"bedroom_layout" jsonb,
	"bathroom_layout" jsonb,
	"pricing_currency" "currency" DEFAULT 'TRY' NOT NULL,
	"cleaning_fee_minor" bigint,
	"cleaning_currency" "currency" DEFAULT 'TRY' NOT NULL,
	"cleaning_waived_from_nights" integer,
	"deposit_minor" bigint,
	"deposit_currency" "currency" DEFAULT 'TRY' NOT NULL,
	"pool_heating_fee_minor" bigint,
	"pool_heating_currency" "currency" DEFAULT 'TRY' NOT NULL,
	"pool_heating_months" smallint[],
	"minimum_stay_nights" integer,
	"prepayment_rate_bp" integer,
	"commission_rate_bp" integer DEFAULT 2000 NOT NULL,
	"latitude" numeric(9, 6),
	"longitude" numeric(9, 6),
	"map_embed" text,
	"map_type" text,
	"tourism_document_number" text,
	"private_access_token_hash" text,
	"is_active" boolean DEFAULT false NOT NULL,
	"noindex" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"published_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "villas_counts_nonneg" CHECK (coalesce("villas"."max_guests", 1) > 0 AND coalesce("villas"."bedrooms", 0) >= 0 AND coalesce("villas"."bathrooms", 0) >= 0),
	CONSTRAINT "villas_fees_nonneg" CHECK (coalesce("villas"."cleaning_fee_minor", 0) >= 0 AND coalesce("villas"."deposit_minor", 0) >= 0 AND coalesce("villas"."pool_heating_fee_minor", 0) >= 0),
	CONSTRAINT "villas_cleaning_waiver" CHECK ("villas"."cleaning_waived_from_nights" IS NULL OR "villas"."cleaning_waived_from_nights" > 0),
	CONSTRAINT "villas_pool_heating_months" CHECK ("villas"."pool_heating_months" IS NULL OR "villas"."pool_heating_months" <@ ARRAY[1,2,3,4,5,6,7,8,9,10,11,12]::smallint[]),
	CONSTRAINT "villas_minimum_stay" CHECK ("villas"."minimum_stay_nights" IS NULL OR "villas"."minimum_stay_nights" >= 1),
	CONSTRAINT "villas_prepayment_rate" CHECK ("villas"."prepayment_rate_bp" IS NULL OR "villas"."prepayment_rate_bp" BETWEEN 1 AND 10000),
	CONSTRAINT "villas_commission_rate" CHECK ("villas"."commission_rate_bp" BETWEEN 0 AND 10000),
	CONSTRAINT "villas_deleted_not_active" CHECK ("villas"."deleted_at" IS NULL OR NOT "villas"."is_active"),
	CONSTRAINT "villas_coordinates" CHECK (("villas"."latitude" IS NULL OR "villas"."latitude" BETWEEN -90 AND 90) AND ("villas"."longitude" IS NULL OR "villas"."longitude" BETWEEN -180 AND 180)),
	CONSTRAINT "villas_layouts_are_arrays" CHECK (("villas"."bedroom_layout" IS NULL OR jsonb_typeof("villas"."bedroom_layout") = 'array') AND ("villas"."bathroom_layout" IS NULL OR jsonb_typeof("villas"."bathroom_layout") = 'array'))
);
--> statement-breakpoint
CREATE TABLE "exchange_rate_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"currency" "currency" NOT NULL,
	"rate" numeric(18, 8) NOT NULL,
	"source" "rate_source" NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL,
	CONSTRAINT "exchange_rate_history_not_try" CHECK ("exchange_rate_history"."currency" <> 'TRY'),
	CONSTRAINT "exchange_rate_history_positive" CHECK ("exchange_rate_history"."rate" > 0)
);
--> statement-breakpoint
CREATE TABLE "exchange_rates" (
	"currency" "currency" PRIMARY KEY NOT NULL,
	"rate" numeric(18, 8) NOT NULL,
	"source" "rate_source" NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL,
	"tcmb_rate" numeric(18, 8),
	"tcmb_fetched_at" timestamp with time zone,
	"manual_set_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exchange_rates_not_try" CHECK ("exchange_rates"."currency" <> 'TRY'),
	CONSTRAINT "exchange_rates_positive" CHECK ("exchange_rates"."rate" > 0),
	CONSTRAINT "exchange_rates_tcmb_positive" CHECK ("exchange_rates"."tcmb_rate" IS NULL OR "exchange_rates"."tcmb_rate" > 0),
	CONSTRAINT "exchange_rates_tcmb_consistent" CHECK ("exchange_rates"."source" <> 'tcmb' OR ("exchange_rates"."tcmb_rate" IS NOT NULL AND "exchange_rates"."rate" = "exchange_rates"."tcmb_rate"))
);
--> statement-breakpoint
CREATE TABLE "villa_discounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"villa_id" uuid NOT NULL,
	"period" daterange NOT NULL,
	"kind" "discount_kind" NOT NULL,
	"percent_bp" integer,
	"fixed_minor" bigint,
	"fixed_currency" "currency",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "villa_discounts_period_not_empty" CHECK (NOT isempty("villa_discounts"."period") AND NOT upper_inf("villa_discounts"."period") AND NOT lower_inf("villa_discounts"."period")),
	CONSTRAINT "villa_discounts_shape" CHECK (("villa_discounts"."kind" = 'percent' AND "villa_discounts"."percent_bp" BETWEEN 1 AND 10000 AND "villa_discounts"."fixed_minor" IS NULL AND "villa_discounts"."fixed_currency" IS NULL)
       OR ("villa_discounts"."kind" = 'fixed' AND "villa_discounts"."fixed_minor" > 0 AND "villa_discounts"."fixed_currency" IS NOT NULL AND "villa_discounts"."percent_bp" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "villa_prices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"villa_id" uuid NOT NULL,
	"period" daterange NOT NULL,
	"nightly_minor" bigint NOT NULL,
	"currency" "currency" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "villa_prices_period_not_empty" CHECK (NOT isempty("villa_prices"."period") AND NOT upper_inf("villa_prices"."period") AND NOT lower_inf("villa_prices"."period")),
	CONSTRAINT "villa_prices_amount_nonneg" CHECK ("villa_prices"."nightly_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "external_calendar_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_id" uuid NOT NULL,
	"villa_id" uuid NOT NULL,
	"external_uid" text NOT NULL,
	"period" daterange NOT NULL,
	"summary" text,
	"description" text,
	"status" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"manually_deactivated" boolean DEFAULT false NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "external_calendar_events_period" CHECK (NOT isempty("external_calendar_events"."period") AND NOT upper_inf("external_calendar_events"."period") AND NOT lower_inf("external_calendar_events"."period")),
	CONSTRAINT "external_calendar_events_manual_inactive" CHECK (NOT "external_calendar_events"."manually_deactivated" OR NOT "external_calendar_events"."is_active")
);
--> statement-breakpoint
CREATE TABLE "external_calendar_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"villa_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" "calendar_source_kind" DEFAULT 'ical' NOT NULL,
	"ical_url" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_synced_at" timestamp with time zone,
	"last_success_at" timestamp with time zone,
	"last_error" text,
	"last_event_count" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "external_calendar_sources_ical_url" CHECK ("external_calendar_sources"."kind" <> 'ical' OR "external_calendar_sources"."ical_url" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "kiraligim_connections" (
	"id" uuid PRIMARY KEY NOT NULL,
	"villa_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"property_id" uuid NOT NULL,
	"property_name" text,
	"status" "kiraligim_connection_status" DEFAULT 'active' NOT NULL,
	"last_change_id" bigint,
	"snapshot_at" timestamp with time zone,
	"window_from" date,
	"window_to" date,
	"last_error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kiraligim_settings" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"account_id" uuid,
	"account_name" text,
	"account_cursor" text,
	"cursor_updated_at" timestamp with time zone,
	"webhook_url" text,
	"webhook_secret_encrypted" "bytea",
	"webhook_registered_at" timestamp with time zone,
	"last_sync_at" timestamp with time zone,
	"last_sync_ok" boolean,
	"last_error_code" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kiraligim_settings_singleton" CHECK ("kiraligim_settings"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "kiraligim_webhook_events" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "short_gaps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"villa_id" uuid NOT NULL,
	"period" daterange NOT NULL,
	"nights" smallint NOT NULL,
	"month" date NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "short_gaps_nights_range" CHECK ("short_gaps"."nights" BETWEEN 2 AND 6),
	CONSTRAINT "short_gaps_nights_match" CHECK ("short_gaps"."nights" = upper("short_gaps"."period") - lower("short_gaps"."period")),
	CONSTRAINT "short_gaps_month_first_day" CHECK (extract(day from "short_gaps"."month") = 1)
);
--> statement-breakpoint
CREATE TABLE "villa_blocks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"villa_id" uuid NOT NULL,
	"period" daterange NOT NULL,
	"kind" "block_kind" NOT NULL,
	"reservation_id" uuid,
	"external_event_id" uuid,
	"note" text,
	"source" text,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "villa_blocks_period" CHECK (NOT isempty("villa_blocks"."period") AND NOT upper_inf("villa_blocks"."period") AND NOT lower_inf("villa_blocks"."period")),
	CONSTRAINT "villa_blocks_kind_shape" CHECK (("villa_blocks"."kind" = 'reservation' AND "villa_blocks"."reservation_id" IS NOT NULL AND "villa_blocks"."external_event_id" IS NULL)
       OR ("villa_blocks"."kind" = 'external' AND "villa_blocks"."external_event_id" IS NOT NULL AND "villa_blocks"."reservation_id" IS NULL)
       OR ("villa_blocks"."kind" = 'owner' AND "villa_blocks"."reservation_id" IS NULL AND "villa_blocks"."external_event_id" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "bank_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_method_id" uuid,
	"bank_name" text NOT NULL,
	"account_holder" text NOT NULL,
	"iban" text NOT NULL,
	"currency" "currency" DEFAULT 'TRY' NOT NULL,
	"notes" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_method_translations" (
	"payment_method_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_method_translations_payment_method_id_locale_pk" PRIMARY KEY("payment_method_id","locale")
);
--> statement-breakpoint
CREATE TABLE "payment_methods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" "payment_method_type" NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reservation_code_counters" (
	"year" smallint PRIMARY KEY NOT NULL,
	"last_value" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "reservation_code_counters_nonneg" CHECK ("reservation_code_counters"."last_value" >= 0)
);
--> statement-breakpoint
CREATE TABLE "reservation_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reservation_id" uuid NOT NULL,
	"kind" "ledger_entry_kind" NOT NULL,
	"amount_try_minor" bigint NOT NULL,
	"original_amount_minor" bigint,
	"original_currency" "currency",
	"method" "payment_method_type",
	"received_on" date NOT NULL,
	"reference" text,
	"note" text,
	"recorded_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by_user_id" uuid,
	"void_reason" text,
	CONSTRAINT "reservation_payments_amount_positive" CHECK ("reservation_payments"."amount_try_minor" > 0),
	CONSTRAINT "reservation_payments_original" CHECK (("reservation_payments"."original_amount_minor" IS NULL) = ("reservation_payments"."original_currency" IS NULL) AND coalesce("reservation_payments"."original_amount_minor", 1) > 0),
	CONSTRAINT "reservation_payments_void_shape" CHECK (("reservation_payments"."voided_at" IS NULL AND "reservation_payments"."void_reason" IS NULL) OR ("reservation_payments"."voided_at" IS NOT NULL AND coalesce(char_length(btrim("reservation_payments"."void_reason")), 0) >= 3))
);
--> statement-breakpoint
CREATE TABLE "reservation_share_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reservation_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"created_by_user_id" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reservation_share_links_expiry" CHECK ("reservation_share_links"."expires_at" > "reservation_share_links"."created_at")
);
--> statement-breakpoint
CREATE TABLE "reservation_status_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"reservation_id" uuid NOT NULL,
	"from_status" "reservation_status",
	"to_status" "reservation_status" NOT NULL,
	"changed_by_user_id" uuid,
	"reason" text,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"villa_id" uuid NOT NULL,
	"stay" daterange NOT NULL,
	"status" "reservation_status" DEFAULT 'pending' NOT NULL,
	"source" "reservation_source" NOT NULL,
	"locale" text,
	"guest_name" text NOT NULL,
	"phone" text NOT NULL,
	"phone2" text,
	"email" text,
	"identity_number_encrypted" "bytea",
	"country" text,
	"city" text,
	"address" text,
	"guests" integer,
	"guest_names" text[],
	"note" text,
	"terms_accepted_at" timestamp with time zone,
	"payment_method_id" uuid,
	"payment_preference" "payment_preference" DEFAULT 'prepayment' NOT NULL,
	"quote_currency" "currency" NOT NULL,
	"exchange_rate" numeric(18, 8),
	"accommodation_original_minor" bigint,
	"accommodation_try_minor" bigint NOT NULL,
	"accommodation_before_discount_try_minor" bigint,
	"discount_kind" "discount_kind",
	"discount_percent_bp" integer,
	"discount_fixed_minor" bigint,
	"discount_currency" "currency",
	"discount_amount_try_minor" bigint,
	"cleaning_original_minor" bigint,
	"cleaning_currency" "currency",
	"cleaning_try_minor" bigint DEFAULT 0 NOT NULL,
	"pool_heating_requested" boolean DEFAULT false NOT NULL,
	"pool_heating_original_minor" bigint,
	"pool_heating_currency" "currency",
	"pool_heating_try_minor" bigint DEFAULT 0 NOT NULL,
	"total_try_minor" bigint NOT NULL,
	"prepayment_try_minor" bigint DEFAULT 0 NOT NULL,
	"remaining_try_minor" bigint DEFAULT 0 NOT NULL,
	"paid_try_minor" bigint DEFAULT 0 NOT NULL,
	"deposit_received_try_minor" bigint DEFAULT 0 NOT NULL,
	"deposit_returned_try_minor" bigint DEFAULT 0 NOT NULL,
	"deposit_withheld_try_minor" bigint DEFAULT 0 NOT NULL,
	"deposit_original_minor" bigint,
	"deposit_currency" "currency",
	"deposit_try_minor" bigint,
	"commission_rate_bp" integer,
	"commission_try_minor" bigint,
	"custom_price" boolean DEFAULT false NOT NULL,
	"custom_price_note" text,
	"payment_link_url" text,
	"payment_link_status" "payment_link_status",
	"payment_link_sent_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"confirmed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reservations_expiry_public_only" CHECK ("reservations"."expires_at" IS NULL OR "reservations"."source" = 'public'),
	CONSTRAINT "reservations_stay" CHECK (NOT isempty("reservations"."stay") AND NOT upper_inf("reservations"."stay") AND NOT lower_inf("reservations"."stay")),
	CONSTRAINT "reservations_guests_positive" CHECK ("reservations"."guests" IS NULL OR "reservations"."guests" > 0),
	CONSTRAINT "reservations_amounts_nonneg" CHECK ("reservations"."accommodation_try_minor" >= 0 AND "reservations"."cleaning_try_minor" >= 0 AND "reservations"."pool_heating_try_minor" >= 0
      AND "reservations"."total_try_minor" >= 0 AND "reservations"."prepayment_try_minor" >= 0 AND "reservations"."remaining_try_minor" >= 0 AND "reservations"."paid_try_minor" >= 0
      AND coalesce("reservations"."deposit_try_minor", 0) >= 0 AND coalesce("reservations"."commission_try_minor", 0) >= 0),
	CONSTRAINT "reservations_confirmed_requires_payment" CHECK ("reservations"."status" <> 'confirmed' OR "reservations"."paid_try_minor" > 0),
	CONSTRAINT "reservations_deposit_balance" CHECK ("reservations"."deposit_received_try_minor" >= 0 AND "reservations"."deposit_returned_try_minor" >= 0 AND "reservations"."deposit_withheld_try_minor" >= 0
      AND "reservations"."deposit_returned_try_minor" + "reservations"."deposit_withheld_try_minor" <= "reservations"."deposit_received_try_minor"),
	CONSTRAINT "reservations_exchange_rate_positive" CHECK ("reservations"."exchange_rate" IS NULL OR "reservations"."exchange_rate" > 0),
	CONSTRAINT "reservations_commission_rate" CHECK ("reservations"."commission_rate_bp" IS NULL OR "reservations"."commission_rate_bp" BETWEEN 0 AND 10000),
	CONSTRAINT "reservations_discount_shape" CHECK (("reservations"."discount_kind" IS NULL AND "reservations"."discount_percent_bp" IS NULL AND "reservations"."discount_fixed_minor" IS NULL)
       OR ("reservations"."discount_kind" = 'percent' AND "reservations"."discount_percent_bp" BETWEEN 1 AND 10000)
       OR ("reservations"."discount_kind" = 'fixed' AND "reservations"."discount_fixed_minor" > 0 AND "reservations"."discount_currency" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "western_union_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipient_name" text NOT NULL,
	"country" text,
	"city" text,
	"phone" text,
	"instructions" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "blog_post_translations" (
	"post_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"title" text NOT NULL,
	"slug" text NOT NULL,
	"excerpt" text,
	"body" text,
	"seo_title" text,
	"seo_description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "blog_post_translations_post_id_locale_pk" PRIMARY KEY("post_id","locale"),
	CONSTRAINT "blog_post_translations_slug_format" CHECK ("blog_post_translations"."slug" IS NULL OR (char_length("blog_post_translations"."slug") BETWEEN 1 AND 160 AND "blog_post_translations"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'))
);
--> statement-breakpoint
CREATE TABLE "blog_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"author" text,
	"category" text,
	"cover_image_key" text,
	"og_image_key" text,
	"is_active" boolean DEFAULT false NOT NULL,
	"noindex" boolean DEFAULT false NOT NULL,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "contact_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"full_name" text NOT NULL,
	"email" text,
	"phone" text,
	"message" text NOT NULL,
	"source_page" text,
	"is_read" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "discount_collection_translations" (
	"collection_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"custom_title" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discount_collection_translations_collection_id_locale_pk" PRIMARY KEY("collection_id","locale")
);
--> statement-breakpoint
CREATE TABLE "discount_collections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"villa_id" uuid NOT NULL,
	"custom_cover_image_key" text,
	"selected_discount_ids" uuid[],
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "faq_translations" (
	"faq_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"question" text NOT NULL,
	"answer" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "faq_translations_faq_id_locale_pk" PRIMARY KEY("faq_id","locale")
);
--> statement-breakpoint
CREATE TABLE "faqs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "homepage_collection_translations" (
	"collection_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"custom_title" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "homepage_collection_translations_collection_id_locale_pk" PRIMARY KEY("collection_id","locale")
);
--> statement-breakpoint
CREATE TABLE "homepage_collections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"villa_id" uuid NOT NULL,
	"custom_cover_image_key" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "menu_item_translations" (
	"menu_item_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "menu_item_translations_menu_item_id_locale_pk" PRIMARY KEY("menu_item_id","locale")
);
--> statement-breakpoint
CREATE TABLE "menu_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"parent_id" uuid,
	"source_type" "menu_source_type" DEFAULT 'custom' NOT NULL,
	"source_id" uuid,
	"href" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "menu_items_not_own_parent" CHECK ("menu_items"."parent_id" IS NULL OR "menu_items"."parent_id" <> "menu_items"."id"),
	CONSTRAINT "menu_items_source" CHECK (("menu_items"."source_type" = 'custom' AND "menu_items"."href" IS NOT NULL) OR ("menu_items"."source_type" <> 'custom' AND "menu_items"."source_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "offer_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"full_name" text NOT NULL,
	"phone" text NOT NULL,
	"email" text,
	"start_date" date,
	"end_date" date,
	"adults" smallint DEFAULT 1 NOT NULL,
	"children" smallint DEFAULT 0 NOT NULL,
	"travel_group" text,
	"budget_min" integer,
	"budget_max" integer,
	"budget_currency" "currency" DEFAULT 'TRY' NOT NULL,
	"region_tokens" text[] DEFAULT '{}' NOT NULL,
	"villa_type_tokens" text[] DEFAULT '{}' NOT NULL,
	"feature_tokens" text[] DEFAULT '{}' NOT NULL,
	"note" text,
	"status" "offer_request_status" DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "offer_requests_dates" CHECK ("offer_requests"."start_date" IS NULL OR "offer_requests"."end_date" IS NULL OR "offer_requests"."end_date" > "offer_requests"."start_date"),
	CONSTRAINT "offer_requests_people" CHECK ("offer_requests"."adults" >= 1 AND "offer_requests"."children" >= 0),
	CONSTRAINT "offer_requests_budget" CHECK ("offer_requests"."budget_min" IS NULL OR "offer_requests"."budget_max" IS NULL OR "offer_requests"."budget_max" >= "offer_requests"."budget_min")
);
--> statement-breakpoint
CREATE TABLE "page_translations" (
	"page_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"title" text NOT NULL,
	"slug" text NOT NULL,
	"excerpt" text,
	"body" text,
	"sections" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"seo_title" text,
	"seo_description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "page_translations_page_id_locale_pk" PRIMARY KEY("page_id","locale"),
	CONSTRAINT "page_translations_slug_format" CHECK ("page_translations"."slug" IS NULL OR (char_length("page_translations"."slug") BETWEEN 1 AND 160 AND "page_translations"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')),
	CONSTRAINT "page_translations_sections_array" CHECK (jsonb_typeof("page_translations"."sections") = 'array')
);
--> statement-breakpoint
CREATE TABLE "pages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cover_image_key" text,
	"is_active" boolean DEFAULT false NOT NULL,
	"noindex" boolean DEFAULT false NOT NULL,
	"show_in_menu" boolean DEFAULT false NOT NULL,
	"menu_parent_id" uuid,
	"menu_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shared_favorite_lists" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token" text NOT NULL,
	"villa_ids" uuid[] NOT NULL,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shared_favorite_lists_size" CHECK (cardinality("shared_favorite_lists"."villa_ids") BETWEEN 1 AND 100)
);
--> statement-breakpoint
CREATE TABLE "shared_villa_lists" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token" text NOT NULL,
	"title" text,
	"note" text,
	"villa_ids" uuid[] NOT NULL,
	"search_params" jsonb,
	"created_by_user_id" uuid,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shared_villa_lists_size" CHECK (cardinality("shared_villa_lists"."villa_ids") BETWEEN 1 AND 200)
);
--> statement-breakpoint
CREATE TABLE "site_popup" (
	"id" smallint PRIMARY KEY DEFAULT 1 NOT NULL,
	"is_enabled" boolean DEFAULT false NOT NULL,
	"display_scope" "popup_display_scope" DEFAULT 'home' NOT NULL,
	"dismiss_duration" "popup_dismiss_duration" DEFAULT 'session' NOT NULL,
	"image_key" text,
	"show_button" boolean DEFAULT true NOT NULL,
	"button_url" text,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_popup_singleton" CHECK ("site_popup"."id" = 1),
	CONSTRAINT "site_popup_window" CHECK ("site_popup"."starts_at" IS NULL OR "site_popup"."ends_at" IS NULL OR "site_popup"."ends_at" > "site_popup"."starts_at")
);
--> statement-breakpoint
CREATE TABLE "site_popup_translations" (
	"popup_id" smallint NOT NULL,
	"locale" text NOT NULL,
	"title" text,
	"description" text,
	"highlight_text" text,
	"button_text" text,
	"stats" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_popup_translations_popup_id_locale_pk" PRIMARY KEY("popup_id","locale"),
	CONSTRAINT "site_popup_translations_stats_array" CHECK (jsonb_typeof("site_popup_translations"."stats") = 'array'),
	CONSTRAINT "site_popup_translations_lengths" CHECK (coalesce(char_length("site_popup_translations"."title"), 0) <= 120 AND coalesce(char_length("site_popup_translations"."description"), 0) <= 600)
);
--> statement-breakpoint
CREATE TABLE "url_redirects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_kind" "redirect_entity_kind" NOT NULL,
	"entity_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"old_slug" text NOT NULL,
	"status_code" smallint DEFAULT 308 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "url_redirects_status" CHECK ("url_redirects"."status_code" IN (301, 308)),
	CONSTRAINT "url_redirects_old_slug_format" CHECK ("url_redirects"."old_slug" IS NULL OR (char_length("url_redirects"."old_slug") BETWEEN 1 AND 160 AND "url_redirects"."old_slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'))
);
--> statement-breakpoint
CREATE TABLE "villa_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"villa_id" uuid NOT NULL,
	"guest_name" text NOT NULL,
	"rating" smallint NOT NULL,
	"comment" text NOT NULL,
	"stay_date" date,
	"is_approved" boolean DEFAULT false NOT NULL,
	"is_featured" boolean DEFAULT false NOT NULL,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "villa_reviews_rating" CHECK ("villa_reviews"."rating" BETWEEN 1 AND 5)
);
--> statement-breakpoint
CREATE TABLE "villa_zip_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"villa_id" uuid NOT NULL,
	"token" text NOT NULL,
	"created_by_user_id" uuid,
	"download_count" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "villa_zip_links_downloads_nonneg" CHECK ("villa_zip_links"."download_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "villa_license_check_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"trigger" "license_run_trigger" DEFAULT 'full' NOT NULL,
	"status" "license_run_status" DEFAULT 'queued' NOT NULL,
	"started_by_user_id" uuid,
	"lease_owner" text,
	"lease_until" timestamp with time zone,
	"total_documents" integer DEFAULT 0 NOT NULL,
	"processed_documents" integer DEFAULT 0 NOT NULL,
	"valid_count" integer DEFAULT 0 NOT NULL,
	"not_found_count" integer DEFAULT 0 NOT NULL,
	"invalid_count" integer DEFAULT 0 NOT NULL,
	"check_failed_count" integer DEFAULT 0 NOT NULL,
	"abort_reason" text,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "villa_license_check_runs_progress" CHECK ("villa_license_check_runs"."processed_documents" BETWEEN 0 AND greatest("villa_license_check_runs"."total_documents", 0))
);
--> statement-breakpoint
CREATE TABLE "villa_license_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"villa_id" uuid NOT NULL,
	"document_number_raw" text NOT NULL,
	"document_number_normalized" text,
	"result_status" "license_check_result",
	"previous_status" "license_status",
	"reason_code" text,
	"http_status" integer,
	"response_sha256" text,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"claimed_at" timestamp with time zone,
	"checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "villa_license_checks_doc_raw_len" CHECK (char_length("villa_license_checks"."document_number_raw") <= 64)
);
--> statement-breakpoint
CREATE TABLE "villa_license_states" (
	"villa_id" uuid PRIMARY KEY NOT NULL,
	"document_number_normalized" text,
	"current_status" "license_status" DEFAULT 'UNCHECKED' NOT NULL,
	"previous_status" "license_status",
	"status_changed_at" timestamp with time zone,
	"first_valid_at" timestamp with time zone,
	"last_valid_at" timestamp with time zone,
	"last_checked_at" timestamp with time zone,
	"last_success_at" timestamp with time zone,
	"last_result_status" "license_check_result",
	"last_reason_code" text,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"consecutive_not_found" integer DEFAULT 0 NOT NULL,
	"consecutive_invalid" integer DEFAULT 0 NOT NULL,
	"last_check_id" uuid,
	"review_state" "license_review_state" DEFAULT 'ok' NOT NULL,
	"review_reason" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mail_outbox" ADD CONSTRAINT "mail_outbox_locale_locales_code_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_settings" ADD CONSTRAINT "site_settings_default_locale_locales_code_fk" FOREIGN KEY ("default_locale") REFERENCES "public"."locales"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_settings_translations" ADD CONSTRAINT "site_settings_translations_settings_id_site_settings_id_fk" FOREIGN KEY ("settings_id") REFERENCES "public"."site_settings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_settings_translations" ADD CONSTRAINT "site_settings_translations_locale_locales_code_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_key_permissions_key_fk" FOREIGN KEY ("permission_key") REFERENCES "public"."permissions"("key") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_granted_by_user_id_users_id_fk" FOREIGN KEY ("granted_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "totp_recovery_codes" ADD CONSTRAINT "totp_recovery_codes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_permission_overrides" ADD CONSTRAINT "user_permission_overrides_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_permission_overrides" ADD CONSTRAINT "user_permission_overrides_permission_key_permissions_key_fk" FOREIGN KEY ("permission_key") REFERENCES "public"."permissions"("key") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_permission_overrides" ADD CONSTRAINT "user_permission_overrides_granted_by_user_id_users_id_fk" FOREIGN KEY ("granted_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "public"."roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_granted_by_user_id_users_id_fk" FOREIGN KEY ("granted_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_tokens" ADD CONSTRAINT "user_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_tokens" ADD CONSTRAINT "user_tokens_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feature_translations" ADD CONSTRAINT "feature_translations_feature_id_features_id_fk" FOREIGN KEY ("feature_id") REFERENCES "public"."features"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feature_translations" ADD CONSTRAINT "feature_translations_locale_locales_code_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "house_rule_translations" ADD CONSTRAINT "house_rule_translations_rule_id_house_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."house_rules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "house_rule_translations" ADD CONSTRAINT "house_rule_translations_locale_locales_code_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_inclusion_translations" ADD CONSTRAINT "price_inclusion_translations_inclusion_id_price_inclusions_id_fk" FOREIGN KEY ("inclusion_id") REFERENCES "public"."price_inclusions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_inclusion_translations" ADD CONSTRAINT "price_inclusion_translations_locale_locales_code_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "region_translations" ADD CONSTRAINT "region_translations_region_id_regions_id_fk" FOREIGN KEY ("region_id") REFERENCES "public"."regions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "region_translations" ADD CONSTRAINT "region_translations_locale_locales_code_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "regions" ADD CONSTRAINT "regions_parent_id_regions_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."regions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_type_translations" ADD CONSTRAINT "villa_type_translations_type_id_villa_types_id_fk" FOREIGN KEY ("type_id") REFERENCES "public"."villa_types"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_type_translations" ADD CONSTRAINT "villa_type_translations_locale_locales_code_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_distances" ADD CONSTRAINT "villa_distances_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_feature_links" ADD CONSTRAINT "villa_feature_links_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_feature_links" ADD CONSTRAINT "villa_feature_links_feature_id_features_id_fk" FOREIGN KEY ("feature_id") REFERENCES "public"."features"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_image_translations" ADD CONSTRAINT "villa_image_translations_image_id_villa_images_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."villa_images"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_image_translations" ADD CONSTRAINT "villa_image_translations_locale_locales_code_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_images" ADD CONSTRAINT "villa_images_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_inclusion_links" ADD CONSTRAINT "villa_inclusion_links_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_inclusion_links" ADD CONSTRAINT "villa_inclusion_links_inclusion_id_price_inclusions_id_fk" FOREIGN KEY ("inclusion_id") REFERENCES "public"."price_inclusions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_pools" ADD CONSTRAINT "villa_pools_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_rule_links" ADD CONSTRAINT "villa_rule_links_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_rule_links" ADD CONSTRAINT "villa_rule_links_rule_id_house_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."house_rules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_translations" ADD CONSTRAINT "villa_translations_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_translations" ADD CONSTRAINT "villa_translations_locale_locales_code_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_type_links" ADD CONSTRAINT "villa_type_links_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_type_links" ADD CONSTRAINT "villa_type_links_type_id_villa_types_id_fk" FOREIGN KEY ("type_id") REFERENCES "public"."villa_types"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_videos" ADD CONSTRAINT "villa_videos_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villas" ADD CONSTRAINT "villas_region_id_regions_id_fk" FOREIGN KEY ("region_id") REFERENCES "public"."regions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villas" ADD CONSTRAINT "villas_owner_id_property_owners_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."property_owners"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exchange_rates" ADD CONSTRAINT "exchange_rates_manual_set_by_user_id_users_id_fk" FOREIGN KEY ("manual_set_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_discounts" ADD CONSTRAINT "villa_discounts_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_prices" ADD CONSTRAINT "villa_prices_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_calendar_events" ADD CONSTRAINT "external_calendar_events_source_id_external_calendar_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."external_calendar_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_calendar_events" ADD CONSTRAINT "external_calendar_events_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_calendar_sources" ADD CONSTRAINT "external_calendar_sources_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kiraligim_connections" ADD CONSTRAINT "kiraligim_connections_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kiraligim_connections" ADD CONSTRAINT "kiraligim_connections_source_id_external_calendar_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."external_calendar_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "short_gaps" ADD CONSTRAINT "short_gaps_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_blocks" ADD CONSTRAINT "villa_blocks_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_blocks" ADD CONSTRAINT "villa_blocks_reservation_id_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."reservations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_blocks" ADD CONSTRAINT "villa_blocks_external_event_id_external_calendar_events_id_fk" FOREIGN KEY ("external_event_id") REFERENCES "public"."external_calendar_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_blocks" ADD CONSTRAINT "villa_blocks_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_payment_method_id_payment_methods_id_fk" FOREIGN KEY ("payment_method_id") REFERENCES "public"."payment_methods"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_method_translations" ADD CONSTRAINT "payment_method_translations_payment_method_id_payment_methods_id_fk" FOREIGN KEY ("payment_method_id") REFERENCES "public"."payment_methods"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_method_translations" ADD CONSTRAINT "payment_method_translations_locale_locales_code_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation_payments" ADD CONSTRAINT "reservation_payments_reservation_id_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."reservations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation_payments" ADD CONSTRAINT "reservation_payments_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation_payments" ADD CONSTRAINT "reservation_payments_voided_by_user_id_users_id_fk" FOREIGN KEY ("voided_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation_share_links" ADD CONSTRAINT "reservation_share_links_reservation_id_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."reservations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation_share_links" ADD CONSTRAINT "reservation_share_links_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation_status_history" ADD CONSTRAINT "reservation_status_history_reservation_id_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."reservations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservation_status_history" ADD CONSTRAINT "reservation_status_history_changed_by_user_id_users_id_fk" FOREIGN KEY ("changed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_locale_locales_code_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_payment_method_id_payment_methods_id_fk" FOREIGN KEY ("payment_method_id") REFERENCES "public"."payment_methods"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_post_translations" ADD CONSTRAINT "blog_post_translations_post_id_blog_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."blog_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blog_post_translations" ADD CONSTRAINT "blog_post_translations_locale_locales_code_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discount_collection_translations" ADD CONSTRAINT "discount_collection_translations_collection_id_discount_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."discount_collections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discount_collection_translations" ADD CONSTRAINT "discount_collection_translations_locale_locales_code_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discount_collections" ADD CONSTRAINT "discount_collections_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "faq_translations" ADD CONSTRAINT "faq_translations_faq_id_faqs_id_fk" FOREIGN KEY ("faq_id") REFERENCES "public"."faqs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "faq_translations" ADD CONSTRAINT "faq_translations_locale_locales_code_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "homepage_collection_translations" ADD CONSTRAINT "homepage_collection_translations_collection_id_homepage_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."homepage_collections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "homepage_collection_translations" ADD CONSTRAINT "homepage_collection_translations_locale_locales_code_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "homepage_collections" ADD CONSTRAINT "homepage_collections_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_item_translations" ADD CONSTRAINT "menu_item_translations_menu_item_id_menu_items_id_fk" FOREIGN KEY ("menu_item_id") REFERENCES "public"."menu_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_item_translations" ADD CONSTRAINT "menu_item_translations_locale_locales_code_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_translations" ADD CONSTRAINT "page_translations_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "page_translations" ADD CONSTRAINT "page_translations_locale_locales_code_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_villa_lists" ADD CONSTRAINT "shared_villa_lists_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_popup_translations" ADD CONSTRAINT "site_popup_translations_popup_id_site_popup_id_fk" FOREIGN KEY ("popup_id") REFERENCES "public"."site_popup"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_popup_translations" ADD CONSTRAINT "site_popup_translations_locale_locales_code_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "url_redirects" ADD CONSTRAINT "url_redirects_locale_locales_code_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_reviews" ADD CONSTRAINT "villa_reviews_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_zip_links" ADD CONSTRAINT "villa_zip_links_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_zip_links" ADD CONSTRAINT "villa_zip_links_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_license_check_runs" ADD CONSTRAINT "villa_license_check_runs_started_by_user_id_users_id_fk" FOREIGN KEY ("started_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_license_checks" ADD CONSTRAINT "villa_license_checks_run_id_villa_license_check_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."villa_license_check_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_license_checks" ADD CONSTRAINT "villa_license_checks_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_license_states" ADD CONSTRAINT "villa_license_states_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_events_created_idx" ON "audit_events" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "audit_events_actor_idx" ON "audit_events" USING btree ("actor_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "audit_events_entity_idx" ON "audit_events" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "job_runs_job_started_idx" ON "job_runs" USING btree ("job","started_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "mail_outbox_due_idx" ON "mail_outbox" USING btree ("next_attempt_at") WHERE "mail_outbox"."status" IN ('pending', 'failed');--> statement-breakpoint
CREATE INDEX "mail_outbox_entity_idx" ON "mail_outbox" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "permissions_module_action_key" ON "permissions" USING btree ("module","action");--> statement-breakpoint
CREATE INDEX "role_permissions_permission_idx" ON "role_permissions" USING btree ("permission_key");--> statement-breakpoint
CREATE UNIQUE INDEX "roles_key_unique" ON "roles" USING btree ("key");--> statement-breakpoint
CREATE UNIQUE INDEX "roles_single_grants_all" ON "roles" USING btree ("grants_all") WHERE "roles"."grants_all";--> statement-breakpoint
CREATE UNIQUE INDEX "sessions_refresh_hash_key" ON "sessions" USING btree ("refresh_token_hash");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_family_idx" ON "sessions" USING btree ("family_id");--> statement-breakpoint
CREATE INDEX "sessions_expires_idx" ON "sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "totp_recovery_codes_user_idx" ON "totp_recovery_codes" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_roles_role_idx" ON "user_roles" USING btree ("role_id");--> statement-breakpoint
CREATE UNIQUE INDEX "user_tokens_hash_key" ON "user_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "user_tokens_user_idx" ON "user_tokens" USING btree ("user_id","purpose");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_key" ON "users" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "region_translations_locale_slug_key" ON "region_translations" USING btree ("locale","slug");--> statement-breakpoint
CREATE INDEX "regions_parent_sort_idx" ON "regions" USING btree ("parent_id","sort_order");--> statement-breakpoint
CREATE INDEX "regions_path_gin" ON "regions" USING gin ("path");--> statement-breakpoint
CREATE UNIQUE INDEX "villa_type_translations_locale_slug_key" ON "villa_type_translations" USING btree ("locale","slug");--> statement-breakpoint
CREATE INDEX "villa_distances_villa_idx" ON "villa_distances" USING btree ("villa_id","sort_order");--> statement-breakpoint
CREATE INDEX "villa_feature_links_feature_idx" ON "villa_feature_links" USING btree ("feature_id");--> statement-breakpoint
CREATE INDEX "villa_images_villa_sort_idx" ON "villa_images" USING btree ("villa_id","sort_order");--> statement-breakpoint
CREATE INDEX "villa_images_pending_idx" ON "villa_images" USING btree ("created_at") WHERE "villa_images"."status" = 'pending';--> statement-breakpoint
CREATE UNIQUE INDEX "villa_images_one_cover_per_villa" ON "villa_images" USING btree ("villa_id") WHERE "villa_images"."is_cover";--> statement-breakpoint
CREATE UNIQUE INDEX "villa_translations_locale_slug_key" ON "villa_translations" USING btree ("locale","slug");--> statement-breakpoint
CREATE INDEX "villa_translations_title_search_trgm" ON "villa_translations" USING gin ("title_search" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "villa_type_links_type_idx" ON "villa_type_links" USING btree ("type_id");--> statement-breakpoint
CREATE UNIQUE INDEX "villa_videos_villa_video_key" ON "villa_videos" USING btree ("villa_id","youtube_id");--> statement-breakpoint
CREATE INDEX "villas_visible_idx" ON "villas" USING btree ("is_active","sort_order") WHERE "villas"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "villas_region_idx" ON "villas" USING btree ("region_id");--> statement-breakpoint
CREATE INDEX "villas_owner_idx" ON "villas" USING btree ("owner_id");--> statement-breakpoint
CREATE UNIQUE INDEX "villas_private_access_token_hash_key" ON "villas" USING btree ("private_access_token_hash") WHERE "villas"."private_access_token_hash" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "villas_real_title_search_trgm" ON "villas" USING gin ("real_title_search" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "exchange_rate_history_currency_idx" ON "exchange_rate_history" USING btree ("currency","fetched_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "villa_discounts_villa_idx" ON "villa_discounts" USING btree ("villa_id");--> statement-breakpoint
CREATE INDEX "villa_prices_villa_idx" ON "villa_prices" USING btree ("villa_id");--> statement-breakpoint
CREATE UNIQUE INDEX "external_calendar_events_villa_uid_key" ON "external_calendar_events" USING btree ("villa_id","external_uid");--> statement-breakpoint
CREATE INDEX "external_calendar_events_source_idx" ON "external_calendar_events" USING btree ("source_id");--> statement-breakpoint
CREATE INDEX "external_calendar_events_last_seen_idx" ON "external_calendar_events" USING btree ("last_seen_at");--> statement-breakpoint
CREATE INDEX "external_calendar_sources_villa_idx" ON "external_calendar_sources" USING btree ("villa_id","is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "external_calendar_sources_villa_url_key" ON "external_calendar_sources" USING btree ("villa_id","ical_url") WHERE "external_calendar_sources"."ical_url" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "kiraligim_connections_current_villa_key" ON "kiraligim_connections" USING btree ("villa_id") WHERE "kiraligim_connections"."status" IN ('active', 'paused');--> statement-breakpoint
CREATE UNIQUE INDEX "kiraligim_connections_current_property_key" ON "kiraligim_connections" USING btree ("property_id") WHERE "kiraligim_connections"."status" IN ('active', 'paused');--> statement-breakpoint
CREATE INDEX "kiraligim_connections_source_idx" ON "kiraligim_connections" USING btree ("source_id");--> statement-breakpoint
CREATE INDEX "kiraligim_webhook_events_received_idx" ON "kiraligim_webhook_events" USING btree ("received_at");--> statement-breakpoint
CREATE INDEX "short_gaps_month_nights_idx" ON "short_gaps" USING btree ("month","nights");--> statement-breakpoint
CREATE INDEX "short_gaps_villa_idx" ON "short_gaps" USING btree ("villa_id");--> statement-breakpoint
CREATE UNIQUE INDEX "villa_blocks_reservation_key" ON "villa_blocks" USING btree ("reservation_id") WHERE "villa_blocks"."reservation_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "villa_blocks_external_event_key" ON "villa_blocks" USING btree ("external_event_id") WHERE "villa_blocks"."external_event_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "villa_blocks_villa_period_idx" ON "villa_blocks" USING gist ("villa_id","period");--> statement-breakpoint
CREATE INDEX "reservation_payments_reservation_idx" ON "reservation_payments" USING btree ("reservation_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "reservation_share_links_token_hash_key" ON "reservation_share_links" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "reservation_share_links_reservation_idx" ON "reservation_share_links" USING btree ("reservation_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "reservation_status_history_reservation_idx" ON "reservation_status_history" USING btree ("reservation_id","changed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "reservations_code_key" ON "reservations" USING btree ("code");--> statement-breakpoint
CREATE INDEX "reservations_villa_stay_idx" ON "reservations" USING gist ("villa_id","stay");--> statement-breakpoint
CREATE INDEX "reservations_status_created_idx" ON "reservations" USING btree ("status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "reservations_created_idx" ON "reservations" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "reservations_expiry_idx" ON "reservations" USING btree ("expires_at") WHERE "reservations"."status" = 'pending' AND "reservations"."expires_at" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "blog_post_translations_locale_slug_key" ON "blog_post_translations" USING btree ("locale","slug");--> statement-breakpoint
CREATE INDEX "blog_posts_published_idx" ON "blog_posts" USING btree ("is_active","published_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "blog_posts_category_idx" ON "blog_posts" USING btree ("category");--> statement-breakpoint
CREATE INDEX "contact_messages_created_idx" ON "contact_messages" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "contact_messages_unread_idx" ON "contact_messages" USING btree ("is_read") WHERE NOT "contact_messages"."is_read";--> statement-breakpoint
CREATE UNIQUE INDEX "discount_collections_villa_key" ON "discount_collections" USING btree ("villa_id");--> statement-breakpoint
CREATE INDEX "discount_collections_active_sort_idx" ON "discount_collections" USING btree ("is_active","sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "homepage_collections_villa_key" ON "homepage_collections" USING btree ("villa_id");--> statement-breakpoint
CREATE INDEX "homepage_collections_active_sort_idx" ON "homepage_collections" USING btree ("is_active","sort_order");--> statement-breakpoint
CREATE INDEX "menu_items_parent_idx" ON "menu_items" USING btree ("parent_id","sort_order");--> statement-breakpoint
CREATE INDEX "offer_requests_status_idx" ON "offer_requests" USING btree ("status","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "page_translations_locale_slug_key" ON "page_translations" USING btree ("locale","slug");--> statement-breakpoint
CREATE UNIQUE INDEX "shared_favorite_lists_token_key" ON "shared_favorite_lists" USING btree ("token");--> statement-breakpoint
CREATE UNIQUE INDEX "shared_villa_lists_token_key" ON "shared_villa_lists" USING btree ("token");--> statement-breakpoint
CREATE UNIQUE INDEX "url_redirects_kind_locale_slug_key" ON "url_redirects" USING btree ("entity_kind","locale","old_slug");--> statement-breakpoint
CREATE INDEX "url_redirects_entity_idx" ON "url_redirects" USING btree ("entity_kind","entity_id");--> statement-breakpoint
CREATE INDEX "villa_reviews_villa_idx" ON "villa_reviews" USING btree ("villa_id","is_approved");--> statement-breakpoint
CREATE INDEX "villa_reviews_recent_idx" ON "villa_reviews" USING btree ("created_at" DESC NULLS LAST) WHERE "villa_reviews"."is_approved";--> statement-breakpoint
CREATE UNIQUE INDEX "villa_zip_links_token_key" ON "villa_zip_links" USING btree ("token");--> statement-breakpoint
CREATE INDEX "villa_zip_links_expires_idx" ON "villa_zip_links" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "villa_license_check_runs_one_active_full" ON "villa_license_check_runs" USING btree ((true)) WHERE "villa_license_check_runs"."trigger" = 'full' AND "villa_license_check_runs"."status" IN ('queued', 'running');--> statement-breakpoint
CREATE INDEX "villa_license_check_runs_created_idx" ON "villa_license_check_runs" USING btree ("created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "villa_license_checks_run_pending_idx" ON "villa_license_checks" USING btree ("run_id","document_number_normalized") WHERE "villa_license_checks"."result_status" IS NULL;--> statement-breakpoint
CREATE INDEX "villa_license_checks_villa_idx" ON "villa_license_checks" USING btree ("villa_id","checked_at" DESC NULLS LAST);