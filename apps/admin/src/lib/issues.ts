import type { ApiIssue } from "./api.ts";

/**
 * Sunucunun alan hatasını ("translations.1.defaultMetaDescription") yöneticinin formda gördüğü ada çevirir:
 * "Google açıklaması (DE)". Dil, gönderilen gövdedeki aynı satırın `locale` değerinden bulunur.
 */
const LABELS: Record<string, string> = {
  // Ortak
  translations: "Dil metinleri",
  title: "Başlık",
  name: "Ad",
  slug: "Adres (slug)",
  description: "Açıklama",
  body: "İçerik",
  excerpt: "Özet",
  badge: "Rozet",
  seoTitle: "SEO başlığı",
  seoDescription: "SEO açıklaması",
  question: "Soru",
  answer: "Cevap",
  note: "Not",
  notes: "Notlar",
  internalNote: "İç not",
  reason: "Gerekçe",
  sortOrder: "Sıra",
  icon: "İkon",
  isActive: "Yayın durumu",
  coverAssetId: "Kapak görseli",
  ogImageAssetId: "Paylaşım görseli",
  parentId: "Üst kayıt",
  categoryId: "Kategori",
  publishedAt: "Yayın tarihi",
  url: "Bağlantı",
  href: "Bağlantı",
  email: "E-posta",
  phone: "Telefon",
  phone2: "İkinci telefon",
  country: "Ülke",
  city: "Şehir",
  address: "Adres",
  // Ayarlar
  siteName: "Site adı",
  contactEmail: "İletişim e-postası",
  contactPhone: "İletişim telefonu",
  contactAddress: "Adres",
  instagramUsername: "Instagram",
  socialLinks: "Sosyal medya",
  facebook: "Facebook",
  tiktok: "TikTok",
  youtube: "YouTube",
  x: "X (Twitter)",
  pinterest: "Pinterest",
  linkedin: "LinkedIn",
  mailFromAddress: "Gönderen e-posta",
  mailFromName: "Gönderen adı",
  defaultLocale: "Ana dil",
  defaultCurrency: "Sitede görünen para birimi",
  prepaymentPercent: "Ön ödeme oranı (%)",
  maxStayNights: "En uzun konaklama (gece)",
  privacyPageId: "Gizlilik (KVKK) sayfası",
  termsPageId: "Kiralama koşulları sayfası",
  cookiePageId: "Çerez politikası sayfası",
  gtmContainerId: "Google Tag Manager kodu",
  ga4Id: "Google Analytics",
  clarityId: "Microsoft Clarity",
  metaPixelId: "Meta Pixel",
  googleAdsId: "Google Ads",
  googleAdsLabel: "Google Ads dönüşüm etiketi",
  tiktokPixelId: "TikTok Pixel",
  googleVerification: "Google Search Console",
  metaVerification: "Meta alan adı doğrulama",
  heroPrimaryCtaHref: "1. düğme nereye gitsin",
  heroSecondaryCtaHref: "2. düğme nereye gitsin",
  watermarkPosition: "Filigranın yeri",
  watermarkSizePercent: "Filigran boyutu",
  watermarkOpacity: "Filigran belirginliği",
  featureIconColor: "İkon rengi",
  featureIconSize: "İkon boyutu",
  heroTitle: "Büyük başlık",
  heroSubtitle: "Başlığın altındaki yazı",
  heroBadgeText: "Başlığın üstündeki küçük yazı",
  heroPrimaryCtaText: "1. düğmenin yazısı",
  heroSecondaryCtaText: "2. düğmenin yazısı",
  footerCopyright: "Sitenin en altındaki yazı",
  businessHours: "Çalışma saatleri",
  defaultMetaTitle: "Google başlığı",
  defaultMetaDescription: "Google açıklaması",
  allVillasTitle: "Kiralık villalar: sayfa başlığı",
  allVillasIntro: "Kiralık villalar: sayfa metni",
  allVillasMetaTitle: "Kiralık villalar: Google başlığı",
  allVillasMetaDescription: "Kiralık villalar: Google açıklaması",
  // Ödeme hesapları ve kurlar
  paypalEmail: "PayPal e-posta adresi",
  bankName: "Banka adı",
  accountHolder: "Hesap sahibi",
  iban: "IBAN",
  recipientName: "Alıcı adı",
  rate: "Kur",
  currency: "Para birimi",
  // Villa
  realTitle: "Villanın gerçek ismi",
  regionId: "Bölge",
  ownerId: "Mülk sahibi",
  maxGuests: "Kapasite (kişi)",
  bedrooms: "Yatak odası",
  bathrooms: "Banyo",
  bedroomLayout: "Yatak odası düzeni",
  bathroomLayout: "Banyo düzeni",
  latitude: "Enlem",
  longitude: "Boylam",
  videos: "Video",
  pools: "Havuz",
  widthM: "En (m)",
  lengthM: "Boy (m)",
  depthM: "Derinlik (m)",
  distances: "Mesafe",
  placeId: "Yer",
  value: "Değer",
  unit: "Birim",
  count: "Adet",
  checkInTime: "Giriş saati",
  checkOutTime: "Çıkış saati",
  minimumStayNights: "Minimum gece",
  prepaymentRateBp: "Ön ödeme %",
  commissionRateBp: "Komisyon %",
  tourismDocumentNumber: "Turizm belgesi numarası",
  cleaningFeeMinor: "Temizlik ücreti",
  cleaningWaivedFromNights: "Temizlik ücretsiz (gece)",
  depositMinor: "Hasar depozitosu",
  poolHeatingFeeMinor: "Havuz ısıtma ücreti",
  poolHeatingMonths: "Havuz ısıtma ayları",
  typeIds: "Villa tipleri",
  featureIds: "Özellikler",
  ruleIds: "Ev kuralları",
  inclusionIds: "Fiyata dahil",
  // Fiyat, takvim, rezervasyon
  firstNight: "İlk gece",
  lastNight: "Son gece",
  startDate: "Başlangıç tarihi",
  endDate: "Bitiş tarihi",
  nightlyAmount: "Gecelik fiyat",
  fixedAmount: "Özel gecelik fiyat",
  percent: "İndirim yüzdesi",
  icalUrl: "iCal bağlantısı",
  checkIn: "Giriş tarihi",
  checkOut: "Çıkış tarihi",
  guests: "Kişi sayısı",
  guestName: "Misafir adı",
  guestNames: "Misafir",
  identityNumber: "Kimlik / pasaport no",
  paymentMethodId: "Ödeme yöntemi",
  prepaymentAmount: "Ön ödeme tutarı",
  prepaymentPaid: "Yapılan ön ödeme",
  onArrivalPaid: "Kapıda alınan ödeme",
  specialDiscount: "Rezervasyona özel indirim",
  owner: "Emlak sahibi indirimi",
  company: "Firma indirimi",
  // Kullanıcılar ve diğerleri
  fullName: "Ad soyad",
  firstName: "Ad",
  lastName: "Soyad",
  currentPassword: "Mevcut şifre",
  newPassword: "Yeni şifre",
  roleIds: "Roller",
  permissions: "Yetkiler",
  key: "Anahtar",
  sourceId: "Bağlanacak kayıt",
  villaIds: "Villalar",
  villaId: "Villa",
  expiresAt: "Son geçerlilik",
  author: "Yorum sahibi",
  stayDate: "Konaklama tarihi",
  message: "Mesaj",
};

const at = (node: unknown, key: string): unknown =>
  node !== null && typeof node === "object" ? (node as Record<string, unknown>)[key] : undefined;

/** Yolu gezer: etiket ("Havuz 2 › Derinlik (m)") ve dil kodlu yol ("translations.de.seoTitle"). */
export function describeIssue(
  issue: ApiIssue,
  body: unknown,
): { label: string; localePath: string } {
  const names: string[] = [];
  const localePath: string[] = [];
  let locale: string | null = null;
  let node: unknown = body;
  const parts = issue.path ? String(issue.path).split(".") : [];
  parts.forEach((part, i) => {
    node = at(node, part);
    if (/^\d+$/.test(part)) {
      const l = at(node, "locale");
      if (typeof l === "string" && /^[a-z]{2}$/.test(l)) {
        locale = l;
        localePath.push(l);
        // "Dil metinleri › Başlık (DE)" yerine yalnız "Başlık (DE)".
        if (i < parts.length - 1) names.pop();
        return;
      }
      localePath.push(part);
      const last = names.pop();
      names.push(`${last ?? "Satır"} ${Number(part) + 1}`);
      return;
    }
    localePath.push(part);
    names.push(LABELS[part] ?? part);
  });
  const label = names.join(" › ") + (locale ? ` (${(locale as string).toUpperCase()})` : "");
  return { label, localePath: localePath.join(".") };
}

const MAX_LINES = 5;
/** Bildirim metni: başlık + her sorun ayrı satırda; çoksa kalanı sayı olarak. */
export function issuesText(message: string, issues: ApiIssue[]): string {
  const lines = [
    ...new Set(issues.map((i) => (i.label ? `• ${i.label}: ${i.message}` : `• ${i.message}`))),
  ];
  const head = message === "Geçersiz istek." ? "Kaydedilemedi. Şu alanları düzeltin:" : message;
  const shown = lines.slice(0, MAX_LINES);
  if (lines.length > MAX_LINES) shown.push(`… ve ${lines.length - MAX_LINES} alan daha`);
  return [head, ...shown].join("\n");
}
