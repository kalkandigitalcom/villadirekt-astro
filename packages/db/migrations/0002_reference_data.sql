-- ════════════════════════════════════════════════════════════════════
-- 0002 — REFERANS VERİSİ (scripts/generate-reference-data.ts ile ÜRETİLİR; elle düzenlemeyin)
-- Diller, izin kataloğu ve başlangıç rolleri. Super Admin dışındaki roller
-- kurulumdan sonra panelden düzenlenebilir ve silinebilir.
-- ════════════════════════════════════════════════════════════════════

SELECT set_config('app.authz_system', 'on', true);
--> statement-breakpoint
INSERT INTO locales (code, is_enabled, sort_order) VALUES ('tr', true, 0), ('en', true, 1), ('de', true, 2);
--> statement-breakpoint
INSERT INTO site_settings (id) VALUES (1);
--> statement-breakpoint
INSERT INTO permissions (key, module, action, description, is_critical) VALUES
  ('dashboard.view', 'dashboard', 'view', 'Panel özetini görme', false),
  ('villas.view', 'villas', 'view', 'Villaları görme', false),
  ('villas.create', 'villas', 'create', 'Villa oluşturma', false),
  ('villas.update', 'villas', 'update', 'Villa düzenleme', false),
  ('villas.publish', 'villas', 'publish', 'Villayı yayına alma / yayından kaldırma', false),
  ('villas.delete', 'villas', 'delete', 'Villa silme', true),
  ('regions.view', 'regions', 'view', 'Bölgeleri görme', false),
  ('regions.manage', 'regions', 'manage', 'Bölge oluşturma, düzenleme, taşıma', false),
  ('catalog.view', 'catalog', 'view', 'Tip, özellik, kural ve fiyata dahilleri görme', false),
  ('catalog.manage', 'catalog', 'manage', 'Tip, özellik, kural ve fiyata dahilleri yönetme', false),
  ('media.manage', 'media', 'manage', 'Görsel ve video yönetme', false),
  ('owners.view', 'owners', 'view', 'Mülk sahiplerini görme (kişisel veri)', true),
  ('owners.manage', 'owners', 'manage', 'Mülk sahiplerini yönetme (kişisel veri)', true),
  ('prices.view', 'prices', 'view', 'Fiyat ve indirimleri görme', false),
  ('prices.manage', 'prices', 'manage', 'Fiyat ve indirimleri yönetme', false),
  ('availability.view', 'availability', 'view', 'Takvim ve doluluğu görme', false),
  ('availability.manage', 'availability', 'manage', 'Takvim kapatma ve harici takvimleri yönetme', false),
  ('reservations.view', 'reservations', 'view', 'Rezervasyonları görme', false),
  ('reservations.create', 'reservations', 'create', 'Rezervasyon oluşturma', false),
  ('reservations.update', 'reservations', 'update', 'Rezervasyon düzenleme', false),
  ('reservations.cancel', 'reservations', 'cancel', 'Rezervasyon iptal etme / reddetme', false),
  ('reservations.confirm_payment', 'reservations', 'confirm_payment', 'Ödemeyi onaylama', true),
  ('reservations.view_pii', 'reservations', 'view_pii', 'Misafir kimlik/pasaport numarasını görme', true),
  ('payments.view', 'payments', 'view', 'Ödeme yöntemlerini ve hesapları görme', false),
  ('payments.manage', 'payments', 'manage', 'Ödeme yöntemlerini ve hesapları yönetme', true),
  ('finance.view', 'finance', 'view', 'Finans ve komisyon raporları', false),
  ('reports.view', 'reports', 'view', 'Raporları görme', false),
  ('content.view', 'content', 'view', 'Sayfa, blog, menü ve içerikleri görme', false),
  ('content.manage', 'content', 'manage', 'Sayfa, blog, menü ve içerikleri yönetme', false),
  ('reviews.manage', 'reviews', 'manage', 'Yorumları yönetme', false),
  ('inquiries.view', 'inquiries', 'view', 'Teklif talepleri ve mesajları görme', false),
  ('inquiries.manage', 'inquiries', 'manage', 'Teklif talepleri ve mesajları yönetme', false),
  ('users.view', 'users', 'view', 'Kullanıcıları görme', false),
  ('users.manage', 'users', 'manage', 'Kullanıcı oluşturma, rol atama, ek izin/kısıtlama', true),
  ('roles.manage', 'roles', 'manage', 'Rol oluşturma ve rol izinlerini düzenleme', true),
  ('settings.view', 'settings', 'view', 'Site ayarlarını görme', false),
  ('settings.manage', 'settings', 'manage', 'Site ayarlarını ve sistem parametrelerini değiştirme', true),
  ('integrations.manage', 'integrations', 'manage', 'Entegrasyonları (Kiraligim, KTB, mail) yönetme', true),
  ('audit.view', 'audit', 'view', 'Denetim kayıtlarını görme', true),
  ('system.view', 'system', 'view', 'Zamanlanmış işler ve mail kuyruğunu görme', false);
--> statement-breakpoint
INSERT INTO roles (key, name, description, is_system, grants_all) VALUES
  ('super_admin', 'Super Admin', 'Tüm yetkiler; roller ve kritik ayarlar dahil. Değiştirilemez.', true, true),
  ('admin', 'Admin', 'Rol tanımlama dışında tüm işlemler.', false, false),
  ('editor', 'Editör', 'Villa, bölge, katalog ve site içeriği.', false, false),
  ('reservation_manager', 'Rezervasyon Yöneticisi', 'Rezervasyon, takvim, ödeme onayı ve misafir talepleri.', false, false),
  ('finance', 'Finans', 'Ödemeler, hesaplar, finans ve raporlar.', false, false),
  ('viewer', 'İzleyici', 'Kişisel veri içermeyen ekranları yalnız görüntüleme.', false, false);
--> statement-breakpoint
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, p.key FROM roles r CROSS JOIN unnest(ARRAY['dashboard.view', 'villas.view', 'villas.create', 'villas.update', 'villas.publish', 'villas.delete', 'regions.view', 'regions.manage', 'catalog.view', 'catalog.manage', 'media.manage', 'owners.view', 'owners.manage', 'prices.view', 'prices.manage', 'availability.view', 'availability.manage', 'reservations.view', 'reservations.create', 'reservations.update', 'reservations.cancel', 'reservations.confirm_payment', 'reservations.view_pii', 'payments.view', 'payments.manage', 'finance.view', 'reports.view', 'content.view', 'content.manage', 'reviews.manage', 'inquiries.view', 'inquiries.manage', 'users.view', 'users.manage', 'settings.view', 'settings.manage', 'integrations.manage', 'audit.view', 'system.view']) AS p(key)
WHERE r.key = 'admin';
--> statement-breakpoint
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, p.key FROM roles r CROSS JOIN unnest(ARRAY['dashboard.view', 'villas.view', 'villas.create', 'villas.update', 'villas.publish', 'regions.view', 'regions.manage', 'catalog.view', 'catalog.manage', 'media.manage', 'prices.view', 'availability.view', 'content.view', 'content.manage', 'reviews.manage', 'inquiries.view']) AS p(key)
WHERE r.key = 'editor';
--> statement-breakpoint
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, p.key FROM roles r CROSS JOIN unnest(ARRAY['dashboard.view', 'villas.view', 'regions.view', 'prices.view', 'availability.view', 'availability.manage', 'reservations.view', 'reservations.create', 'reservations.update', 'reservations.cancel', 'reservations.confirm_payment', 'reservations.view_pii', 'payments.view', 'inquiries.view', 'inquiries.manage']) AS p(key)
WHERE r.key = 'reservation_manager';
--> statement-breakpoint
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, p.key FROM roles r CROSS JOIN unnest(ARRAY['dashboard.view', 'villas.view', 'owners.view', 'prices.view', 'reservations.view', 'reservations.confirm_payment', 'payments.view', 'payments.manage', 'finance.view', 'reports.view']) AS p(key)
WHERE r.key = 'finance';
--> statement-breakpoint
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, p.key FROM roles r CROSS JOIN unnest(ARRAY['dashboard.view', 'villas.view', 'regions.view', 'catalog.view', 'prices.view', 'availability.view', 'reservations.view', 'payments.view', 'finance.view', 'reports.view', 'content.view', 'inquiries.view', 'users.view', 'settings.view', 'system.view']) AS p(key)
WHERE r.key = 'viewer';
--> statement-breakpoint
SELECT set_config('app.authz_system', 'off', true);
