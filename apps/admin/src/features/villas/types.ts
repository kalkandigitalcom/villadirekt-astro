export interface VillaImage {
  id: string;
  status: "pending" | "ready" | "failed";
  fileBase: string | null;
  width: number | null;
  height: number | null;
  isCover: boolean;
  sortOrder: number;
  errorMessage: string | null;
  /** Bekleyen kaydın yükleme bağlantısının süresi geçti (tarayıcı dosyayı gönderemedi). Elle silinir. */
  uploadAbandoned?: boolean;
  alts: Record<string, string>;
  variants: { width: number; height: number; url: string }[];
}

export interface VillaDetail {
  id: string;
  realTitle: string | null;
  regionId: string | null;
  ownerId: string | null;
  owner: { id: string; firstName: string | null; lastName: string | null } | null;
  isActive: boolean;
  deletedAt: string | null;
  revision: number;
  maxGuests: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  bedroomLayout: { bed: "single" | "double" | "double_single"; count: number }[] | null;
  bathroomLayout: { bath: "ensuite" | "shared"; count: number }[] | null;
  cleaningFeeMinor: number | null;
  cleaningCurrency: string;
  cleaningWaivedFromNights: number | null;
  depositMinor: number | null;
  depositCurrency: string;
  poolHeatingFeeMinor: number | null;
  poolHeatingCurrency: string;
  poolHeatingMonths: number[] | null;
  minimumStayNights: number | null;
  checkInTime: string | null;
  checkOutTime: string | null;
  prepaymentRateBp: number | null;
  commissionRateBp: number;
  latitude: string | null;
  longitude: string | null;
  tourismDocumentNumber: string | null;
  noindex: boolean;
  sortOrder: number;
  hasPrivateLink: boolean;
  publishedAt: string | null;
  translations: {
    locale: string;
    title: string;
    slug: string;
    description: string | null;
    badge: string | null;
    seoTitle: string | null;
    seoDescription: string | null;
  }[];
  typeIds: string[];
  featureIds: string[];
  ruleIds: string[];
  inclusionIds: string[];
  pools: {
    kind: "main" | "indoor" | "child";
    poolType: string | null;
    // API (numeric sütun) metin döndürür: "4.00"; formda sayıya dönebilir.
    widthM: number | string | null;
    lengthM: number | string | null;
    depthM: number | string | null;
    sheltered: boolean;
  }[];
  distances: { placeId: string; value: number; unit: "km" | "m" }[];
  videos: string[];
  images: VillaImage[];
  readiness: {
    blocking: { code: string; detail?: string }[];
    warnings: { code: string; detail?: string }[];
  };
}

export const READINESS_LABEL: Record<string, string> = {
  MISSING_DEFAULT_TRANSLATION: "Varsayılan dilde başlık yok",
  MISSING_REGION: "Bölge seçilmedi",
  INACTIVE_REGION: "Bölge pasif",
  MISSING_CAPACITY: "Kapasite girilmedi",
  NO_IMAGES: "Hazır görsel yok",
  NO_COVER: "Kapak görseli yok",
  NO_FUTURE_PRICES: "Gelecek 12 ay için fiyat yok",
  PRICE_GAPS: "Fiyatsız dönemler var",
  MISSING_TRANSLATION: "Çevirisi eksik dil",
  IMAGES_PROCESSING: "Tamamlanmamış (işlenen ya da yarım kalmış) görseller var",
  MISSING_OWNER: "Mülk sahibi seçilmedi",
};
