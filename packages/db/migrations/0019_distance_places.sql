-- Mesafe yerleri kataloğu + villa mesafelerinin sayı/birim biçimine dönüştürülmesi (kullanıcı onayıyla):
-- eski serbest metin yer adları kataloğa eklenir, "500 m" / "1,5 km" gibi değerler sayıya çevrilir;
-- sayıya çevrilemeyen satırlar (birimsiz, "5 dk" vb.) silinir.
CREATE TABLE "distance_place_translations" (
	"place_id" uuid NOT NULL,
	"locale" text NOT NULL,
	"title" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "distance_place_translations_place_id_locale_pk" PRIMARY KEY("place_id","locale")
);--> statement-breakpoint
CREATE TABLE "distance_places" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "distance_place_translations" ADD CONSTRAINT "distance_place_translations_place_id_distance_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."distance_places"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "distance_place_translations" ADD CONSTRAINT "distance_place_translations_locale_locales_code_fk" FOREIGN KEY ("locale") REFERENCES "public"."locales"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "villa_distances" ADD COLUMN "place_id" uuid;--> statement-breakpoint
ALTER TABLE "villa_distances" ADD COLUMN "value" numeric(9, 2);--> statement-breakpoint
ALTER TABLE "villa_distances" ADD COLUMN "unit" text;--> statement-breakpoint
WITH t AS MATERIALIZED (
  SELECT gen_random_uuid() AS id, title, row_number() OVER (ORDER BY title)::int AS ord
  FROM (SELECT DISTINCT btrim("title") AS title FROM "villa_distances" WHERE btrim("title") <> '') d
), ins AS (
  INSERT INTO "distance_places" ("id", "sort_order") SELECT id, ord FROM t RETURNING id
)
INSERT INTO "distance_place_translations" ("place_id", "locale", "title")
SELECT t.id, coalesce((SELECT "default_locale" FROM "site_settings" LIMIT 1), 'tr'), t.title
FROM t
WHERE EXISTS (SELECT 1 FROM ins WHERE ins.id = t.id);--> statement-breakpoint
UPDATE "villa_distances" d SET
  "place_id" = tr."place_id",
  "value" = CASE
    WHEN x.num IS NOT NULL AND x.num::numeric > 0 AND x.num::numeric < 10000000 THEN x.num::numeric
  END,
  "unit" = CASE
    WHEN x.txt ~ '[0-9]\s*(km|kilometre|kilometer)' THEN 'km'
    WHEN x.txt ~ '[0-9]\s*(m|mt|metre|meter)(\s|\.|''|$)' THEN 'm'
  END
FROM (
  SELECT "id", lower(replace(btrim("distance"), ',', '.')) AS txt,
         substring(lower(replace(btrim("distance"), ',', '.')) FROM '^~?\s*([0-9]+(\.[0-9]+)?)') AS num
  FROM "villa_distances"
) x, "distance_place_translations" tr
WHERE x."id" = d."id"
  AND tr."title" = btrim(d."title")
  AND tr."locale" = coalesce((SELECT "default_locale" FROM "site_settings" LIMIT 1), 'tr');--> statement-breakpoint
DELETE FROM "villa_distances" WHERE "place_id" IS NULL OR "value" IS NULL OR "unit" IS NULL;--> statement-breakpoint
ALTER TABLE "villa_distances" ALTER COLUMN "place_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "villa_distances" ALTER COLUMN "value" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "villa_distances" ALTER COLUMN "unit" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "villa_distances" ADD CONSTRAINT "villa_distances_place_id_distance_places_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."distance_places"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "villa_distances_place_idx" ON "villa_distances" USING btree ("place_id");--> statement-breakpoint
ALTER TABLE "villa_distances" DROP COLUMN "title";--> statement-breakpoint
ALTER TABLE "villa_distances" DROP COLUMN "distance";--> statement-breakpoint
ALTER TABLE "villa_distances" ADD CONSTRAINT "villa_distances_value_positive" CHECK ("villa_distances"."value" > 0);--> statement-breakpoint
ALTER TABLE "villa_distances" ADD CONSTRAINT "villa_distances_unit" CHECK ("villa_distances"."unit" in ('km', 'm'));
--> statement-breakpoint
CREATE TRIGGER distance_places_set_updated_at BEFORE UPDATE ON public.distance_places FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER distance_place_translations_set_updated_at BEFORE UPDATE ON public.distance_place_translations FOR EACH ROW EXECUTE FUNCTION set_updated_at();
