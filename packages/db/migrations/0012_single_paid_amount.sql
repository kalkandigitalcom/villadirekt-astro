-- ════════════════════════════════════════════════════════════════════
-- TEK "ALINAN TUTAR" (eski sistemle aynı: reservations.paid_amount) — kullanıcı kararı, 22.11.2026
--   - paid_try_minor yönetici tarafından doğrudan girilir (>= 0; onaylıda > 0 — mevcut CHECK'ler).
--   - 0009'daki "yapılmış ön ödeme / kapıda ödeme" sütunları artık kullanılmaz; SİLİNMEZ. Değerleri
--     zaten paid_try_minor'a eşittir (0010/0011), bu yüzden hiçbir tutar değişmez.
--   - Ödeme defteri (reservation_payments) ve depozito hareket sütunları kapalı kalır; kayıtlar korunur.
--   - Bu güncelleme hiçbir satırı DEĞİŞTİRMEZ; yalnız tetikleyici fonksiyonu yeniden tanımlanır.
-- ════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION reservations_money_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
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
