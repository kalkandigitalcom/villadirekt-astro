-- Bekleyen (onaylanmamış) rezervasyon talebi takvimi KAPATMAZ (site sahibinin kararı).
--  * `villa_blocks`'ta yalnız ONAYLI rezervasyonun bloğu olur (sahip ve harici bloklar aynen).
--  * Aynı tarihlere birden çok bekleyen talep olabilir; bekleyen talep yalnız dolu (blok) tarihlere giremez.
--  * Onayda blok yazılır (çakışma veritabanında reddedilir); çakışan bekleyenleri uygulama aynı işlemde reddeder.
--  * iCal dışa aktarım blokları okuduğu için yalnız onaylı rezervasyonlar dışarı gider.

-- 1. Rezervasyon → blok senkronu: yalnız confirmed.
CREATE OR REPLACE FUNCTION reservations_sync_block() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'confirmed' THEN
    -- Blok varsa yalnız tarih/villa değiştiyse güncellenir (sonradan eklenen harici olay mevcut onaylı
    -- rezervasyonun düzenlenmesini engellemez; takvimde uyarı olarak gösterilir).
    IF EXISTS (SELECT 1 FROM villa_blocks WHERE reservation_id = NEW.id) THEN
      UPDATE villa_blocks SET villa_id = NEW.villa_id, period = NEW.stay
       WHERE reservation_id = NEW.id
         AND (villa_id IS DISTINCT FROM NEW.villa_id OR period IS DISTINCT FROM NEW.stay);
    ELSE
      INSERT INTO villa_blocks (id, villa_id, period, kind, reservation_id)
      VALUES (NEW.id, NEW.villa_id, NEW.stay, 'reservation', NEW.id);
    END IF;
  ELSE
    DELETE FROM villa_blocks WHERE reservation_id = NEW.id;
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint

-- 2. Blok koruyucusu: rezervasyon bloğu yalnız onaylı rezervasyona ait olabilir.
CREATE OR REPLACE FUNCTION villa_blocks_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('villa_blocks:' || NEW.villa_id::text, 0));

  IF NEW.kind = 'reservation' AND NOT EXISTS (
    SELECT 1 FROM reservations r
     WHERE r.id = NEW.reservation_id
       AND r.villa_id = NEW.villa_id
       AND r.stay = NEW.period
       AND r.status = 'confirmed'
  ) THEN
    RAISE EXCEPTION 'villa_blocks_reservation_mismatch'
      USING ERRCODE = '23514', DETAIL = format('reservation %s', NEW.reservation_id);
  END IF;

  IF NEW.kind = 'external' AND NOT EXISTS (
    SELECT 1 FROM external_calendar_events e
     WHERE e.id = NEW.external_event_id
       AND e.villa_id = NEW.villa_id
       AND e.period = NEW.period
       AND e.is_active
  ) THEN
    RAISE EXCEPTION 'villa_blocks_external_mismatch'
      USING ERRCODE = '23514', DETAIL = format('event %s', NEW.external_event_id);
  END IF;

  IF NEW.kind <> 'external' AND EXISTS (
    SELECT 1 FROM villa_blocks b
     WHERE b.villa_id = NEW.villa_id
       AND b.kind = 'external'
       AND b.period && NEW.period
       AND b.id <> NEW.id
  ) THEN
    RAISE EXCEPTION 'villa_blocks_external_conflict'
      USING ERRCODE = '23P01', DETAIL = format('villa %s, dönem %s', NEW.villa_id, NEW.period);
  END IF;

  RETURN NEW;
END
$$;
--> statement-breakpoint

-- 3. Bekleyen talep dolu tarihe giremez (yeni kayıt, yeniden açma, tarih/villa değişikliği). Diğer bekleyenler
--    engel değildir. Villa kilidi blok koruyucusuyla aynı anahtar: eşzamanlı onay ile sıraya girer.
CREATE OR REPLACE FUNCTION reservations_pending_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> 'pending' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'pending'
     AND OLD.stay = NEW.stay AND OLD.villa_id = NEW.villa_id THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('villa_blocks:' || NEW.villa_id::text, 0));
  IF EXISTS (
    SELECT 1 FROM villa_blocks b
     WHERE b.villa_id = NEW.villa_id
       AND b.period && NEW.stay
       AND b.reservation_id IS DISTINCT FROM NEW.id
  ) THEN
    RAISE EXCEPTION 'reservation_dates_unavailable'
      USING ERRCODE = '23P01', DETAIL = format('villa %s, dönem %s', NEW.villa_id, NEW.stay);
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER reservations_pending_guard
  BEFORE INSERT OR UPDATE OF status, stay, villa_id ON reservations
  FOR EACH ROW EXECUTE FUNCTION reservations_pending_guard();
--> statement-breakpoint

-- 4. Dönüşüm: mevcut bekleyen rezervasyonların blokları kaldırılır (rezervasyonların kendisi değişmez).
DELETE FROM villa_blocks b
 USING reservations r
 WHERE b.reservation_id = r.id
   AND b.kind = 'reservation'
   AND r.status = 'pending';
