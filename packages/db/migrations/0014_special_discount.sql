-- Rezervasyona özel indirim (emlak sahibi / firma); mevcut kayıtlarda 0 (tutarlar değişmez).
ALTER TABLE "reservations" ADD COLUMN "owner_discount_try_minor" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "reservations" ADD COLUMN "company_discount_try_minor" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_special_discount_nonneg" CHECK ("reservations"."owner_discount_try_minor" >= 0 AND "reservations"."company_discount_try_minor" >= 0);