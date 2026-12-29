import { formatDate, formatDateTime, formatMoneyShort } from "../../lib/format.ts";
import { permissionName } from "../users/permissions.tsx";

/** Kayıt türlerinin okunur adı (işlemin kaydı silinmişse veya adı yoksa bu görünür). */
const ENTITY: Record<string, string> = {
  reservations: "Rezervasyon",
  villas: "Villa",
  users: "Kullanıcı",
  regions: "Bölge",
  property_owners: "Mülk sahibi",
  pages: "Sayfa",
  blog_posts: "Blog yazısı",
  blog_categories: "Blog kategorisi",
  menu_items: "Menü",
  faqs: "Soru",
  media_assets: "Görsel",
  offer_requests: "Teklif talebi",
  contact_messages: "Mesaj",
  villa_reviews: "Yorum",
  shared_villa_lists: "Paylaşım listesi",
  site_settings: "Ayarlar",
  exchange_rates: "Döviz kuru",
  payment_methods: "Ödeme yöntemi",
  bank_accounts: "Banka hesabı",
  western_union_accounts: "Western Union",
  mail_outbox: "E-posta",
  jobs: "Otomatik iş",
  locales: "Dil",
  roles: "Rol",
  role_permissions: "Rol",
  user_roles: "Kullanıcı",
  user_permission_overrides: "Kullanıcı",
};
export const entityName = (type: string | null) => (type ? (ENTITY[type] ?? null) : null);

/** Kaydın paneldeki sayfası (silinen kayıtta bağlantı verilmez). */
export function entityHref(e: {
  entityType: string | null;
  entityId: string | null;
  action: string;
}): string | null {
  if (!e.entityId || /delete|purge/.test(e.action)) return null;
  const path = {
    reservations: "/rezervasyonlar",
    villas: "/villalar",
    users: "/kullanicilar",
    user_roles: "/kullanicilar",
    user_permission_overrides: "/kullanicilar",
    pages: "/icerik/sayfalar",
    blog_posts: "/icerik/blog",
    offer_requests: "/teklif-talepleri",
    contact_messages: "/mesajlar",
  }[e.entityType ?? ""];
  return path && /^[0-9a-f-]{36}$/i.test(e.entityId) ? `${path}/${e.entityId}` : null;
}

const FIELD: Record<string, string> = {
  status: "Durum",
  reason: "Sebep",
  automatic: "Kendiliğinden",
  isActive: "Yayında",
  is_active: "Hesap açık",
  isEnabled: "Açık",
  isFeatured: "Öne çıkan",
  noindex: "Google'da çıkmasın",
  email: "E-posta",
  toEmail: "Alıcı",
  full_name: "Ad soyad",
  fullName: "Ad soyad",
  guestName: "Misafir",
  phone: "Telefon",
  totp_enabled: "Telefon koduyla koruma",
  password_changed_at: "Şifre değişimi",
  permission_key: "İzin",
  effect: "Tür",
  expires_at: "Bitiş",
  expiresAt: "Bitiş",
  name: "Ad",
  description: "Açıklama",
  title: "Başlık",
  titles: "Başlıklar",
  realTitle: "Villanın gerçek adı",
  translations: "Metinler",
  locales: "Diller",
  position: "Sıra",
  sortOrder: "Sıra",
  ids: "Sıralama",
  href: "Bağlantı",
  rating: "Puan",
  note: "Not",
  notes: "Not",
  internalNote: "İç not",
  internalNoteChanged: "İç not değişti",
  checkIn: "Giriş",
  checkOut: "Çıkış",
  firstNight: "İlk gece",
  lastNight: "Son gece",
  nights: "Gece",
  guests: "Kişi",
  adults: "Yetişkin",
  children: "Çocuk",
  currency: "Para birimi",
  rate: "Kur",
  nightlyMinor: "Gecelik fiyat",
  fixedMinor: "Sabit gecelik fiyat",
  percentBp: "İndirim oranı",
  paidTryMinor: "Alınan ödeme",
  prepaymentPaidTryMinor: "Alınan ön ödeme",
  onArrivalPaidTryMinor: "Girişte alınan ödeme",
  prepaymentTryMinor: "Ön ödeme",
  totalTryMinor: "Toplam",
  ownerDiscountTryMinor: "Ev sahibi indirimi",
  companyDiscountTryMinor: "Şirket indirimi",
  prepaymentPercent: "Ön ödeme yüzdesi",
  repriced: "Fiyat yeniden hesaplandı",
  bankName: "Banka",
  iban: "IBAN",
  accountHolder: "Hesap sahibi",
  paypalEmail: "PayPal adresi",
  siteName: "Site adı",
  contactPhone: "İletişim telefonu",
  contactEmail: "İletişim e-postası",
  contactAddress: "Adres",
  whatsapp: "WhatsApp",
  businessHours: "Çalışma saatleri",
  defaultLocale: "Ana dil",
  defaultCurrency: "Ana para birimi",
  maxStayNights: "En uzun konaklama (gece)",
  orphanGapRuleEnabled: "Kısa boşluk kuralı",
  heroEnabled: "Vitrin alanı",
  watermarkEnabled: "Fotoğraf damgası",
  watermarkOpacity: "Damga saydamlığı",
  watermarkPosition: "Damga yeri",
  watermarkSizePercent: "Damga boyutu",
  multilingualEnabled: "Çok dil",
  gtmContainerId: "Google Tag Manager",
  privacyPageId: "KVKK sayfası",
  termsPageId: "Kiralama koşulları sayfası",
  cookiePageId: "Çerez sayfası",
  socialLinks: "Sosyal medya",
  instagramUsername: "Instagram",
  mailFromName: "Gönderen adı",
  mailFromAddress: "Gönderen e-posta",
  minStayNights: "En az gece",
  maxGuests: "En çok kişi",
  bedrooms: "Yatak odası",
  bathrooms: "Banyo",
  rooms: "Odalar",
  regionId: "Bölge",
  ownerId: "Mülk sahibi",
  typeIds: "Villa tipleri",
  featureIds: "Özellikler",
  videos: "Videolar",
  villaIds: "Villalar",
  checkInTime: "Giriş saati",
  checkOutTime: "Çıkış saati",
  depositMinor: "Depozito",
  cleaningFeeMinor: "Temizlik ücreti",
  tourismDocumentNumber: "Turizm belge numarası",
  template: "E-posta türü",
  ok: "Başarılı",
  warnings: "Eksikler",
  revoked: "Kapatılan bağlantı",
};
export const fieldName = (key: string) => FIELD[key] ?? null;

const VALUE: Record<string, string> = {
  pending: "Bekliyor",
  confirmed: "Onaylandı",
  cancelled: "İptal edildi",
  rejected: "Reddedildi",
  expired: "Süresi doldu",
  contacted: "İletişime geçildi",
  closed: "Kapandı",
  sent: "Gönderildi",
  none: "Yok",
  grant: "İzin verildi",
  deny: "Kapatıldı",
  percent: "Yüzde",
  fixed: "Sabit fiyat",
};
/** Uzun metin, liste ve iç içe veri tek satırda okunmaz: yalnız değiştiği söylenir (null). */
export function showValue(key: string, v: unknown, row: Record<string, unknown>): string | null {
  if (v === undefined || v === null || v === "") return "Boş";
  if (typeof v === "boolean") return v ? "Evet" : "Hayır";
  if (typeof v === "number") {
    if (key === "percentBp") return `%${v / 100}`;
    if (key.endsWith("TryMinor")) return formatMoneyShort(v, "TRY");
    if (key.endsWith("Minor")) {
      const cur = row["currency"] ?? row["fixedCurrency"];
      return typeof cur === "string" ? formatMoneyShort(v, cur) : String(v / 100);
    }
    return String(v);
  }
  if (typeof v === "string") {
    if (key === "permission_key") return permissionName(v);
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return formatDate(v);
    if (/^\d{4}-\d{2}-\d{2}T/.test(v)) return formatDateTime(v);
    if (/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(v)) return null;
    return VALUE[v] ?? (v.length > 160 ? `${v.slice(0, 160)}…` : v);
  }
  if (Array.isArray(v))
    return v.every((x) => typeof x === "string" && !/^[0-9a-f]{8}-/i.test(x)) && v.length <= 6
      ? v.length
        ? v.join(", ")
        : "Boş"
      : null;
  return null;
}

type Doc = Record<string, unknown>;
const doc = (v: unknown): Doc =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Doc) : {};

export interface Change {
  key: string;
  label: string;
  before: string | null;
  after: string | null;
}
/**
 * Okunur fark. `changes`: iki tarafta da olan ve değişen alanlar. `facts`: yalnız bir tarafta bulunan (ekleme, silme)
 * alanlar. Adı bilinmeyenler `other` sayısına girer; ham hâli ayrıca gösterilir.
 */
export function readDiff(beforeRaw: unknown, afterRaw: unknown) {
  const before = doc(beforeRaw);
  const after = doc(afterRaw);
  const changes: Change[] = [];
  const facts: { key: string; label: string; value: string }[] = [];
  let other = 0;
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const both = key in before && key in after;
    if (both && JSON.stringify(before[key]) === JSON.stringify(after[key])) continue;
    const label = fieldName(key);
    if (!label) {
      other += both ? 1 : 0;
      continue;
    }
    if (both)
      changes.push({
        key,
        label,
        before: showValue(key, before[key], before),
        after: showValue(key, after[key], after),
      });
    else {
      const side = key in after ? after : before;
      const value = showValue(key, side[key], side);
      if (value && value !== "Boş") facts.push({ key, label, value });
    }
  }
  return { changes, facts, other };
}

/** Toplu fiyat/indirim kayıtları: her dönem bir satır. */
export function readPeriods(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x) => {
    const r = doc(x);
    if (typeof r["firstNight"] !== "string" || typeof r["lastNight"] !== "string") return [];
    const value = ["nightlyMinor", "fixedMinor", "percentBp"]
      .filter((k) => typeof r[k] === "number")
      .map((k) => showValue(k, r[k], r))[0];
    return [
      `${formatDate(r["firstNight"])} – ${formatDate(r["lastNight"])}${value ? `: ${value}` : ""}`,
    ];
  });
}
