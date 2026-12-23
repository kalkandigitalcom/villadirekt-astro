CREATE TABLE "villa_ical_exports" (
	"villa_id" uuid PRIMARY KEY NOT NULL,
	"token_hash" text NOT NULL,
	"token_encrypted" "bytea" NOT NULL,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "villa_ical_exports" ADD CONSTRAINT "villa_ical_exports_villa_id_villas_id_fk" FOREIGN KEY ("villa_id") REFERENCES "public"."villas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_ical_exports" ADD CONSTRAINT "villa_ical_exports_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "villa_ical_exports_token_hash_key" ON "villa_ical_exports" USING btree ("token_hash");