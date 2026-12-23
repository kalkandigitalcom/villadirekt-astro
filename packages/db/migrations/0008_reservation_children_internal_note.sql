ALTER TABLE "reservations" ADD COLUMN "children" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN "internal_note" text;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_children_valid" CHECK ("reservations"."children" >= 0 AND ("reservations"."guests" IS NULL OR "reservations"."children" < "reservations"."guests"));