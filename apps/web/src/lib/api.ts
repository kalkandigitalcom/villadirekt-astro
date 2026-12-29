import { env } from "./env.ts";

/**
 * API istemcisi (SSR). 404 → null (sayfa yok); diğer hatalar → ApiUnavailable (site 503 gösterir,
 * yanlışlıkla "sayfa yok" demez). Zaman aşımı 5 sn. Ziyaretçi IP'si token uçlarının hız sınırı için iletilir.
 */
export class ApiUnavailable extends Error {
  constructor(
    readonly status: number,
    path: string,
  ) {
    super(`API ${status}: ${path}`);
    this.name = "ApiUnavailable";
  }
}

export async function apiGet<T>(
  path: string,
  opts: { ip?: string | undefined } = {},
): Promise<T | null> {
  let res: Response;
  try {
    res = await fetch(`${env.apiUrl}/public/v1${path}`, {
      headers: { accept: "application/json", ...(opts.ip ? { "x-real-ip": opts.ip } : {}) },
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new ApiUnavailable(0, path);
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new ApiUnavailable(res.status, path);
  return (await res.json()) as T;
}

/** Sunucu tarafı POST (yalnız teklif gibi okuma amaçlı uçlar; site sunucusu ziyaretçi IP'sini iletir). */
export async function apiPost<T>(
  path: string,
  body: unknown,
  opts: { ip?: string | undefined } = {},
): Promise<{ status: number; data: T | null }> {
  let res: Response;
  try {
    res = await fetch(`${env.apiUrl}/public/v1${path}`, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        ...(opts.ip ? { "x-real-ip": opts.ip } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new ApiUnavailable(0, path);
  }
  if (res.status >= 500 || res.status === 429) throw new ApiUnavailable(res.status, path);
  return { status: res.status, data: res.ok ? ((await res.json()) as T) : null };
}

/* ───────────── API yanıt tipleri (public/content.ts ile eşleşir) ───────────── */

export interface Img {
  src: string;
  width: number;
  height: number;
  srcset: string;
  alt: string | null;
}
export interface Alternate {
  locale: string;
  path: string;
}
export interface MenuItem {
  name: string;
  href: string | null;
  external: boolean;
  children: { name: string; href: string; external: boolean }[];
}
export interface Site {
  /** "Kiralık villalar" sayfası metinleri (adminden); eski API'de yok. */
  allVillas?: {
    title: string | null;
    intro: string | null;
    metaTitle: string | null;
    metaDescription: string | null;
  };
  /** Görüntüleme para birimi kurları (1 birim = kaç TL); eski API'de yok. */
  rates?: Partial<Record<"EUR" | "USD" | "GBP", number>>;
  /** Ana görüntüleme para birimi (Ayarlar → Genel); eski API'de yok (TL). */
  defaultCurrency?: "TRY" | "EUR" | "USD" | "GBP";
  defaultLocale: string;
  locales: string[];
  locale: string;
  siteName: string | null;
  contact: { email: string | null; phone: string | null; address: string | null };
  /** Instagram kullanıcı adı (@ olmadan); eski API'de yok. */
  instagram?: string | null;
  /** Diğer sosyal medya hesapları (ad + adres). */
  social?: { name: string; url: string }[];
  businessHours: string | null;
  footerCopyright: string | null;
  seo: { title: string | null; description: string | null; image: Img | null };
  logo: Img | null;
  footerLogo: Img | null;
  /** Siteyi yapanın logosu (panel logosu, beyaz); yüklenmemişse adı yazılır. */
  developerLogo?: Img | null;
  hero: {
    enabled: boolean;
    title: string | null;
    subtitle: string | null;
    badge: string | null;
    primaryCta: { text: string; href: string } | null;
    secondaryCta: { text: string; href: string } | null;
    background: Img | null;
    overlayOpacity: number | null;
  };
  pageHeroBackground: Img | null;
  menu: MenuItem[];
  /** KVKK aydınlatma ve kiralama koşulları sayfaları (seçili ve yayında değilse null). */
  legal: {
    privacy: { title: string; path: string } | null;
    terms: { title: string; path: string } | null;
    /** Çerez politikası (seçili sayfa; yoksa KVKK metni). Eski API'de yok. */
    cookies?: { title: string; path: string } | null;
  };
  /** Sekme simgesi boyutları (kare, WebP); yüklenmemişse null. Eski API'de yok. */
  favicon?: { size: number; url: string }[] | null;
  /** Google Tag Manager kimliği (yoksa izleme ve çerez bandı yok). Eski API'de yok. */
  analytics?: { gtmId: string | null } & TrackingCodes;
}
/** Panelde Ayarlar › Analiz ve reklam'da girilen kodlar (boş = araç kapalı). Eski API'de yok. */
export interface TrackingCodes {
  ga4Id?: string | null;
  clarityId?: string | null;
  metaPixelId?: string | null;
  googleAdsId?: string | null;
  googleAdsLabel?: string | null;
  tiktokPixelId?: string | null;
  googleVerification?: string | null;
  metaVerification?: string | null;
}
export interface VillaCard {
  id: string;
  title: string;
  slug: string;
  path: string;
  badge: string | null;
  regionName: string | null;
  /** Bir üst bölge; eski API'de olmayabilir. */
  parentRegionName?: string | null;
  maxGuests: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  image: Img | null;
  /** "…'den başlayan" gecelik fiyat, TRY kuruş; fiyat yoksa null. */
  fromNightlyMinor: number | null;
  /** En yakın indirim dönemi. Eski API'de olmayabilir. */
  discount?: {
    firstNight: string;
    lastNight: string;
    percent: number | null;
    /** Dönemin en düşük indirimli geceliği ve indirimsiz hali. Eski API'de olmayabilir. */
    nightlyMinor?: number;
    baseNightlyMinor?: number;
  } | null;
  /** Onaylı misafir yorumlarının ortalaması ve sayısı; yorum yoksa null. */
  rating?: { average: number; count: number } | null;
  /** Kişiye özel listede yayında olmayan villa. */
  hidden?: true;
}
/** Villa sayfasındaki onaylı misafir yorumları (öne çıkan önce, sonra en yeni). */
export interface VillaReviews {
  count: number;
  average: number | null;
  items: {
    id: string;
    guestName: string;
    rating: number;
    comment: string;
    stayDate: string | null;
    featured: boolean;
    createdAt: string;
  }[];
}
export interface PostCard {
  title: string;
  slug: string;
  path: string;
  excerpt: string | null;
  publishedAt: string | null;
  image: Img | null;
  category: { name: string; path: string } | null;
}
export interface HomeReviews {
  count: number;
  average: number | null;
  items: {
    id: string;
    guestName: string;
    rating: number;
    comment: string;
    stayDate: string | null;
    createdAt: string;
    /** `path`: villa bu dilde yayında değilse null. */
    villa: { title: string; path: string | null; image: Img | null };
  }[];
}
export interface Home {
  /** Anasayfada gösterilen villa tipleri; `villaCount`: tipte sitede görünen villa sayısı. */
  villaTypes: { name: string; path: string; image: Img | null; villaCount: number }[];
  /** Öne çıkan bölgeler (kapaklı, villası olan; en çok villalı 6). */
  regions?: {
    name: string;
    path: string;
    about: string | null;
    image: Img | null;
    villaCount: number;
    fromNightlyMinor: number | null;
  }[];
  villas: VillaCard[];
  /** İndirimi olan villalar (tarihi en yakın önce). Eski API'de olmayabilir. */
  deals?: VillaCard[];
  /** Sık sorulan sorular (yayındaki, bu dilde çevirisi olan; admin sırasıyla). Düz metin. */
  faqs?: { question: string; answer: string }[];
  /** Misafir yorumları (öne çıkan önce, sonra en yeni; en çok 9). Ortalama ve sayı bütün onaylı yorumlardandır. */
  reviews?: HomeReviews;
  posts: PostCard[];
}
export interface Page {
  title: string;
  excerpt: string | null;
  body: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  noindex: boolean;
  cover: Img | null;
  updatedAt: string;
  alternates: Alternate[];
}
export interface BlogList {
  category: {
    name: string;
    description: string | null;
    seoTitle: string | null;
    seoDescription: string | null;
    path: string;
    alternates: Alternate[];
  } | null;
  page: number;
  perPage: number;
  total: number;
  items: PostCard[];
}
export interface Post {
  title: string;
  excerpt: string | null;
  body: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  author: string | null;
  publishedAt: string;
  updatedAt: string;
  noindex: boolean;
  cover: Img | null;
  ogImage: Img | null;
  category: { name: string; path: string } | null;
  related: PostCard[];
  alternates: Alternate[];
}
export interface Villa {
  id: string;
  locale: string;
  title: string;
  slug: string;
  /** Onaylı misafir yorumları (eski önbellekte olmayabilir). */
  reviews?: VillaReviews;
  /** Düz metin (JSON-LD). */
  description: string | null;
  /** API'de temizlenmiş biçimli açıklama. */
  descriptionHtml: string | null;
  badge: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  noindex: boolean;
  privateLink: boolean;
  maxGuests: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  /** Yatak odaları: odadaki çift/tek kişilik yatak sayısı ve bu düzendeki oda sayısı. */
  bedroomLayout: { double: number; single: number; count: number }[] | null;
  /** Banyo kartları. */
  bathroomLayout: { bath: "ensuite" | "shared"; count: number }[] | null;
  minimumStayNights: number | null;
  checkInTime: string | null;
  checkOutTime: string | null;
  /** "…'den başlayan" gecelik fiyat, TRY kuruş. */
  fromNightlyMinor: number | null;
  /** Dönem fiyatları (TRY kuruş/gece, indirim dahil; bugünden itibaren). Eski API'de olmayabilir. */
  pricePeriods?: {
    firstNight: string;
    lastNight: string;
    nightlyMinor: number;
    baseNightlyMinor?: number;
  }[];
  /** Güncel kurlar (1 birim = kaç TL); yalnız tanımlı olanlar. Eski API'de olmayabilir. */
  rates?: Partial<Record<"GBP" | "EUR" | "USD", number>>;
  /** Benzer villalar (en çok 3). Eski API'de olmayabilir. */
  similar?: VillaCard[];
  /** Ek ücretler (TL kuruş). Eski API'de olmayabilir. */
  fees?: {
    cleaningMinor: number | null;
    cleaningFreeFromNights: number | null;
    depositMinor: number | null;
    poolHeatingNightlyMinor: number | null;
    poolHeatingMonths: number[] | null;
  } | null;
  /** Özellikler ikonlarıyla (ikon anahtarı @villa/contracts FEATURE_ICONS). Eski API'de olmayabilir. */
  featureItems?: { name: string; icon: string }[];
  ruleItems?: { name: string; icon: string }[];
  inclusionItems?: { name: string; icon: string }[];
  /** Özellik ikonlarının rengi ve boyutu (site ayarı). */
  featureIconStyle?: { color: string; size: number };
  /** Yayında mı (takvim ve teklif yalnız yayındaki villada). */
  bookable: boolean;
  location: { lat: number; lng: number } | null;
  tourismDocumentNumber: string | null;
  region: { name: string; path: string }[];
  types: { name: string; path: string }[];
  features: string[];
  rules: string[];
  inclusions: string[];
  pools: {
    kind: string;
    poolType: string | null;
    widthM: string | null;
    lengthM: string | null;
    depthM: string | null;
    sheltered: boolean | null;
  }[];
  /** `icon`: FEATURE_ICONS anahtarı (eski API'de olmayabilir). */
  distances: { title: string; value: number; unit: "km" | "m"; icon?: string }[];
  videos: string[];
  images: Img[];
  alternates: Alternate[];
}
export interface SearchItem extends VillaCard {
  stay: {
    nights: number;
    accommodationMinor: number;
    /** Temizlik (eşiği geçen konaklamada 0). Eski API'de yok. */
    cleaningMinor?: number;
    /** Konaklama + temizlik. */
    totalMinor: number;
    /** İndirimsiz toplam (indirim varsa üstü çizili). */
    totalBeforeDiscountMinor?: number;
    nightlyAverageMinor: number;
  } | null;
}
/** Kısa süreli tarihler: bir boşluk = bir kart (fiyat o tarihlerin toplamı). */
export interface ShortStayItem extends VillaCard {
  stay: NonNullable<SearchItem["stay"]>;
  checkIn: string;
  checkOut: string;
}
export interface ShortStays {
  asOf: string;
  /** Bugünün ayından başlayan aylar; gece sayısına göre AYRI villa sayısı. */
  months: { month: string; nights: { nights: number; villas: number }[] }[];
  items: ShortStayItem[];
  total: number;
  page: number;
  perPage: number;
  applied: {
    month: string | null;
    nights: number | null;
    region: string | null;
    type: string | null;
    guests: number | null;
  };
}
export interface ShortStaysData {
  result: ShortStays;
  filters: SearchFilters;
}
export interface SearchApplied {
  checkIn: string | null;
  checkOut: string | null;
  guests: number | null;
  /** Toplam kişinin kaçı çocuk. */
  children?: number;
  /** Esnek tarih (±3 gün). */
  flex?: boolean;
  bedrooms: number | null;
  /** Tek bölge seçiliyse o; çoklu seçimde null (liste `regions`). */
  region: { slug: string; name: string } | null;
  regions: { slug: string; name: string }[];
  type: { slug: string; name: string } | null;
  types: { slug: string; name: string }[];
  features: string[];
  heatedPool: boolean;
  childPool: boolean;
  indoorPool: boolean;
  shelteredPool: boolean;
  priceMin: number | null;
  priceMax: number | null;
  sort: "recommended" | "price_asc" | "price_desc" | "capacity_asc" | "capacity_desc";
  /** Sayfa başına (12/30/50/100). */
  pageSize?: number;
}
export interface SearchResult {
  items: SearchItem[];
  total: number;
  page: number;
  perPage: number;
  dateError: string | null;
  applied: SearchApplied;
  /** Esnek tarih (±3 gün) ek sonuçları: yalnız son sayfada dolu; fiyatsız. */
  flexible?: SearchItem[];
  flexibleCount?: number;
}
export interface SearchFilters {
  /** `villaCount`: alt bölgeler dahil yayındaki villa sayısı (eski API'de yok). */
  regions: { slug: string; name: string; depth: number; villaCount?: number }[];
  types: { slug: string; name: string }[];
  features: { id: string; name: string }[];
}
export interface SearchData {
  result: SearchResult;
  filters: SearchFilters;
}
export interface Listing {
  name: string;
  description?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  cover: Img | null;
  breadcrumb?: { name: string; path: string }[];
  children?: { name: string; path: string }[];
  villas: VillaCard[];
  page: number;
  perPage: number;
  total: number;
  alternates: Alternate[];
}
export interface SharedList {
  title: string | null;
  note: string | null;
  expiresAt: string | null;
  /** Seçilen konaklama; tarihsiz ya da tarihi geçmiş listede null. */
  checkIn: string | null;
  checkOut: string | null;
  guests: number | null;
  /** `availability` yalnız tarihli listede: boş, ±3 gün içinde boş, uygun değil. */
  villas: (VillaCard & {
    stay?: SearchItem["stay"];
    availability?: "free" | "nearby" | "taken";
  })[];
}

/** Misafirin paylaştığı favori listesi (o anda yayında olan villalar, paylaşım sırasıyla). */
export interface SharedFavorites {
  createdAt: string;
  expiresAt: string;
  /** Paylaşıldığı andaki villa sayısı (sonradan yayından kalkanlar dahil). */
  total: number;
  villas: VillaCard[];
}

/* ───────────── Takvim ve teklif (Faz 8.3) ───────────── */
export interface Availability {
  villaId: string;
  from: string;
  to: string;
  today: string;
  busy: { checkIn: string; checkOut: string }[];
  /** Onay bekleyen talepler (takvimi kapatmaz; sarı gösterilir). Eski API'de olmayabilir. */
  pending?: { checkIn: string; checkOut: string }[];
  unpriced: { checkIn: string; checkOut: string }[];
  rules: { minNights: number | null; orphanRuleEnabled: boolean; maxNights: number };
  /** Gecelik fiyat aralıkları (TRY kuruş, indirim dahil); eski API'de olmayabilir. */
  nightly?: {
    checkIn: string;
    checkOut: string;
    nightlyMinor: number;
    baseNightlyMinor?: number;
  }[];
}
export interface QuoteView {
  currency: "TRY";
  accommodationMinor: number;
  discountMinor: number;
  cleaningMinor: number;
  poolHeatingMinor: number;
  totalMinor: number;
  prepaymentMinor: number;
  remainingMinor: number;
  depositMinor: number | null;
}
export interface QuoteSegment {
  checkIn: string;
  checkOut: string;
  nights: number;
  currency: string;
  nightlyMinor: number;
  baseNightlyMinor: number | null;
}
export interface Quote {
  bookable: boolean;
  nights: number;
  reasons: { code: string; message: string; minNights?: number }[];
  poolHeatingOffered: boolean;
  breakdown: {
    segments: QuoteSegment[];
    exchangeRates: { currency: string; rate: string | null }[];
  } | null;
  prepayment: QuoteView | null;
  fullPayment: QuoteView | null;
}
export interface BookingRequestData {
  villa: Villa;
  stay: { checkIn: string; checkOut: string; guests: number | null; poolHeating: boolean } | null;
  quote: Quote | null;
  paymentMethods: PaymentMethod[];
}
/** Rezervasyon formundaki ödeme yöntemi; `name` bu dilde girilmemişse null. */
export interface PaymentMethod {
  id: string;
  type: "credit_card" | "bank_transfer" | "western_union" | "cash" | "paypal";
  name: string | null;
}
