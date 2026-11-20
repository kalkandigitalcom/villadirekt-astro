-- ════════════════════════════════════════════════════════════════════
-- 0001 — VERİ BÜTÜNLÜĞÜ KURALLARI
--
-- Drizzle şemasıyla ifade edilemeyen veritabanı garantileri. Her kural
-- packages/db/test altında gerçek PostgreSQL'e karşı test edilir.
--
-- Hata kodları (API bunları kullanıcı mesajına çevirir):
--   23P01 exclusion_violation    : tarih çakışması (rezervasyon, fiyat, indirim)
--   23514 check_violation        : iş kuralı ihlali (durum geçişi, varsayılan dil, bölge döngüsü)
--   42501 insufficient_privilege : yetki ihlali (yetki yükseltme, korunan rol, değiştirilemez kayıt)
--
-- Oturum değişkenleri (API her transaction başında SET LOCAL ile verir):
--   app.actor_id      : işlemi yapan kullanıcı (yetki kontrolü, denetim kaydı, durum geçmişi)
--   app.status_reason : rezervasyon durum değişikliği gerekçesi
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
    -- Blok varsa yalnız tarih/villa değiştiyse güncellenir. Değişmediyse dokunulmaz: sonradan eklenmiş bir
    -- harici olay, mevcut rezervasyonun onayını/düzenlenmesini engellemez (takvimde uyarı olarak gösterilir).
    -- (INSERT … ON CONFLICT kullanılmaz: BEFORE INSERT koruyucusu çakışma çözülmeden önce çalışır.)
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
CREATE TRIGGER reservations_sync_block
  AFTER INSERT OR UPDATE OF status, stay, villa_id ON reservations
  FOR EACH ROW EXECUTE FUNCTION reservations_sync_block();
--> statement-breakpoint

-- Harici olay → blok senkronu. Pasif olay takvimi kapatmaz.
CREATE OR REPLACE FUNCTION external_events_sync_block() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.is_active THEN
    IF EXISTS (SELECT 1 FROM villa_blocks WHERE external_event_id = NEW.id) THEN
      UPDATE villa_blocks SET villa_id = NEW.villa_id, period = NEW.period
       WHERE external_event_id = NEW.id
         AND (villa_id IS DISTINCT FROM NEW.villa_id OR period IS DISTINCT FROM NEW.period);
    ELSE
      INSERT INTO villa_blocks (id, villa_id, period, kind, external_event_id)
      VALUES (NEW.id, NEW.villa_id, NEW.period, 'external', NEW.id);
    END IF;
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

-- Durum geçmişi (RZV-08). İşlemi yapan: SET LOCAL app.actor_id = '<uuid>'.
CREATE OR REPLACE FUNCTION reservations_record_status() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO reservation_status_history (reservation_id, from_status, to_status, changed_by_user_id, reason)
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
-- Kodu her zaman veritabanı üretir; dışarıdan verilen değer yok sayılır, sonradan değiştirilemez.
CREATE OR REPLACE FUNCTION reservations_assign_code() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  y smallint;
  n integer;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.code IS DISTINCT FROM OLD.code THEN
      RAISE EXCEPTION 'reservation_code_immutable' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  y := extract(year FROM (now() AT TIME ZONE 'Europe/Istanbul'))::smallint;
  INSERT INTO reservation_code_counters (year, last_value) VALUES (y, 1)
  ON CONFLICT (year) DO UPDATE SET last_value = reservation_code_counters.last_value + 1
  RETURNING last_value INTO n;
  NEW.code := format('REZ-%s-%s', y, lpad(n::text, 4, '0'));
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER reservations_assign_code
  BEFORE INSERT OR UPDATE OF code ON reservations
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
  -- Bölgelerin varsayılan dilde adı zorunludur (bölüm 10); yeni varsayılan dilde eksik varsa reddedilir.
  IF EXISTS (
    SELECT 1 FROM regions r
     WHERE NOT EXISTS (
       SELECT 1 FROM region_translations t WHERE t.region_id = r.id AND t.locale = NEW.default_locale
     )
  ) THEN
    RAISE EXCEPTION 'regions_default_translation_required'
      USING ERRCODE = '23514', DETAIL = format('%s dilinde adı olmayan bölgeler var', NEW.default_locale);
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
-- Not: yetki değişiklikleri bölüm 9'daki trigger'larla buraya OTOMATİK yazılır.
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
--> statement-breakpoint

-- ════════════════════════════════════════════════════════════════════
-- 9. YETKİLENDİRME (RBAC) — ADR 0010
--
-- API her uç noktada yetkiyi kontrol eder; aşağıdaki kurallar API'de bir hata olsa bile
-- yetki tablolarının kötüye kullanılamamasını sağlar (savunma derinliği):
--   a) Yetki tablolarına yazmak için işlemi yapan kişi (app.actor_id) zorunlu.
--      Tek istisna kurulum/bootstrap: app.authz_system = 'on' (yalnız CLI ve migration).
--   b) Kimse kendi rolünü, ek izin/kısıtlamasını veya hesabının yönetimsel alanlarını değiştiremez.
--   c) Kimse sahip olmadığı bir izni veremez (rol atama, ek izin, rol izni).
--   d) Super Admin rolünü yalnız Super Admin atayabilir/kaldırabilir; rol değiştirilemez/silinemez.
--   e) Super Admin'e kısıtlama tanımlanamaz.
--   f) Son aktif Super Admin silinemez, pasife alınamaz, rolü alınamaz (eşzamanlı istekler dahil).
--   g) Her yetki değişikliği denetim kaydına yazılır; etkilenen kullanıcıların yetki sürümü artar.
--   h) Super Admin hesabını (pasife alma, silme, e-posta, şifre/2FA sıfırlama) yalnız başka bir Super Admin yönetir.
--   i) Pasife alma, şifre/2FA/e-posta değişikliği kullanıcının tüm oturumlarını kapatır.
-- ════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION authz_actor() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.actor_id', true), '')::uuid
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION authz_system_mode() RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('app.authz_system', true), '') = 'on'
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION user_is_super_admin(uid uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM user_roles ur
      JOIN roles r ON r.id = ur.role_id
      JOIN users u ON u.id = ur.user_id
     WHERE ur.user_id = uid AND r.grants_all AND u.is_active
  )
$$;
--> statement-breakpoint
-- Aktiflikten bağımsız: kullanıcının Super Admin rolü var mı (pasif bir Super Admin'i yeniden açmak için).
CREATE OR REPLACE FUNCTION user_has_super_admin_role(uid uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = uid AND r.grants_all
  )
$$;
--> statement-breakpoint
-- Etkin izin: domain `evaluateAuthorization` ile aynı kural (kısıtlama kazanır, süresi dolan yok sayılır).
CREATE OR REPLACE FUNCTION user_has_permission(uid uuid, perm text) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT coalesce((
    SELECT u.is_active AND (
      user_is_super_admin(uid)
      OR (
        NOT EXISTS (
          SELECT 1 FROM user_permission_overrides o
           WHERE o.user_id = uid AND o.permission_key = perm AND o.effect = 'deny'
             AND (o.expires_at IS NULL OR o.expires_at > now())
        )
        AND (
          EXISTS (
            SELECT 1 FROM user_roles ur JOIN role_permissions rp ON rp.role_id = ur.role_id
             WHERE ur.user_id = uid AND rp.permission_key = perm
          )
          OR EXISTS (
            SELECT 1 FROM user_permission_overrides o
             WHERE o.user_id = uid AND o.permission_key = perm AND o.effect = 'grant'
               AND (o.expires_at IS NULL OR o.expires_at > now())
          )
        )
      )
    )
    FROM users u WHERE u.id = uid
  ), false)
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION authz_require_actor(required_permission text) RETURNS uuid
LANGUAGE plpgsql STABLE AS $$
DECLARE
  actor uuid := authz_actor();
BEGIN
  IF actor IS NULL THEN
    RAISE EXCEPTION 'authz_actor_required' USING ERRCODE = '42501';
  END IF;
  IF NOT user_has_permission(actor, required_permission) THEN
    RAISE EXCEPTION 'authz_permission_denied'
      USING ERRCODE = '42501', DETAIL = format('gerekli izin: %s', required_permission);
  END IF;
  RETURN actor;
END
$$;
--> statement-breakpoint

-- 9.1 Kullanıcı rolleri
CREATE OR REPLACE FUNCTION authz_guard_user_roles() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  row_user uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.user_id ELSE NEW.user_id END;
  row_role uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.role_id ELSE NEW.role_id END;
  target_role roles%ROWTYPE;
  actor uuid;
  missing text;
BEGIN
  SELECT * INTO target_role FROM roles WHERE id = row_role;
  IF target_role.grants_all THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('authz_super_admins', 0));
  END IF;
  IF authz_system_mode() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'authz_user_roles_immutable' USING ERRCODE = '42501';
  END IF;

  actor := authz_require_actor('users.assign_roles');
  IF actor = row_user THEN
    RAISE EXCEPTION 'authz_self_modification' USING ERRCODE = '42501';
  END IF;

  IF target_role.grants_all THEN
    IF NOT user_is_super_admin(actor) THEN
      RAISE EXCEPTION 'authz_super_admin_only' USING ERRCODE = '42501';
    END IF;
    IF TG_OP = 'INSERT' AND EXISTS (
      SELECT 1 FROM user_permission_overrides o WHERE o.user_id = row_user AND o.effect = 'deny'
    ) THEN
      RAISE EXCEPTION 'authz_deny_on_super_admin'
        USING ERRCODE = '42501', DETAIL = 'Önce kullanıcının kısıtlamalarını kaldırın';
    END IF;
  ELSE
    SELECT rp.permission_key INTO missing
      FROM role_permissions rp
     WHERE rp.role_id = row_role AND NOT user_has_permission(actor, rp.permission_key)
     LIMIT 1;
    IF missing IS NOT NULL THEN
      RAISE EXCEPTION 'authz_escalation'
        USING ERRCODE = '42501', DETAIL = format('sahip olunmayan izin: %s', missing);
    END IF;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.granted_by_user_id := actor;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;
--> statement-breakpoint
CREATE TRIGGER authz_guard_user_roles
  BEFORE INSERT OR UPDATE OR DELETE ON user_roles
  FOR EACH ROW EXECUTE FUNCTION authz_guard_user_roles();
--> statement-breakpoint

-- 9.2 Kullanıcıya özel ek izin / kısıtlama
CREATE OR REPLACE FUNCTION authz_guard_overrides() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  row_user uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.user_id ELSE NEW.user_id END;
  row_perm text := CASE WHEN TG_OP = 'DELETE' THEN OLD.permission_key ELSE NEW.permission_key END;
  actor uuid;
BEGIN
  IF TG_OP <> 'DELETE' AND NEW.effect = 'deny' AND user_is_super_admin(NEW.user_id) THEN
    RAISE EXCEPTION 'authz_deny_on_super_admin' USING ERRCODE = '42501';
  END IF;
  IF authz_system_mode() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  actor := authz_require_actor('users.manage_permissions');
  IF actor = row_user THEN
    RAISE EXCEPTION 'authz_self_modification' USING ERRCODE = '42501';
  END IF;
  IF NOT user_has_permission(actor, row_perm) THEN
    RAISE EXCEPTION 'authz_escalation'
      USING ERRCODE = '42501', DETAIL = format('sahip olunmayan izin: %s', row_perm);
  END IF;
  IF TG_OP <> 'DELETE' THEN
    NEW.granted_by_user_id := actor;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;
--> statement-breakpoint
CREATE TRIGGER authz_guard_overrides
  BEFORE INSERT OR UPDATE OR DELETE ON user_permission_overrides
  FOR EACH ROW EXECUTE FUNCTION authz_guard_overrides();
--> statement-breakpoint

-- 9.3 Roller: Super Admin rolü (ve her sistem rolü) değiştirilemez, silinemez; yeni sistem rolü yalnız kurulumda.
CREATE OR REPLACE FUNCTION authz_guard_roles() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF authz_system_mode() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  PERFORM authz_require_actor(CASE TG_OP WHEN 'INSERT' THEN 'roles.create' WHEN 'UPDATE' THEN 'roles.update' ELSE 'roles.delete' END);
  IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.is_system THEN
    RAISE EXCEPTION 'authz_protected_role' USING ERRCODE = '42501', DETAIL = OLD.key;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') AND (NEW.is_system OR NEW.grants_all) THEN
    RAISE EXCEPTION 'authz_protected_role' USING ERRCODE = '42501', DETAIL = NEW.key;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;
--> statement-breakpoint
CREATE TRIGGER authz_guard_roles
  BEFORE INSERT OR UPDATE OR DELETE ON roles
  FOR EACH ROW EXECUTE FUNCTION authz_guard_roles();
--> statement-breakpoint

-- 9.4 Rol izinleri: yalnız sahip olunan izin eklenip çıkarılabilir; Super Admin rolüne izin satırı yazılmaz.
CREATE OR REPLACE FUNCTION authz_guard_role_permissions() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  row_role uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.role_id ELSE NEW.role_id END;
  row_perm text := CASE WHEN TG_OP = 'DELETE' THEN OLD.permission_key ELSE NEW.permission_key END;
  actor uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM roles r WHERE r.id = row_role AND r.grants_all) THEN
    RAISE EXCEPTION 'authz_protected_role' USING ERRCODE = '42501';
  END IF;
  IF authz_system_mode() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'authz_role_permissions_immutable' USING ERRCODE = '42501';
  END IF;
  actor := authz_require_actor('roles.update');
  IF NOT user_has_permission(actor, row_perm) THEN
    RAISE EXCEPTION 'authz_escalation'
      USING ERRCODE = '42501', DETAIL = format('sahip olunmayan izin: %s', row_perm);
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.granted_by_user_id := actor;
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;
--> statement-breakpoint
CREATE TRIGGER authz_guard_role_permissions
  BEFORE INSERT OR UPDATE OR DELETE ON role_permissions
  FOR EACH ROW EXECUTE FUNCTION authz_guard_role_permissions();
--> statement-breakpoint

-- 9.5 Son aktif Super Admin korunur. BEFORE trigger'lar sıralama kilidini alır (eşzamanlı
-- iki "birbirini düşürme" isteği sırayla işlenir); AFTER trigger son durumu doğrular.
CREATE OR REPLACE FUNCTION authz_lock_super_admins() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('authz_super_admins', 0));
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION authz_assert_super_admin_exists() RETURNS void
LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM user_roles ur
      JOIN roles r ON r.id = ur.role_id
      JOIN users u ON u.id = ur.user_id
     WHERE r.grants_all AND u.is_active
  ) THEN
    RAISE EXCEPTION 'authz_last_super_admin'
      USING ERRCODE = '42501', DETAIL = 'En az bir aktif Super Admin kalmalıdır';
  END IF;
END
$$;
--> statement-breakpoint
-- Kullanıcı pasife alınırken: Super Admin ise başka aktif Super Admin kalmalı.
-- (Kullanıcı silinince rol satırları da silinir; o durum aşağıdaki user_roles trigger'ında yakalanır.)
CREATE OR REPLACE FUNCTION authz_super_admin_remains_users() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.is_active AND NOT NEW.is_active AND EXISTS (
    SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id
     WHERE ur.user_id = NEW.id AND r.grants_all
  ) THEN
    PERFORM authz_assert_super_admin_exists();
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION authz_super_admin_remains_user_roles() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM roles r WHERE r.id = OLD.role_id AND r.grants_all) THEN
    PERFORM authz_assert_super_admin_exists();
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER authz_lock_super_admins_users
  BEFORE UPDATE OF is_active OR DELETE ON users
  FOR EACH ROW EXECUTE FUNCTION authz_lock_super_admins();
--> statement-breakpoint
CREATE TRIGGER authz_super_admin_remains_users
  AFTER UPDATE OF is_active ON users
  FOR EACH ROW EXECUTE FUNCTION authz_super_admin_remains_users();
--> statement-breakpoint
CREATE TRIGGER authz_super_admin_remains_user_roles
  AFTER DELETE ON user_roles
  FOR EACH ROW EXECUTE FUNCTION authz_super_admin_remains_user_roles();
--> statement-breakpoint

-- 9.6 Denetim kaydı + yetki sürümü
CREATE OR REPLACE FUNCTION authz_audit() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  old_row jsonb := CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) END;
  new_row jsonb := CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) END;
  subject jsonb := coalesce(new_row, old_row);
  entity_id text;
BEGIN
  IF TG_TABLE_NAME IN ('user_roles', 'user_permission_overrides') THEN
    entity_id := subject ->> 'user_id';
    UPDATE users SET authz_version = authz_version + 1 WHERE id = (subject ->> 'user_id')::uuid;
  ELSIF TG_TABLE_NAME = 'role_permissions' THEN
    entity_id := subject ->> 'role_id';
    UPDATE users SET authz_version = authz_version + 1
     WHERE id IN (SELECT ur.user_id FROM user_roles ur WHERE ur.role_id = (subject ->> 'role_id')::uuid);
  ELSE
    entity_id := subject ->> 'id';
  END IF;

  INSERT INTO audit_events (actor_id, actor_email, action, entity_type, entity_id, before, after)
  VALUES (
    authz_actor(),
    (SELECT u.email FROM users u WHERE u.id = authz_actor()),
    format('authz.%s.%s', TG_TABLE_NAME, lower(TG_OP)),
    TG_TABLE_NAME,
    entity_id,
    old_row - 'password_hash',
    new_row - 'password_hash'
  );
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER authz_audit_user_roles AFTER INSERT OR UPDATE OR DELETE ON user_roles
  FOR EACH ROW EXECUTE FUNCTION authz_audit();
--> statement-breakpoint
CREATE TRIGGER authz_audit_overrides AFTER INSERT OR UPDATE OR DELETE ON user_permission_overrides
  FOR EACH ROW EXECUTE FUNCTION authz_audit();
--> statement-breakpoint
CREATE TRIGGER authz_audit_role_permissions AFTER INSERT OR UPDATE OR DELETE ON role_permissions
  FOR EACH ROW EXECUTE FUNCTION authz_audit();
--> statement-breakpoint
CREATE TRIGGER authz_audit_roles AFTER INSERT OR UPDATE OR DELETE ON roles
  FOR EACH ROW EXECUTE FUNCTION authz_audit();
--> statement-breakpoint

-- 9.7 Kullanıcı hesabı koruması (KRR-20)
-- Yeni kullanıcı: users.create (veya kurulum CLI'ı). Yönetimsel alanlar: is_active, email, şifre, 2FA, silme.
--   - Kendi hesabı: yalnız şifre ve 2FA (kendi değiştirir / kurar / e-postadaki bağlantıyla sıfırlar).
--   - Başkasının hesabı: ilgili izin (users.update / users.deactivate / users.reset_credentials / users.delete).
--   - Hedef Super Admin ise işlemi yapan da Super Admin olmalı.
-- Giriş sayaçları (başarısız deneme, son giriş) korunmaz; giriş akışı bunları işlemi yapan olmadan günceller.
CREATE OR REPLACE FUNCTION users_guard_account() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor uuid;
  target uuid := OLD.id;
  changes_email boolean := false;
  changes_active boolean := false;
  changes_credentials boolean := false;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT authz_system_mode() THEN
      PERFORM authz_require_actor('users.create');
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'users_id_immutable' USING ERRCODE = '42501';
    END IF;
    changes_email := NEW.email IS DISTINCT FROM OLD.email;
    changes_active := NEW.is_active IS DISTINCT FROM OLD.is_active;
    changes_credentials := NEW.password_hash IS DISTINCT FROM OLD.password_hash
      OR NEW.totp_secret IS DISTINCT FROM OLD.totp_secret
      OR NEW.totp_enabled_at IS DISTINCT FROM OLD.totp_enabled_at;
    IF NOT (changes_email OR changes_active OR changes_credentials) THEN
      RETURN NEW;
    END IF;
  END IF;
  IF authz_system_mode() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  actor := authz_actor();
  IF actor IS NULL THEN
    RAISE EXCEPTION 'authz_actor_required' USING ERRCODE = '42501';
  END IF;

  IF actor = target THEN
    IF TG_OP = 'DELETE' OR changes_email OR changes_active THEN
      RAISE EXCEPTION 'authz_self_modification' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    PERFORM authz_require_actor('users.delete');
  ELSE
    IF changes_email THEN PERFORM authz_require_actor('users.update'); END IF;
    IF changes_active THEN PERFORM authz_require_actor('users.deactivate'); END IF;
    IF changes_credentials THEN PERFORM authz_require_actor('users.reset_credentials'); END IF;
  END IF;
  IF user_has_super_admin_role(target) AND NOT user_is_super_admin(actor) THEN
    RAISE EXCEPTION 'authz_super_admin_only' USING ERRCODE = '42501';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END
$$;
--> statement-breakpoint
CREATE TRIGGER users_guard_account
  BEFORE INSERT OR UPDATE OR DELETE ON users
  FOR EACH ROW EXECUTE FUNCTION users_guard_account();
--> statement-breakpoint
-- Güvenlik değişikliği: yetki sürümü artar (önbellek anında geçersiz), pasife alınma zamanı tutulur.
CREATE OR REPLACE FUNCTION users_security_bump() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
    NEW.deactivated_at := CASE WHEN NEW.is_active THEN NULL ELSE now() END;
  END IF;
  IF NEW.is_active IS DISTINCT FROM OLD.is_active
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.password_changed_at IS DISTINCT FROM OLD.password_changed_at
     OR NEW.totp_enabled_at IS DISTINCT FROM OLD.totp_enabled_at THEN
    NEW.authz_version := OLD.authz_version + 1;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER users_security_bump
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION users_security_bump();
--> statement-breakpoint
-- ... ve tüm oturumları kapatılır (şifresini değiştiren kişiye API aynı transaction'da yeni oturum açar).
-- Şifre değişince bekleyen sıfırlama bağlantıları da geçersiz olur.
CREATE OR REPLACE FUNCTION users_revoke_sessions() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.is_active AND NOT NEW.is_active)
     OR NEW.email IS DISTINCT FROM OLD.email
     OR NEW.password_changed_at IS DISTINCT FROM OLD.password_changed_at
     OR NEW.totp_enabled_at IS DISTINCT FROM OLD.totp_enabled_at THEN
    UPDATE sessions SET revoked_at = now() WHERE user_id = NEW.id AND revoked_at IS NULL;
  END IF;
  IF NEW.password_changed_at IS DISTINCT FROM OLD.password_changed_at OR (OLD.is_active AND NOT NEW.is_active) THEN
    UPDATE user_tokens SET used_at = now() WHERE user_id = NEW.id AND used_at IS NULL;
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER users_revoke_sessions
  AFTER UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION users_revoke_sessions();
--> statement-breakpoint
-- Davet / şifre sıfırlama bağlantısı: başkası için oluşturmak izin ister; Super Admin için yalnız Super Admin.
-- Kendi adına (şifremi unuttum) oluşturulan bağlantı yalnız kendi e-postasına gider; Super Admin'ler için kapalıdır.
CREATE OR REPLACE FUNCTION user_tokens_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  actor uuid;
BEGIN
  IF authz_system_mode() THEN
    RETURN NEW;
  END IF;
  actor := authz_actor();
  IF actor IS NULL THEN
    RAISE EXCEPTION 'authz_actor_required' USING ERRCODE = '42501';
  END IF;
  IF actor <> NEW.user_id THEN
    PERFORM authz_require_actor(CASE NEW.purpose WHEN 'invite' THEN 'users.create' ELSE 'users.reset_credentials' END);
    IF user_has_super_admin_role(NEW.user_id) AND NOT user_is_super_admin(actor) THEN
      RAISE EXCEPTION 'authz_super_admin_only' USING ERRCODE = '42501';
    END IF;
  ELSIF NEW.purpose = 'invite' THEN
    RAISE EXCEPTION 'authz_self_modification' USING ERRCODE = '42501';
  ELSIF user_has_super_admin_role(NEW.user_id) THEN
    -- Super Admin şifresini yalnız başka bir Super Admin sıfırlatabilir ("şifremi unuttum" kapalı).
    RAISE EXCEPTION 'authz_super_admin_only' USING ERRCODE = '42501';
  END IF;
  NEW.created_by_user_id := actor;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER user_tokens_guard
  BEFORE INSERT ON user_tokens
  FOR EACH ROW EXECUTE FUNCTION user_tokens_guard();
--> statement-breakpoint
-- Hesap değişiklikleri denetim kaydına yazılır (şifre hash'i ve 2FA secret'ı asla yazılmaz).
-- Giriş sayaçları ve aynı şifrenin hash parametresi yükseltmesi kaydedilmez (giriş olaylarını API kaydeder).
CREATE OR REPLACE FUNCTION users_audit() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  safe_old jsonb;
  safe_new jsonb;
  changed text[];
BEGIN
  IF TG_OP <> 'INSERT' THEN
    safe_old := jsonb_build_object('email', OLD.email, 'full_name', OLD.full_name, 'is_active', OLD.is_active,
      'totp_enabled', OLD.totp_enabled_at IS NOT NULL, 'password_changed_at', OLD.password_changed_at);
  END IF;
  IF TG_OP <> 'DELETE' THEN
    safe_new := jsonb_build_object('email', NEW.email, 'full_name', NEW.full_name, 'is_active', NEW.is_active,
      'totp_enabled', NEW.totp_enabled_at IS NOT NULL, 'password_changed_at', NEW.password_changed_at);
  END IF;
  IF TG_OP = 'UPDATE' THEN
    SELECT array_agg(k ORDER BY k) INTO changed
      FROM jsonb_object_keys(safe_new) k WHERE safe_new -> k IS DISTINCT FROM safe_old -> k;
    IF changed IS NULL THEN
      RETURN NULL;
    END IF;
  END IF;
  INSERT INTO audit_events (actor_id, actor_email, action, entity_type, entity_id, entity_title, before, after, changed_fields)
  VALUES (
    authz_actor(),
    (SELECT u.email FROM users u WHERE u.id = authz_actor()),
    format('user.%s', lower(TG_OP)),
    'users',
    CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END::text,
    CASE WHEN TG_OP = 'DELETE' THEN OLD.email ELSE NEW.email END::text,
    safe_old,
    safe_new,
    changed
  );
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER users_audit
  AFTER INSERT OR UPDATE OR DELETE ON users
  FOR EACH ROW EXECUTE FUNCTION users_audit();
--> statement-breakpoint

-- ════════════════════════════════════════════════════════════════════
-- 10. HİYERARŞİK BÖLGELER — ADR 0009
--   - path/depth yalnız bu trigger'larca yazılır (uygulama değiştiremez)
--   - döngü ve derinlik sınırı (en fazla 6 seviye) zorlanır; ağaç değişiklikleri sıralanır
--   - taşımada tüm alt bölgelerin yolu aynı transaction'da güncellenir
--   - her bölgenin varsayılan dilde adı olmalıdır (transaction sonunda kontrol)
-- ════════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION regions_maintain_tree() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  parent_path uuid[];
  parent_depth integer;
  subtree_height integer := 0;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.parent_id IS NOT DISTINCT FROM OLD.parent_id THEN
    -- Alt ağaç yol güncellemesi yalnız aşağıdaki iç içe trigger'dan gelebilir.
    IF pg_trigger_depth() > 1 THEN
      RETURN NEW;
    END IF;
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.path IS DISTINCT FROM OLD.path OR NEW.depth IS DISTINCT FROM OLD.depth THEN
      RAISE EXCEPTION 'regions_path_managed' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('regions_tree', 0));

  IF NEW.parent_id IS NULL THEN
    parent_path := ARRAY[]::uuid[];
    parent_depth := -1;
  ELSE
    SELECT r.path, r.depth INTO parent_path, parent_depth FROM regions r WHERE r.id = NEW.parent_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'regions_parent_not_found' USING ERRCODE = '23503';
    END IF;
    IF NEW.id = ANY (parent_path) THEN
      RAISE EXCEPTION 'regions_cycle' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    SELECT coalesce(max(d.depth), OLD.depth) - OLD.depth INTO subtree_height
      FROM regions d WHERE d.path @> ARRAY[OLD.id];
  END IF;
  IF parent_depth + 1 + subtree_height > 5 THEN
    RAISE EXCEPTION 'regions_max_depth' USING ERRCODE = '23514', DETAIL = 'En fazla 6 seviye';
  END IF;

  NEW.path := parent_path || NEW.id;
  NEW.depth := parent_depth + 1;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER regions_maintain_tree
  BEFORE INSERT OR UPDATE ON regions
  FOR EACH ROW EXECUTE FUNCTION regions_maintain_tree();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION regions_reparent_subtree() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE regions d
     SET path = NEW.path || d.path[OLD.depth + 2 : cardinality(d.path)],
         depth = d.depth - OLD.depth + NEW.depth
   WHERE d.path @> ARRAY[OLD.id] AND d.id <> OLD.id;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER regions_reparent_subtree
  AFTER UPDATE OF parent_id ON regions
  FOR EACH ROW WHEN (OLD.parent_id IS DISTINCT FROM NEW.parent_id)
  EXECUTE FUNCTION regions_reparent_subtree();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION regions_assert_default_name(region uuid) RETURNS void
LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM regions WHERE id = region)
     AND NOT EXISTS (
       SELECT 1 FROM region_translations t JOIN site_settings s ON s.default_locale = t.locale
        WHERE t.region_id = region
     ) THEN
    RAISE EXCEPTION 'regions_default_translation_required'
      USING ERRCODE = '23514', DETAIL = format('bölge %s', region);
  END IF;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION regions_require_default_name() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM regions_assert_default_name(NEW.id);
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION region_translations_keep_default() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM regions_assert_default_name(OLD.region_id);
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER regions_require_default_name
  AFTER INSERT ON regions DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION regions_require_default_name();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER region_translations_keep_default
  AFTER DELETE OR UPDATE OF locale, region_id ON region_translations DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION region_translations_keep_default();
--> statement-breakpoint
-- Site arayüzü için: kendisi ve tüm üstleri aktif olan bölgeler.
CREATE VIEW regions_effective AS
SELECT r.*,
       NOT EXISTS (SELECT 1 FROM regions a WHERE a.id = ANY (r.path) AND NOT a.is_active) AS effectively_active
  FROM regions r;
--> statement-breakpoint

-- ════════════════════════════════════════════════════════════════════
-- 11. VİLLA YAYINI VE GÖRSEL DOSYALARI — ADR 0012
-- ════════════════════════════════════════════════════════════════════

-- 11.1 Yayındaki (aktif) villanın varsayılan dilde başlığı/slug'ı olmalı; o çeviri silinemez.
CREATE OR REPLACE FUNCTION villas_assert_publishable(villa uuid) RETURNS void
LANGUAGE plpgsql STABLE AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM villas v WHERE v.id = villa AND v.is_active)
     AND NOT EXISTS (
       SELECT 1 FROM villa_translations t JOIN site_settings s ON s.default_locale = t.locale
        WHERE t.villa_id = villa
     ) THEN
    RAISE EXCEPTION 'villas_default_translation_required'
      USING ERRCODE = '23514', DETAIL = format('villa %s', villa);
  END IF;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION villas_check_publishable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM villas_assert_publishable(NEW.id);
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER villas_check_publishable
  AFTER INSERT OR UPDATE OF is_active ON villas DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.is_active) EXECUTE FUNCTION villas_check_publishable();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION villa_translations_keep_default() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM villas_assert_publishable(OLD.villa_id);
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER villa_translations_keep_default
  AFTER DELETE OR UPDATE OF locale, villa_id ON villa_translations DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION villa_translations_keep_default();
--> statement-breakpoint
-- 11.2 Görsel kaydı silinince (tek tek veya villa ile birlikte) dosyaları silme kuyruğuna girer:
-- veritabanı kaydı ile depo dosyası birbirinden kopamaz (yetim dosya veya kırık görsel kalmaz).
CREATE OR REPLACE FUNCTION villa_images_queue_deletion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO storage_deletions (bucket, key, reason)
  SELECT b, k, 'villa_image_deleted'
    FROM (
      SELECT 'private' AS b, format('uploads/%s', OLD.id) AS k
      UNION ALL SELECT 'private', OLD.original_key WHERE OLD.original_key IS NOT NULL
      UNION ALL SELECT 'public', v ->> 'key' FROM jsonb_array_elements(coalesce(OLD.variants, '[]'::jsonb)) v
    ) x
   WHERE k IS NOT NULL
  ON CONFLICT DO NOTHING;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER villa_images_queue_deletion
  AFTER DELETE ON villa_images
  FOR EACH ROW EXECUTE FUNCTION villa_images_queue_deletion();
--> statement-breakpoint
-- 11.3 Kapak yalnız hazır görsel olabilir (CHECK) ve kapak silinemez değil: silinirse villa kapaksız kalır,
-- yayın kontrolü bunu yakalar. Görsel sırası/kapak değişikliği API transaction'ında yapılır.
--> statement-breakpoint

-- ════════════════════════════════════════════════════════════════════
-- 12. ÖDEME DEFTERİ VE REZERVASYON TUTARLARI — ADR 0013
--   - Defter ekleme-yalnız: satır silinemez; yalnız bir kez, gerekçeyle iptal edilir.
--   - Rezervasyonun alınan tutarı ve depozito bakiyesi YALNIZ defterden hesaplanır.
--   - Defter yazımları rezervasyon satırını kilitler: eşzamanlı tahsilat/iade sıralanır.
--   - Alınan tutar negatif olamaz; onaylı rezervasyonda sıfıra düşemez (CHECK); depozito
--     iadesi + kesintisi alınan depozitoyu aşamaz (CHECK).
-- ════════════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION reservation_payments_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'reservation_payments_append_only' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.voided_at IS NOT NULL
       OR NEW.voided_at IS NULL
       OR (to_jsonb(NEW) - ARRAY['voided_at', 'voided_by_user_id', 'void_reason'])
          IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['voided_at', 'voided_by_user_id', 'void_reason']) THEN
      RAISE EXCEPTION 'reservation_payments_append_only'
        USING ERRCODE = '42501', DETAIL = 'Kayıt değiştirilemez; yalnız bir kez iptal edilebilir';
    END IF;
    NEW.voided_by_user_id := nullif(current_setting('app.actor_id', true), '')::uuid;
    RETURN NEW;
  END IF;
  -- Rezervasyon satırı, yabancı anahtar kontrolünden (KEY SHARE) ÖNCE kilitlenir: eşzamanlı defter
  -- yazımları sıraya girer, kilit yükseltme kilitlenmesi (deadlock) oluşmaz.
  PERFORM 1 FROM reservations WHERE id = NEW.reservation_id FOR NO KEY UPDATE;
  NEW.recorded_by_user_id := nullif(current_setting('app.actor_id', true), '')::uuid;
  NEW.voided_at := NULL;
  NEW.voided_by_user_id := NULL;
  NEW.void_reason := NULL;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER reservation_payments_guard
  BEFORE INSERT OR UPDATE OR DELETE ON reservation_payments
  FOR EACH ROW EXECUTE FUNCTION reservation_payments_guard();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION reservation_payments_apply() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  r uuid := NEW.reservation_id;
BEGIN
  PERFORM 1 FROM reservations WHERE id = r FOR NO KEY UPDATE;
  UPDATE reservations SET
    paid_try_minor = coalesce((SELECT sum(CASE kind WHEN 'payment' THEN amount_try_minor WHEN 'refund' THEN -amount_try_minor ELSE 0 END)
                                 FROM reservation_payments WHERE reservation_id = r AND voided_at IS NULL), 0),
    deposit_received_try_minor = coalesce((SELECT sum(amount_try_minor) FROM reservation_payments
                                             WHERE reservation_id = r AND kind = 'deposit_received' AND voided_at IS NULL), 0),
    deposit_returned_try_minor = coalesce((SELECT sum(amount_try_minor) FROM reservation_payments
                                             WHERE reservation_id = r AND kind = 'deposit_returned' AND voided_at IS NULL), 0),
    deposit_withheld_try_minor = coalesce((SELECT sum(amount_try_minor) FROM reservation_payments
                                             WHERE reservation_id = r AND kind = 'deposit_withheld' AND voided_at IS NULL), 0)
  WHERE id = r;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER reservation_payments_apply
  AFTER INSERT OR UPDATE ON reservation_payments
  FOR EACH ROW EXECUTE FUNCTION reservation_payments_apply();
--> statement-breakpoint
-- Tutar alanları yalnız defter trigger'ından değişir; yeni rezervasyon sıfır bakiyeyle başlar.
-- Silinmiş villaya rezervasyon girilemez/taşınamaz.
CREATE OR REPLACE FUNCTION reservations_money_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.paid_try_minor <> 0 OR NEW.deposit_received_try_minor <> 0
       OR NEW.deposit_returned_try_minor <> 0 OR NEW.deposit_withheld_try_minor <> 0 THEN
      RAISE EXCEPTION 'reservation_paid_via_ledger_only' USING ERRCODE = '42501';
    END IF;
  ELSIF pg_trigger_depth() <= 1 AND (
       NEW.paid_try_minor IS DISTINCT FROM OLD.paid_try_minor
    OR NEW.deposit_received_try_minor IS DISTINCT FROM OLD.deposit_received_try_minor
    OR NEW.deposit_returned_try_minor IS DISTINCT FROM OLD.deposit_returned_try_minor
    OR NEW.deposit_withheld_try_minor IS DISTINCT FROM OLD.deposit_withheld_try_minor) THEN
    RAISE EXCEPTION 'reservation_paid_via_ledger_only' USING ERRCODE = '42501';
  END IF;
  IF (TG_OP = 'INSERT' OR NEW.villa_id IS DISTINCT FROM OLD.villa_id)
     AND EXISTS (SELECT 1 FROM villas v WHERE v.id = NEW.villa_id AND v.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'reservation_villa_deleted' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER reservations_money_guard
  BEFORE INSERT OR UPDATE ON reservations
  FOR EACH ROW EXECUTE FUNCTION reservations_money_guard();
