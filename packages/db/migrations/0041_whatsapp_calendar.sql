CREATE TABLE "whatsapp_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"token_hash" text NOT NULL,
	"last_seen_at" timestamp with time zone,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "whatsapp_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"external_id" text NOT NULL,
	"name" text NOT NULL,
	"villa_id" uuid,
	"paired_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "whatsapp_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid,
	"villa_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"part" smallint DEFAULT 0 NOT NULL,
	"sender" text,
	"body" text NOT NULL,
	"sent_at" timestamp with time zone NOT NULL,
	"kind" text NOT NULL,
	"period" daterange,
	"sure" boolean DEFAULT true NOT NULL,
	"status" text NOT NULL,
	"block_ids" uuid[] DEFAULT '{}' NOT NULL,
	"decided_by_user_id" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "whatsapp_requests_kind" CHECK ("whatsapp_requests"."kind" IN ('close', 'open', 'option', 'unclear', 'ignore')),
	CONSTRAINT "whatsapp_requests_status" CHECK ("whatsapp_requests"."status" IN ('pending', 'applied', 'dismissed', 'undone', 'ignored'))
);
--> statement-breakpoint
ALTER TABLE "site_settings" ADD COLUMN "whatsapp_calendar_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "whatsapp_devices" ADD CONSTRAINT "whatsapp_devices_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_groups" ADD CONSTRAINT "whatsapp_groups_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_requests" ADD CONSTRAINT "whatsapp_requests_group_id_whatsapp_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."whatsapp_groups"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_requests" ADD CONSTRAINT "whatsapp_requests_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "whatsapp_requests" ADD CONSTRAINT "whatsapp_requests_decided_by_user_id_users_id_fk" FOREIGN KEY ("decided_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "whatsapp_devices_token_hash_key" ON "whatsapp_devices" USING btree ("token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "whatsapp_groups_external_key" ON "whatsapp_groups" USING btree ("external_id");--> statement-breakpoint
CREATE INDEX "whatsapp_groups_villa_idx" ON "whatsapp_groups" USING btree ("villa_id");--> statement-breakpoint
CREATE UNIQUE INDEX "whatsapp_requests_external_key" ON "whatsapp_requests" USING btree ("external_id","part");--> statement-breakpoint
CREATE INDEX "whatsapp_requests_status_idx" ON "whatsapp_requests" USING btree ("status","sent_at");--> statement-breakpoint
CREATE INDEX "whatsapp_requests_villa_idx" ON "whatsapp_requests" USING btree ("villa_id");--> statement-breakpoint
CREATE TRIGGER whatsapp_groups_set_updated_at BEFORE UPDATE ON public.whatsapp_groups FOR EACH ROW EXECUTE FUNCTION set_updated_at();
