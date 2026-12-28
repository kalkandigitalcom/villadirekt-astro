-- Sıra değişikliği villanın içeriğini değiştirmez: "son güncelleme" (panel sıralaması, sitemap lastmod) korunur.
-- API yalnız sıralama yazan transaction'da `SET LOCAL app.keep_updated_at = 'on'` verir.
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('app.keep_updated_at', true) = 'on' THEN
    RETURN NEW;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
