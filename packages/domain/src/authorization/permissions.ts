/**
 * İZİN KATALOĞU — tek kaynak.
 *
 * İzin anahtarı `modül.işlem` biçimindedir. API her uç noktada bu anahtarlardan
 * birini ister; veritabanındaki `permissions` tablosu migration ile bu listeyle
 * birebir eşitlenir (eşitlik testle korunur). Yeni izin = buraya bir satır + migration.
 *
 * `critical`: yetki yükseltmeye, kişisel veriye veya sistemin tamamına etki eden izinler.
 * Arayüzde ayrıca işaretlenir; denetim kaydında öne çıkar.
 */
export const PERMISSION_DEFINITIONS = [
  ["dashboard.view", "Panel özetini görme", false],

  ["villas.view", "Villaları görme", false],
  ["villas.create", "Villa oluşturma", false],
  ["villas.update", "Villa düzenleme", false],
  ["villas.publish", "Villayı yayına alma / yayından kaldırma", false],
  ["villas.delete", "Villa silme", true],

  ["media.create", "Görsel ve video yükleme", false],
  ["media.update", "Görsel ve video düzenleme (sıra, açıklama, kapak)", false],
  ["media.delete", "Görsel ve video silme", false],

  ["regions.view", "Bölgeleri görme", false],
  ["regions.create", "Bölge ve alt bölge oluşturma", false],
  ["regions.update", "Bölge düzenleme ve taşıma", false],
  ["regions.delete", "Bölge silme", false],

  ["catalog.view", "Tip, özellik, kural ve fiyata dahilleri görme", false],
  ["catalog.create", "Tip, özellik, kural ve fiyata dahil oluşturma", false],
  ["catalog.update", "Tip, özellik, kural ve fiyata dahil düzenleme", false],
  ["catalog.delete", "Tip, özellik, kural ve fiyata dahil silme", false],

  ["owners.view", "Mülk sahiplerini görme (kişisel ve banka verisi)", true],
  ["owners.create", "Mülk sahibi oluşturma", true],
  ["owners.update", "Mülk sahibi düzenleme", true],
  ["owners.delete", "Mülk sahibi silme", true],

  ["prices.view", "Fiyat ve indirimleri görme", false],
  ["prices.create", "Fiyat dönemi ve indirim oluşturma", false],
  ["prices.update", "Fiyat dönemi ve indirim düzenleme", false],
  ["prices.delete", "Fiyat dönemi ve indirim silme", false],

  ["availability.view", "Takvim ve doluluğu görme", false],
  ["availability.create", "Takvim kapatma, harici takvim ekleme", false],
  ["availability.update", "Takvim bloğu ve harici takvim düzenleme", false],
  ["availability.delete", "Takvim bloğu ve harici takvim silme", false],

  ["reservations.view", "Rezervasyonları ve ödeme durumunu görme", false],
  ["reservations.create", "Rezervasyon oluşturma", false],
  ["reservations.update", "Rezervasyon düzenleme", false],
  ["reservations.cancel", "Rezervasyon iptal etme / reddetme", false],
  ["reservations.confirm_payment", "Ödemeyi onaylama", true],

  ["guests.view_pii", "Misafir kişisel verilerini görme (kimlik, telefon, e-posta)", true],

  ["payments.view", "Ödeme yöntemlerini ve hesapları görme", false],
  ["payments.create", "Ödeme yöntemi ve hesap oluşturma", true],
  ["payments.update", "Ödeme yöntemi ve hesap düzenleme", true],
  ["payments.delete", "Ödeme yöntemi ve hesap silme", true],

  ["finance.view", "Finans ve komisyon raporlarını görme", false],
  ["reports.view", "Raporları görme", false],

  ["content.view", "Sayfa, blog, menü ve içerikleri görme", false],
  ["content.create", "İçerik oluşturma", false],
  ["content.update", "İçerik düzenleme", false],
  ["content.publish", "İçeriği yayına alma / yayından kaldırma", false],
  ["content.delete", "İçerik silme", false],

  ["reviews.view", "Misafir yorumlarını görme", false],
  ["reviews.approve", "Yorumu onaylama / yayından kaldırma", false],
  ["reviews.delete", "Yorum silme", false],

  ["inquiries.view", "Teklif talepleri ve mesajları görme", false],
  ["inquiries.update", "Teklif talebi ve mesajı yanıtlama / durumunu değiştirme", false],
  ["inquiries.delete", "Teklif talebi ve mesaj silme", false],

  ["users.view", "Kullanıcıları görme", false],
  ["users.create", "Kullanıcı davet etme", true],
  ["users.update", "Kullanıcı bilgilerini düzenleme (ad, e-posta)", true],
  ["users.deactivate", "Kullanıcıyı pasife alma / yeniden aktifleştirme", true],
  ["users.delete", "Kullanıcı silme", true],
  ["users.assign_roles", "Kullanıcıya rol atama / rol kaldırma", true],
  ["users.manage_permissions", "Kullanıcıya özel ek izin / kısıtlama tanımlama", true],
  [
    "users.reset_credentials",
    "Şifre sıfırlama bağlantısı, 2FA sıfırlama, oturumları kapatma",
    true,
  ],

  ["roles.view", "Rolleri ve izinlerini görme", false],
  ["roles.create", "Rol oluşturma", true],
  ["roles.update", "Rol düzenleme ve rol izinlerini değiştirme", true],
  ["roles.delete", "Rol silme", true],

  ["settings.view", "Site ayarlarını görme", false],
  ["settings.update", "Site ayarlarını ve sistem parametrelerini değiştirme", true],

  ["integrations.view", "Entegrasyon durumunu görme", false],
  ["integrations.update", "Entegrasyonları (Kiraligim, KTB, mail) yapılandırma", true],

  ["audit.view", "Denetim kayıtlarını görme", true],
  ["system.view", "Zamanlanmış işler ve mail kuyruğunu görme", false],
] as const satisfies readonly (readonly [string, string, boolean])[];

export type PermissionKey = (typeof PERMISSION_DEFINITIONS)[number][0];

export interface PermissionDefinition {
  readonly key: PermissionKey;
  readonly module: string;
  readonly action: string;
  readonly description: string;
  readonly critical: boolean;
}

export const PERMISSIONS: readonly PermissionDefinition[] = PERMISSION_DEFINITIONS.map(
  ([key, description, critical]) => {
    const [module, action] = key.split(".") as [string, string];
    return { key, module, action, description, critical };
  },
);

export const PERMISSION_KEYS: ReadonlySet<PermissionKey> = new Set(PERMISSIONS.map((p) => p.key));

/** Biçim: küçük harf modül, nokta, küçük harf işlem (alt çizgi serbest). */
export const PERMISSION_KEY_PATTERN = /^[a-z][a-z_]*\.[a-z][a-z_]*$/;

export function isPermissionKey(value: unknown): value is PermissionKey {
  return typeof value === "string" && PERMISSION_KEYS.has(value as PermissionKey);
}
