-- ════════════════════════════════════════════════════════════════════
-- İKİ "YAPILMIŞ" ÖDEME ALANI (kullanıcı kararı, 23.11.2026)
--   - Yapılmış ön ödeme (prepayment_paid_try_minor) ve yapılmış kapıda ödeme (on_arrival_paid_try_minor)
--     yönetici tarafından ayrı ayrı girilir; toplam alınan tutar (paid_try_minor) HER ZAMAN ikisinin
--     toplamıdır (tetikleyici hesaplar; elle yazılan paid_try_minor yok sayılır).
--   - Mevcut kayıtlar: toplamı tutmayan satırlarda alınan tutarın TAMAMI yapılmış ön ödemeye yazılır,
--     kapıda 0 (kullanıcı kararı). Toplam alınan tutar hiçbir satırda DEĞİŞMEZ; satır silinmez.
--   - Ödeme defteri ve depozito hareket sütunları kapalı kalır (0010/0012).
-- ════════════════════════════════════════════════════════════════════

-- 1) Mevcut alınan tutarı ön ödemeye taşı (yalnız toplamı tutmayan satırlar; paid_try_minor aynı kalır)
UPDATE reservations
   SET prepayment_paid_try_minor = paid_try_minor,
       on_arrival_paid_try_minor = 0
 WHERE prepayment_paid_try_minor + on_arrival_paid_try_minor <> paid_try_minor;
--> statement-breakpoint

-- 2) Toplam alınan = yapılmış ön ödeme + yapılmış kapıda ödeme (tetikleyici; depozito ve silinmiş villa
--    kuralları 0012'deki gibi)
CREATE OR REPLACE FUNCTION reservations_money_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.paid_try_minor := NEW.prepayment_paid_try_minor + NEW.on_arrival_paid_try_minor;
  IF TG_OP = 'INSERT' THEN
    IF NEW.deposit_received_try_minor <> 0 OR NEW.deposit_returned_try_minor <> 0
       OR NEW.deposit_withheld_try_minor <> 0 THEN
      RAISE EXCEPTION 'reservation_deposit_readonly' USING ERRCODE = '42501';
    END IF;
  ELSIF pg_trigger_depth() <= 1 AND (
       NEW.deposit_received_try_minor IS DISTINCT FROM OLD.deposit_received_try_minor
    OR NEW.deposit_returned_try_minor IS DISTINCT FROM OLD.deposit_returned_try_minor
    OR NEW.deposit_withheld_try_minor IS DISTINCT FROM OLD.deposit_withheld_try_minor) THEN
    RAISE EXCEPTION 'reservation_deposit_readonly' USING ERRCODE = '42501';
  END IF;
  IF (TG_OP = 'INSERT' OR NEW.villa_id IS DISTINCT FROM OLD.villa_id)
     AND EXISTS (SELECT 1 FROM villas v WHERE v.id = NEW.villa_id AND v.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'reservation_villa_deleted' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
