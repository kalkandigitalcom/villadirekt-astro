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
  ('media.create', 'media', 'create', 'Görsel ve video yükleme', false),
  ('media.update', 'media', 'update', 'Görsel ve video düzenleme (sıra, açıklama, kapak)', false),
  ('media.delete', 'media', 'delete', 'Görsel ve video silme', false),
  ('regions.view', 'regions', 'view', 'Bölgeleri görme', false),
  ('regions.create', 'regions', 'create', 'Bölge ve alt bölge oluşturma', false),
  ('regions.update', 'regions', 'update', 'Bölge düzenleme ve taşıma', false),
  ('regions.delete', 'regions', 'delete', 'Bölge silme', false),
  ('catalog.view', 'catalog', 'view', 'Tip, özellik, kural ve fiyata dahilleri görme', false),
  ('catalog.create', 'catalog', 'create', 'Tip, özellik, kural ve fiyata dahil oluşturma', false),
  ('catalog.update', 'catalog', 'update', 'Tip, özellik, kural ve fiyata dahil düzenleme', false),
  ('catalog.delete', 'catalog', 'delete', 'Tip, özellik, kural ve fiyata dahil silme', false),
  ('owners.view', 'owners', 'view', 'Mülk sahiplerini görme (kişisel ve banka verisi)', true),
  ('owners.create', 'owners', 'create', 'Mülk sahibi oluşturma', true),
  ('owners.update', 'owners', 'update', 'Mülk sahibi düzenleme', true),
  ('owners.delete', 'owners', 'delete', 'Mülk sahibi silme', true),
  ('prices.view', 'prices', 'view', 'Fiyat ve indirimleri görme', false),
  ('prices.create', 'prices', 'create', 'Fiyat dönemi ve indirim oluşturma', false),
  ('prices.update', 'prices', 'update', 'Fiyat dönemi ve indirim düzenleme', false),
  ('prices.delete', 'prices', 'delete', 'Fiyat dönemi ve indirim silme', false),
  ('availability.view', 'availability', 'view', 'Takvim ve doluluğu görme', false),
  ('availability.create', 'availability', 'create', 'Takvim kapatma, harici takvim ekleme', false),
  ('availability.update', 'availability', 'update', 'Takvim bloğu ve harici takvim düzenleme', false),
  ('availability.delete', 'availability', 'delete', 'Takvim bloğu ve harici takvim silme', false),
  ('reservations.view', 'reservations', 'view', 'Rezervasyonları ve ödeme durumunu görme', false),
  ('reservations.create', 'reservations', 'create', 'Rezervasyon oluşturma', false),
  ('reservations.update', 'reservations', 'update', 'Rezervasyon düzenleme', false),
  ('reservations.cancel', 'reservations', 'cancel', 'Rezervasyon iptal etme / reddetme', false),
  ('reservations.confirm_payment', 'reservations', 'confirm_payment', 'Ödemeyi onaylama', true),
  ('guests.view_pii', 'guests', 'view_pii', 'Misafir kişisel verilerini görme (kimlik, telefon, e-posta)', true),
  ('payments.view', 'payments', 'view', 'Ödeme yöntemlerini ve hesapları görme', false),
  ('payments.create', 'payments', 'create', 'Ödeme yöntemi ve hesap oluşturma', true),
  ('payments.update', 'payments', 'update', 'Ödeme yöntemi ve hesap düzenleme', true),
  ('payments.delete', 'payments', 'delete', 'Ödeme yöntemi ve hesap silme', true),
  ('finance.view', 'finance', 'view', 'Finans ve komisyon raporlarını görme', false),
  ('reports.view', 'reports', 'view', 'Raporları görme', false),
  ('content.view', 'content', 'view', 'Sayfa, blog, menü ve içerikleri görme', false),
  ('content.create', 'content', 'create', 'İçerik oluşturma', false),
  ('content.update', 'content', 'update', 'İçerik düzenleme', false),
  ('content.publish', 'content', 'publish', 'İçeriği yayına alma / yayından kaldırma', false),
  ('content.delete', 'content', 'delete', 'İçerik silme', false),
  ('reviews.view', 'reviews', 'view', 'Misafir yorumlarını görme', false),
  ('reviews.approve', 'reviews', 'approve', 'Yorumu onaylama / yayından kaldırma', false),
  ('reviews.delete', 'reviews', 'delete', 'Yorum silme', false),
  ('inquiries.view', 'inquiries', 'view', 'Teklif talepleri ve mesajları görme', false),
  ('inquiries.update', 'inquiries', 'update', 'Teklif talebi ve mesajı yanıtlama / durumunu değiştirme', false),
  ('inquiries.delete', 'inquiries', 'delete', 'Teklif talebi ve mesaj silme', false),
  ('users.view', 'users', 'view', 'Kullanıcıları görme', false),
  ('users.create', 'users', 'create', 'Kullanıcı davet etme', true),
  ('users.update', 'users', 'update', 'Kullanıcı bilgilerini düzenleme (ad, e-posta)', true),
  ('users.deactivate', 'users', 'deactivate', 'Kullanıcıyı pasife alma / yeniden aktifleştirme', true),
  ('users.delete', 'users', 'delete', 'Kullanıcı silme', true),
  ('users.assign_roles', 'users', 'assign_roles', 'Kullanıcıya rol atama / rol kaldırma', true),
  ('users.manage_permissions', 'users', 'manage_permissions', 'Kullanıcıya özel ek izin / kısıtlama tanımlama', true),
  ('users.reset_credentials', 'users', 'reset_credentials', 'Şifre sıfırlama bağlantısı, 2FA sıfırlama, oturumları kapatma', true),
  ('roles.view', 'roles', 'view', 'Rolleri ve izinlerini görme', false),
  ('roles.create', 'roles', 'create', 'Rol oluşturma', true),
  ('roles.update', 'roles', 'update', 'Rol düzenleme ve rol izinlerini değiştirme', true),
  ('roles.delete', 'roles', 'delete', 'Rol silme', true),
  ('settings.view', 'settings', 'view', 'Site ayarlarını görme', false),
  ('settings.update', 'settings', 'update', 'Site ayarlarını ve sistem parametrelerini değiştirme', true),
  ('integrations.view', 'integrations', 'view', 'Entegrasyon durumunu görme', false),
  ('integrations.update', 'integrations', 'update', 'Entegrasyonları (Kiraligim, KTB, mail) yapılandırma', true),
  ('audit.view', 'audit', 'view', 'Denetim kayıtlarını görme', true),
  ('system.view', 'system', 'view', 'Zamanlanmış işler ve mail kuyruğunu görme', false);
--> statement-breakpoint
INSERT INTO roles (key, name, description, is_system, grants_all) VALUES
  ('super_admin', 'Super Admin', 'Tüm yetkiler (gelecekte eklenecekler dahil); rol yönetimi. Değiştirilemez.', true, true),
  ('admin', 'Admin', 'Rol oluşturma ve düzenleme dışında tüm işlemler.', false, false),
  ('editor', 'Editör', 'Villa, bölge, katalog ve içerik hazırlar; yayınlama ve silme yetkisi yoktur.', false, false),
  ('reservation_manager', 'Rezervasyon Yöneticisi', 'Rezervasyon, takvim ve misafir talepleri; ödeme durumunu görür, onaylayamaz.', false, false),
  ('finance', 'Finans', 'Ödeme onayı, ödeme yöntemleri ve hesaplar, finans raporları.', false, false),
  ('viewer', 'Görüntüleyici', 'Operasyonel ekranları yalnız görüntüler; finans, kullanıcı, ayar ve kişisel veri yok.', false, false);
--> statement-breakpoint
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, p.key FROM roles r CROSS JOIN unnest(ARRAY['dashboard.view', 'villas.view', 'villas.create', 'villas.update', 'villas.publish', 'villas.delete', 'media.create', 'media.update', 'media.delete', 'regions.view', 'regions.create', 'regions.update', 'regions.delete', 'catalog.view', 'catalog.create', 'catalog.update', 'catalog.delete', 'owners.view', 'owners.create', 'owners.update', 'owners.delete', 'prices.view', 'prices.create', 'prices.update', 'prices.delete', 'availability.view', 'availability.create', 'availability.update', 'availability.delete', 'reservations.view', 'reservations.create', 'reservations.update', 'reservations.cancel', 'reservations.confirm_payment', 'guests.view_pii', 'payments.view', 'payments.create', 'payments.update', 'payments.delete', 'finance.view', 'reports.view', 'content.view', 'content.create', 'content.update', 'content.publish', 'content.delete', 'reviews.view', 'reviews.approve', 'reviews.delete', 'inquiries.view', 'inquiries.update', 'inquiries.delete', 'users.view', 'users.create', 'users.update', 'users.deactivate', 'users.delete', 'users.assign_roles', 'users.manage_permissions', 'users.reset_credentials', 'roles.view', 'settings.view', 'settings.update', 'integrations.view', 'integrations.update', 'audit.view', 'system.view']) AS p(key)
WHERE r.key = 'admin';
--> statement-breakpoint
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, p.key FROM roles r CROSS JOIN unnest(ARRAY['dashboard.view', 'villas.view', 'villas.create', 'villas.update', 'media.create', 'media.update', 'regions.view', 'regions.create', 'regions.update', 'catalog.view', 'catalog.create', 'catalog.update', 'prices.view', 'availability.view', 'content.view', 'content.create', 'content.update', 'reviews.view', 'inquiries.view']) AS p(key)
WHERE r.key = 'editor';
--> statement-breakpoint
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, p.key FROM roles r CROSS JOIN unnest(ARRAY['dashboard.view', 'villas.view', 'regions.view', 'prices.view', 'availability.view', 'availability.create', 'availability.update', 'availability.delete', 'reservations.view', 'reservations.create', 'reservations.update', 'reservations.cancel', 'guests.view_pii', 'payments.view', 'inquiries.view', 'inquiries.update']) AS p(key)
WHERE r.key = 'reservation_manager';
--> statement-breakpoint
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, p.key FROM roles r CROSS JOIN unnest(ARRAY['dashboard.view', 'villas.view', 'owners.view', 'prices.view', 'reservations.view', 'reservations.confirm_payment', 'payments.view', 'payments.create', 'payments.update', 'payments.delete', 'finance.view', 'reports.view']) AS p(key)
WHERE r.key = 'finance';
--> statement-breakpoint
INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, p.key FROM roles r CROSS JOIN unnest(ARRAY['dashboard.view', 'villas.view', 'regions.view', 'catalog.view', 'prices.view', 'availability.view', 'reservations.view', 'content.view', 'reviews.view', 'inquiries.view']) AS p(key)
WHERE r.key = 'viewer';
--> statement-breakpoint
SELECT set_config('app.authz_system', 'off', true);
