-- ════════════════════════════════════════════════════════════════════
-- 0002 — REFERANS VERİSİ
-- Diller ve admin izin kataloğu. Eski sistemdeki 31 admin bölümünün izin
-- anahtarları aynen korunur (eski kullanıcı izinleri ETL ile buraya bağlanır).
-- ════════════════════════════════════════════════════════════════════

INSERT INTO locales (code, is_enabled, sort_order) VALUES
  ('tr', true, 0),
  ('en', true, 1),
  ('de', true, 2)
ON CONFLICT (code) DO NOTHING;
--> statement-breakpoint

INSERT INTO admin_permissions (key, description) VALUES
  ('dashboard', 'Panel özeti'),
  ('villas', 'Villalar'),
  ('villa_types', 'Villa tipleri'),
  ('features', 'Özellikler'),
  ('rules', 'Ev kuralları'),
  ('price_includes', 'Fiyata dahil olanlar'),
  ('locations', 'Bölgeler'),
  ('villa_lists', 'Paylaşılan villa listeleri'),
  ('property_owners', 'Mülk sahipleri'),
  ('reservations', 'Rezervasyonlar'),
  ('manual_reservations', 'Takvim kapatma (sahip blokları)'),
  ('external_calendars', 'Harici takvimler'),
  ('offer_requests', 'Teklif talepleri'),
  ('payment_methods', 'Ödeme yöntemleri'),
  ('payment_accounts', 'Banka ve Western Union hesapları'),
  ('finance', 'Finans ve komisyon'),
  ('pages', 'Sayfalar'),
  ('blog', 'Blog'),
  ('menu', 'Menü'),
  ('homepage_collection', 'Anasayfa koleksiyonu'),
  ('discount_collection', 'İndirim koleksiyonu'),
  ('messages', 'İletişim mesajları'),
  ('faqs', 'Sıkça sorulan sorular'),
  ('reviews', 'Yorumlar'),
  ('plugins', 'Eklentiler'),
  ('settings', 'Site ayarları'),
  ('webmaster', 'Webmaster araçları'),
  ('system_logs', 'Sistem kayıtları'),
  ('activity_logs', 'Aktivite kayıtları'),
  ('users', 'Kullanıcılar')
ON CONFLICT (key) DO NOTHING;
