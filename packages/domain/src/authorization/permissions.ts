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

  ["regions.view", "Bölgeleri görme", false],
  ["regions.manage", "Bölge oluşturma, düzenleme, taşıma", false],

  ["catalog.view", "Tip, özellik, kural ve fiyata dahilleri görme", false],
  ["catalog.manage", "Tip, özellik, kural ve fiyata dahilleri yönetme", false],
  ["media.manage", "Görsel ve video yönetme", false],

  ["owners.view", "Mülk sahiplerini görme (kişisel veri)", true],
  ["owners.manage", "Mülk sahiplerini yönetme (kişisel veri)", true],

  ["prices.view", "Fiyat ve indirimleri görme", false],
  ["prices.manage", "Fiyat ve indirimleri yönetme", false],

  ["availability.view", "Takvim ve doluluğu görme", false],
  ["availability.manage", "Takvim kapatma ve harici takvimleri yönetme", false],

  ["reservations.view", "Rezervasyonları görme", false],
  ["reservations.create", "Rezervasyon oluşturma", false],
  ["reservations.update", "Rezervasyon düzenleme", false],
  ["reservations.cancel", "Rezervasyon iptal etme / reddetme", false],
  ["reservations.confirm_payment", "Ödemeyi onaylama", true],
  ["reservations.view_pii", "Misafir kimlik/pasaport numarasını görme", true],

  ["payments.view", "Ödeme yöntemlerini ve hesapları görme", false],
  ["payments.manage", "Ödeme yöntemlerini ve hesapları yönetme", true],
  ["finance.view", "Finans ve komisyon raporları", false],
  ["reports.view", "Raporları görme", false],

  ["content.view", "Sayfa, blog, menü ve içerikleri görme", false],
  ["content.manage", "Sayfa, blog, menü ve içerikleri yönetme", false],
  ["reviews.manage", "Yorumları yönetme", false],

  ["inquiries.view", "Teklif talepleri ve mesajları görme", false],
  ["inquiries.manage", "Teklif talepleri ve mesajları yönetme", false],

  ["users.view", "Kullanıcıları görme", false],
  ["users.manage", "Kullanıcı oluşturma, rol atama, ek izin/kısıtlama", true],
  ["roles.manage", "Rol oluşturma ve rol izinlerini düzenleme", true],

  ["settings.view", "Site ayarlarını görme", false],
  ["settings.manage", "Site ayarlarını ve sistem parametrelerini değiştirme", true],
  ["integrations.manage", "Entegrasyonları (Kiraligim, KTB, mail) yönetme", true],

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
