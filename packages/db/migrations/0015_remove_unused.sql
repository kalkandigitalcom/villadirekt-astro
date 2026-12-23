-- ════════════════════════════════════════════════════════════════════
-- KULLANILMAYAN YAPILAR KALDIRILDI (kullanıcı kararı, 23.11.2026; yerel ortam, veriler silinir)
--   - Rezervasyon özel fiyatı: custom_price, custom_price_note
--   - Ödeme defteri: reservation_payments tablosu, tetikleyici fonksiyonları, ledger_entry_kind türü
--   - Depozito hareketleri: deposit_received/returned/withheld (hasar depozitosu bilgi tutarı kalır)
--   - 48 saatte otomatik ret: expires_at, dizini ve kuralı
-- Tutarlar (toplam, ön ödeme, kapıda, alınan, komisyon, depozito bilgisi) değişmez.
-- ════════════════════════════════════════════════════════════════════

-- 1) Para tetikleyicisi: depozito hareket kuralı çıkarılır (sütunlar siliniyor). Alınan tutar = iki alan.
CREATE OR REPLACE FUNCTION reservations_money_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.paid_try_minor := NEW.prepayment_paid_try_minor + NEW.on_arrival_paid_try_minor;
  IF (TG_OP = 'INSERT' OR NEW.villa_id IS DISTINCT FROM OLD.villa_id)
     AND EXISTS (SELECT 1 FROM villas v WHERE v.id = NEW.villa_id AND v.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'reservation_villa_deleted' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
DROP TABLE "reservation_payments" CASCADE;--> statement-breakpoint
ALTER TABLE "reservations" DROP CONSTRAINT "reservations_expiry_public_only";--> statement-breakpoint
ALTER TABLE "reservations" DROP CONSTRAINT "reservations_deposit_balance";--> statement-breakpoint
DROP INDEX "reservations_expiry_idx";--> statement-breakpoint
ALTER TABLE "reservations" DROP COLUMN "deposit_received_try_minor";--> statement-breakpoint
ALTER TABLE "reservations" DROP COLUMN "deposit_returned_try_minor";--> statement-breakpoint
ALTER TABLE "reservations" DROP COLUMN "deposit_withheld_try_minor";--> statement-breakpoint
ALTER TABLE "reservations" DROP COLUMN "custom_price";--> statement-breakpoint
ALTER TABLE "reservations" DROP COLUMN "custom_price_note";--> statement-breakpoint
ALTER TABLE "reservations" DROP COLUMN "expires_at";--> statement-breakpoint
DROP TYPE "public"."ledger_entry_kind";
--> statement-breakpoint
DROP FUNCTION IF EXISTS reservation_payments_guard();
--> statement-breakpoint
DROP FUNCTION IF EXISTS reservation_payments_apply();
