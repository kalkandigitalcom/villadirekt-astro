-- FAZ 8 — içerik ve medya kuralları (ADR 0016). Drizzle'ın ifade edemediği nesneler.

-- 0) Bölge görünümü (0003'te kolon değişikliği için düşürüldü; tanım 0001 ile aynı)
CREATE VIEW regions_effective AS
SELECT r.*,
       NOT EXISTS (SELECT 1 FROM regions a WHERE a.id = ANY (r.path) AND NOT a.is_active) AS effectively_active
  FROM regions r;
--> statement-breakpoint
-- 1) Yeni tablolarda updated_at trigger'ı (0001'deki genel kuralın devamı)
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['media_assets', 'blog_categories', 'blog_category_translations'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = t || '_set_updated_at') THEN
      EXECUTE format(
        'CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION set_updated_at()',
        t || '_set_updated_at', t
      );
    END IF;
  END LOOP;
END
$$;
--> statement-breakpoint
-- 2) Medya varlığı silinince dosyaları silme kuyruğuna girer (villa görselleriyle aynı kural, 0001 §11.2):
-- kayıt ile depo dosyası birbirinden kopamaz.
CREATE OR REPLACE FUNCTION media_assets_queue_deletion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO storage_deletions (bucket, key, reason)
  SELECT b, k, 'media_asset_deleted'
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
CREATE TRIGGER media_assets_queue_deletion
  AFTER DELETE ON media_assets
  FOR EACH ROW EXECUTE FUNCTION media_assets_queue_deletion();
--> statement-breakpoint
-- 3) Menü öğesinin kaynağı (sayfa, bölge, villa tipi, blog kategorisi) silinince öğe de kalkar:
-- sitede kırık menü bağlantısı oluşmaz. (Alt öğeler parent FK'nın CASCADE'iyle gider.)
CREATE OR REPLACE FUNCTION menu_items_drop_source() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM menu_items
   WHERE source_id = OLD.id
     AND source_type::text = TG_ARGV[0];
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER pages_drop_menu_items AFTER DELETE ON pages
  FOR EACH ROW EXECUTE FUNCTION menu_items_drop_source('page');
--> statement-breakpoint
CREATE TRIGGER regions_drop_menu_items AFTER DELETE ON regions
  FOR EACH ROW EXECUTE FUNCTION menu_items_drop_source('region');
--> statement-breakpoint
CREATE TRIGGER villa_types_drop_menu_items AFTER DELETE ON villa_types
  FOR EACH ROW EXECUTE FUNCTION menu_items_drop_source('villa_type');
--> statement-breakpoint
CREATE TRIGGER blog_categories_drop_menu_items AFTER DELETE ON blog_categories
  FOR EACH ROW EXECUTE FUNCTION menu_items_drop_source('blog_category');
--> statement-breakpoint
-- 4) Menü en fazla iki seviye (üst + alt) ve döngüsüz: alt öğenin üstü kök olmalı.
CREATE OR REPLACE FUNCTION menu_items_check_depth() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.parent_id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM menu_items p WHERE p.id = NEW.parent_id AND p.parent_id IS NOT NULL) THEN
      RAISE EXCEPTION 'menu_items_max_depth' USING ERRCODE = '23514';
    END IF;
    IF EXISTS (SELECT 1 FROM menu_items c WHERE c.parent_id = NEW.id) THEN
      RAISE EXCEPTION 'menu_items_max_depth' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER menu_items_check_depth BEFORE INSERT OR UPDATE OF parent_id ON menu_items
  FOR EACH ROW EXECUTE FUNCTION menu_items_check_depth();
