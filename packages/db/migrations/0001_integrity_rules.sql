-- ════════════════════════════════════════════════════════════════════
-- 0001 — VERİ BÜTÜNLÜĞÜ KURALLARI
--
-- Drizzle şemasıyla ifade edilemeyen veritabanı garantileri. Her kural
-- packages/db/test altında gerçek PostgreSQL'e karşı test edilir.
--
-- Hata kodları (API bunları kullanıcı mesajına çevirir):
--   23P01 exclusion_violation : tarih çakışması (rezervasyon, fiyat, indirim)
--   23514 check_violation     : iş kuralı ihlali (durum geçişi, varsayılan dil)
--   42501 insufficient_privilege : değiştirilemez kayıt (denetim kaydı)
-- ════════════════════════════════════════════════════════════════════

-- ─── 1. updated_at — tüm tablolarda tek tip ─────────────────────────
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
--> statement-breakpoint
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT c.table_name
      FROM information_schema.columns c
      JOIN information_schema.tables t
        ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
     WHERE c.table_schema = 'public' AND c.column_name = 'updated_at'
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION set_updated_at()',
      r.table_name || '_set_updated_at', r.table_name
    );
  END LOOP;
END
$$;
--> statement-breakpoint

-- ─── 2. Tarih dönemleri çakışamaz ───────────────────────────────────
ALTER TABLE villa_prices
  ADD CONSTRAINT villa_prices_no_overlap
  EXCLUDE USING gist (villa_id WITH =, period WITH &&);
--> statement-breakpoint
ALTER TABLE villa_discounts
  ADD CONSTRAINT villa_discounts_no_overlap
  EXCLUDE USING gist (villa_id WITH =, period WITH &&);
--> statement-breakpoint

-- ─── 3. DOLULUK: rezervasyon ve sahip blokları birbiriyle çakışamaz ──
-- Harici takvim blokları (aynı villa birden çok kanalda) birbiriyle çakışabilir.
ALTER TABLE villa_blocks
  ADD CONSTRAINT villa_blocks_no_overlap
  EXCLUDE USING gist (villa_id WITH =, period WITH &&) WHERE (kind <> 'external');
--> statement-breakpoint

-- Blok koruyucusu:
--  a) Villa bazında işlem kilidi: aynı villaya eşzamanlı blok yazımları sıralanır.
--  b) reservation/owner bloğu aktif bir external blokla çakışamaz.
--  c) reservation/external bloğu kaynağıyla tutarlı olmalı (uygulama bu blokları
--     doğrudan uyduramaz; yalnız aşağıdaki senkron trigger'ları yazar).
CREATE OR REPLACE FUNCTION villa_blocks_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('villa_blocks:' || NEW.villa_id::text, 0));

  IF NEW.kind = 'reservation' AND NOT EXISTS (
    SELECT 1 FROM reservations r
     WHERE r.id = NEW.reservation_id
       AND r.villa_id = NEW.villa_id
       AND r.stay = NEW.period
       AND r.status IN ('pending', 'confirmed')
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
CREATE TRIGGER villa_blocks_guard
  BEFORE INSERT OR UPDATE OF villa_id, period, kind, reservation_id, external_event_id ON villa_blocks
  FOR EACH ROW EXECUTE FUNCTION villa_blocks_guard();
--> statement-breakpoint

-- Rezervasyon → blok senkronu (aynı transaction). Blok kimliği = rezervasyon kimliği.
CREATE OR REPLACE FUNCTION reservations_sync_block() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IN ('pending', 'confirmed') THEN
    INSERT INTO villa_blocks (id, villa_id, period, kind, reservation_id)
    VALUES (NEW.id, NEW.villa_id, NEW.stay, 'reservation', NEW.id)
    ON CONFLICT (reservation_id) WHERE reservation_id IS NOT NULL
    DO UPDATE SET villa_id = EXCLUDED.villa_id, period = EXCLUDED.period;
  ELSE
    DELETE FROM villa_blocks WHERE reservation_id = NEW.id;
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER reservations_sync_block
  AFTER INSERT OR UPDATE OF status, stay, villa_id ON reservations
  FOR EACH ROW EXECUTE FUNCTION reservations_sync_block();
--> statement-breakpoint

-- Harici olay → blok senkronu. Pasif olay takvimi kapatmaz.
CREATE OR REPLACE FUNCTION external_events_sync_block() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.is_active THEN
    INSERT INTO villa_blocks (id, villa_id, period, kind, external_event_id)
    VALUES (NEW.id, NEW.villa_id, NEW.period, 'external', NEW.id)
    ON CONFLICT (external_event_id) WHERE external_event_id IS NOT NULL
    DO UPDATE SET villa_id = EXCLUDED.villa_id, period = EXCLUDED.period;
  ELSE
    DELETE FROM villa_blocks WHERE external_event_id = NEW.id;
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER external_events_sync_block
  AFTER INSERT OR UPDATE OF is_active, period, villa_id ON external_calendar_events
  FOR EACH ROW EXECUTE FUNCTION external_events_sync_block();
--> statement-breakpoint

-- ─── 4. Rezervasyon durum geçişleri (domain `planStatusChange` ile aynı tablo) ──
CREATE OR REPLACE FUNCTION reservations_status_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT (
         (OLD.status = 'pending'   AND NEW.status IN ('confirmed', 'rejected', 'cancelled'))
      OR (OLD.status = 'confirmed' AND NEW.status = 'cancelled')
      OR (OLD.status IN ('rejected', 'cancelled') AND NEW.status = 'pending')
    ) THEN
      RAISE EXCEPTION 'reservation_invalid_status_transition'
        USING ERRCODE = '23514', DETAIL = format('%s → %s', OLD.status, NEW.status);
    END IF;
    IF NEW.status = 'confirmed' THEN
      NEW.confirmed_at := now();
    ELSIF NEW.status = 'cancelled' THEN
      NEW.cancelled_at := now();
    ELSIF NEW.status = 'pending' THEN
      NEW.cancelled_at := NULL;
    END IF;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER reservations_status_guard
  BEFORE UPDATE OF status ON reservations
  FOR EACH ROW EXECUTE FUNCTION reservations_status_guard();
--> statement-breakpoint

-- Durum geçmişi (RZV-08). İşlemi yapan admin: SET LOCAL app.actor_id = '<uuid>'.
CREATE OR REPLACE FUNCTION reservations_record_status() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO reservation_status_history (reservation_id, from_status, to_status, changed_by_admin_id, reason)
    VALUES (
      NEW.id,
      CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END,
      NEW.status,
      nullif(current_setting('app.actor_id', true), '')::uuid,
      nullif(current_setting('app.status_reason', true), '')
    );
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER reservations_record_status
  AFTER INSERT OR UPDATE OF status ON reservations
  FOR EACH ROW EXECUTE FUNCTION reservations_record_status();
--> statement-breakpoint

-- ─── 5. Rezervasyon kodu: REZ-YYYY-NNNN (yıl = İstanbul saatine göre oluşturma yılı) ──
CREATE OR REPLACE FUNCTION reservations_assign_code() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  y smallint;
  n integer;
BEGIN
  IF NEW.code IS NULL THEN
    y := extract(year FROM (now() AT TIME ZONE 'Europe/Istanbul'))::smallint;
    INSERT INTO reservation_code_counters (year, last_value) VALUES (y, 1)
    ON CONFLICT (year) DO UPDATE SET last_value = reservation_code_counters.last_value + 1
    RETURNING last_value INTO n;
    NEW.code := format('REZ-%s-%s', y, lpad(n::text, 4, '0'));
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER reservations_assign_code
  BEFORE INSERT ON reservations
  FOR EACH ROW EXECUTE FUNCTION reservations_assign_code();
--> statement-breakpoint

-- ─── 6. Varsayılan dil korunur ──────────────────────────────────────
CREATE OR REPLACE FUNCTION locales_default_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM site_settings s WHERE s.default_locale = OLD.code)
     AND (TG_OP = 'DELETE' OR NOT NEW.is_enabled) THEN
    RAISE EXCEPTION 'locales_default_locale_protected'
      USING ERRCODE = '23514', DETAIL = format('dil %s varsayılan dildir', OLD.code);
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;
--> statement-breakpoint
CREATE TRIGGER locales_default_guard
  BEFORE UPDATE OF is_enabled OR DELETE ON locales
  FOR EACH ROW EXECUTE FUNCTION locales_default_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION site_settings_default_locale_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM locales l WHERE l.code = NEW.default_locale AND l.is_enabled) THEN
    RAISE EXCEPTION 'site_settings_default_locale_disabled'
      USING ERRCODE = '23514', DETAIL = format('dil %s aktif değil', NEW.default_locale);
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER site_settings_default_locale_guard
  BEFORE INSERT OR UPDATE OF default_locale ON site_settings
  FOR EACH ROW EXECUTE FUNCTION site_settings_default_locale_guard();
--> statement-breakpoint

-- ─── 7. Denetim kaydı değiştirilemez ────────────────────────────────
-- Yalnız saklama süresi işi silebilir: SET LOCAL app.audit_retention = 'on'.
CREATE OR REPLACE FUNCTION audit_events_append_only() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.audit_retention', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit_events_append_only' USING ERRCODE = '42501';
END
$$;
--> statement-breakpoint
CREATE TRIGGER audit_events_append_only
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION audit_events_append_only();
--> statement-breakpoint

-- ─── 8. Menü hiyerarşisi: üst öğe silinince alt öğeler de silinir ───
ALTER TABLE menu_items
  ADD CONSTRAINT menu_items_parent_fk FOREIGN KEY (parent_id) REFERENCES menu_items (id) ON DELETE CASCADE;
--> statement-breakpoint
ALTER TABLE pages
  ADD CONSTRAINT pages_menu_parent_fk FOREIGN KEY (menu_parent_id) REFERENCES menu_items (id) ON DELETE SET NULL;
