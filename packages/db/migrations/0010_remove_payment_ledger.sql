-- ════════════════════════════════════════════════════════════════════
-- ÖDEME DEFTERİ KALDIRILDI (kullanıcı kararı, 22.11.2026)
--   - Rezervasyonun alınan tutarı artık formdaki iki alandan hesaplanır:
--       paid_try_minor = prepayment_paid_try_minor + on_arrival_paid_try_minor
--   - Defter tablosu (reservation_payments) ve içindeki kayıtlar SİLİNMEZ; yalnız yeni kayıt alınmaz.
--   - Defterle alınmış tutarlar korunur: elle girilen alanlar boşsa defter toplamı "yapılmış ön ödeme"ye aktarılır
--     (alınan tutar değişmez; onaylı rezervasyonların ödeme şartı bozulmaz).
--   - Depozito hareketleri (alındı/iade/kesildi) artık girilmez; mevcut değerler olduğu gibi kalır.
-- ════════════════════════════════════════════════════════════════════

-- 1) Mevcut alınan tutarı koru: yalnız elle girilen alanları boş olan ve defterden ödemesi olan kayıtlar.
UPDATE reservations
   SET prepayment_paid_try_minor = paid_try_minor
 WHERE paid_try_minor > 0
   AND prepayment_paid_try_minor = 0
   AND on_arrival_paid_try_minor = 0;
--> statement-breakpoint

-- 2) Alınan tutar elle girilen iki alandan türetilir (doğrudan yazılamaz); depozito alanları yine korunur.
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
--> statement-breakpoint

-- 3) Defter kapalı: yeni kayıt ve iptal alınmaz; mevcut satırlar silinemez/değiştirilemez (veri korunur).
CREATE OR REPLACE FUNCTION reservation_payments_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'reservation_payments_disabled'
    USING ERRCODE = '42501', DETAIL = 'Ödeme defteri kaldırıldı; tutarlar rezervasyon formundan girilir';
END
$$;
--> statement-breakpoint

-- 4) Defter tetikleyicisi artık hiçbir zaman çalışmaz (yazım engelli); alınan tutarı ezmemesi için kaldırılır.
DROP TRIGGER IF EXISTS reservation_payments_apply ON reservation_payments;
