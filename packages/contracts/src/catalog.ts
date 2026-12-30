import { isFeatureIconKey } from "./feature-icons.ts";
import { z } from "zod";

/**
 * ADMIN: bölgeler, katalog, mülk sahipleri, villalar, görseller, fiyatlar (Faz 4).
 *
 * Çok dilli içerik: her çevrilebilir kayıt `translations` dizisi taşır; `locale` site dillerinden
 * biri olmalıdır (sunucu doğrular). Slug verilmezse addan üretilir; verilirse biçimi ve dil içinde
 * benzersizliği kontrol edilir. Slug değişince eski adres kalıcı olarak yeni adrese yönlenir.
 */
const locale = z.string().regex(/^[a-z]{2}$/, "Geçersiz dil kodu");
const slug = z
  .string()
  .trim()
  .max(160)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Yalnız küçük harf, rakam ve tire");
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();
const uuid = z.uuid();
const coordinate = (limit: number) => z.number().min(-limit).max(limit).nullable().optional();

/** Takvim günü (YYYY-MM-DD). Fiyat dönemleri arayüzde "ilk gece – son gece" olarak girilir (son gece dahil). */
/** Yeni villanın ve saati girilmemiş villa formunun hazır saatleri. */
export const DEFAULT_CHECK_IN_TIME = "16:00";
export const DEFAULT_CHECK_OUT_TIME = "10:00";

export const CalendarDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-AA-GG biçiminde olmalı");
/** Tutar: ondalık metin (en fazla 2 hane), ör. "12500" veya "12500.50". */
export const AmountSchema = z.string().regex(/^\d{1,10}(\.\d{1,2})?$/, "Geçersiz tutar");
export const CurrencySchema = z.enum(["TRY", "USD", "EUR", "GBP"]);

/* ───────────── Bölgeler ───────────── */

export const RegionTranslationInput = z.object({
  locale,
  name: z.string().trim().min(1).max(120),
  slug: slug.optional(),
  description: optionalText(5000),
  seoTitle: optionalText(160),
  seoDescription: optionalText(320),
});

export const RegionCreateSchema = z.object({
  parentId: uuid.nullable().default(null),
  sortOrder: z.number().int().min(0).max(100_000).optional(),
  isActive: z.boolean().default(true),
  showInFilter: z.boolean().default(true),
  latitude: coordinate(90),
  longitude: coordinate(180),
  translations: z.array(RegionTranslationInput).min(1).max(10),
});

export const RegionUpdateSchema = z.object({
  sortOrder: z.number().int().min(0).max(100_000).optional(),
  isActive: z.boolean().optional(),
  showInFilter: z.boolean().optional(),
  latitude: coordinate(90),
  longitude: coordinate(180),
  /** Verilen diller eklenir/güncellenir. */
  translations: z.array(RegionTranslationInput).max(10).optional(),
  /** Silinecek diller (varsayılan dil silinemez). */
  removeLocales: z.array(locale).max(10).optional(),
});

export const RegionMoveSchema = z.object({
  parentId: uuid.nullable(),
  sortOrder: z.number().int().min(0).max(100_000).optional(),
});

export const ChildrenOrderSchema = z.object({ ids: z.array(uuid).max(1000) });

/* ───────────── Katalog (tip, özellik, kural, fiyata dahil) ───────────── */

export const CatalogTranslationInput = z.object({
  locale,
  name: z.string().trim().min(1).max(160),
  /** Yalnız villa tiplerinde (SEO sayfası olan tek katalog türü). */
  slug: slug.optional(),
});

/** Yalnız özelliklerde: ikon anahtarı (FEATURE_ICONS); null = addan otomatik öneri. */
const featureIcon = z
  .string()
  .regex(/^[a-z0-9-]{1,64}$/)
  .refine(isFeatureIconKey, "Geçersiz ikon")
  .nullable()
  .optional();

export const CatalogItemCreateSchema = z.object({
  sortOrder: z.number().int().min(0).max(100_000).optional(),
  showOnHomepage: z.boolean().optional(),
  icon: featureIcon,
  translations: z.array(CatalogTranslationInput).min(1).max(10),
});
export const CatalogItemUpdateSchema = z.object({
  sortOrder: z.number().int().min(0).max(100_000).optional(),
  showOnHomepage: z.boolean().optional(),
  icon: featureIcon,
  translations: z.array(CatalogTranslationInput).max(10).optional(),
  removeLocales: z.array(locale).max(10).optional(),
});
export const OrderSchema = z.object({ ids: z.array(uuid).max(1000) });

/* ───────────── Mülk sahipleri ───────────── */

export const OwnerInputSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  phone: z.string().trim().max(30).nullable().default(null),
  email: z.email().max(254).nullable().default(null),
  iban: z.string().trim().max(42).nullable().default(null),
});

/** Düzenlemede IBAN gönderilmezse kayıtlı IBAN değişmez (telefon düzeltmek için IBAN açtırılmaz); null siler. */
export const OwnerUpdateSchema = OwnerInputSchema.extend({
  iban: z.string().trim().max(42).nullable().optional(),
});

/* ───────────── Villalar ───────────── */

export const VillaTranslationInput = z.object({
  locale,
  title: z.string().trim().min(1).max(160),
  slug: slug.optional(),
  description: optionalText(20_000),
  badge: optionalText(60),
  seoTitle: optionalText(160),
  seoDescription: optionalText(320),
});

/** Villanın gerçek ismi (yalnız panelde; isteğe bağlı). Boş metin null sayılır. */
const realTitle = z
  .string()
  .trim()
  .max(160)
  .nullish()
  .transform((s) => s || null);

export const VillaCreateSchema = z.object({
  realTitle,
  regionId: uuid.nullable().default(null),
  translations: z.array(VillaTranslationInput).min(1).max(10),
});

export const DistanceUnitSchema = z.enum(["km", "m"]);
export type DistanceUnit = z.infer<typeof DistanceUnitSchema>;
/** Villa mesafesi: katalogdaki yer + sayı (en fazla 2 ondalık) + birim. */
export const DistanceInput = z.object({
  placeId: z.string().uuid(),
  value: z
    .number()
    .positive()
    .max(9_999_999)
    .refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, "En fazla 2 ondalık"),
  unit: DistanceUnitSchema,
});
export type DistanceSave = z.infer<typeof DistanceInput>;

/** Bir odadaki en fazla yatak (tür başına). */
export const MAX_BEDS = 10;
/** Eski kayıt biçimi: yatak tipi ve o tipteki oda sayısı ({ bed: "single", count: 2 }). */
const LEGACY_BEDS: Record<string, { double: number; single: number }> = {
  single: { double: 0, single: 1 },
  double: { double: 1, single: 0 },
  double_single: { double: 1, single: 1 },
};
/**
 * Yatak odası: içindeki çift ve tek kişilik yatak sayısı (en az bir yatak) ve bu düzendeki oda sayısı. Panel her odayı
 * ayrı kart olarak (count: 1) yazar. Eski biçim okunurken ve kaydedilirken yeni biçime çevrilir.
 */
export const BedroomSchema = z.preprocess(
  (raw) => {
    if (typeof raw !== "object" || raw === null || !("bed" in raw)) return raw;
    const { bed, ...rest } = raw as { bed: unknown };
    const beds = typeof bed === "string" ? LEGACY_BEDS[bed] : undefined;
    return beds ? { ...rest, ...beds } : raw;
  },
  z
    .object({
      double: z.number().int().min(0).max(MAX_BEDS),
      single: z.number().int().min(0).max(MAX_BEDS),
      count: z.number().int().min(1).max(50),
    })
    .refine((r) => r.double + r.single > 0, "Odada en az bir yatak olmalı"),
);
export type Bedroom = z.infer<typeof BedroomSchema>;

/** Banyo tipi (panelde "Başlık"). */
export const BathTypeSchema = z.enum(["ensuite", "shared"]);
export type BathType = z.infer<typeof BathTypeSchema>;
export const BATH_TYPE_LABELS: Record<BathType, string> = {
  ensuite: "Ebeveyn",
  shared: "Ortak kullanım",
};
/** Banyo kartı: banyo tipi ve adet. */
export const BathroomSchema = z.object({
  bath: BathTypeSchema,
  count: z.number().int().min(1).max(50),
});
export type Bathroom = z.infer<typeof BathroomSchema>;

/** Saklanan banyo listesi: yalnız geçerli kartlar (eski biçim atlanır). Boş liste null'dır. */
export function storedBathrooms(raw: unknown): Bathroom[] | null {
  if (!Array.isArray(raw)) return null;
  const out = raw.flatMap((x) => {
    const r = BathroomSchema.safeParse(x);
    return r.success ? [r.data] : [];
  });
  return out.length > 0 ? out : null;
}

/**
 * Saklanan yatak odası listesi: yalnız geçerli kartlar döner (eski biçimdeki {name, detail} kayıtlar atlanır,
 * bir sonraki kayıtta yeni biçimle yazılır). Boş liste null'dır.
 */
export function storedBedrooms(raw: unknown): Bedroom[] | null {
  if (!Array.isArray(raw)) return null;
  const out = raw.flatMap((x) => {
    const r = BedroomSchema.safeParse(x);
    return r.success ? [r.data] : [];
  });
  return out.length > 0 ? out : null;
}
const minorAmount = z.number().int().min(0).max(1_000_000_000_000);
const optionalPositive = z.number().int().min(1).max(10_000).nullable();
const clockTime = z
  .string()
  .trim()
  .regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, "Saat SS:DD biçiminde olmalı (ör. 16:00)")
  .nullish()
  .or(z.literal("").transform(() => null))
  .transform((s) => s || null);

export const PoolInput = z.object({
  kind: z.enum(["main", "indoor", "child"]),
  poolType: z.string().trim().max(80).nullable().default(null),
  widthM: z.number().positive().max(999).nullable().default(null),
  lengthM: z.number().positive().max(999).nullable().default(null),
  depthM: z.number().positive().max(99).nullable().default(null),
  sheltered: z.boolean().default(false),
});

/**
 * Villa kaydı TEK BELGE olarak kaydedilir: temel bilgiler, çeviriler, sınıflandırmalar, havuzlar,
 * mesafeler ve videolar aynı transaction'da güncellenir (ya hepsi ya hiçbiri).
 * `expectedRevision`: iki kişi aynı villayı düzenlerse ikinci kayıt reddedilir (veri ezilmez).
 * Yayın durumu ve görseller ayrı uçlardan yönetilir.
 */
export const VillaSaveSchema = z.object({
  expectedRevision: z.number().int().min(1),
  realTitle,
  regionId: uuid.nullable(),
  ownerId: uuid.nullable(),
  maxGuests: optionalPositive,
  bedrooms: z.number().int().min(0).max(100).nullable(),
  bathrooms: z.number().int().min(0).max(100).nullable(),
  bedroomLayout: z.array(BedroomSchema).max(50).nullable(),
  bathroomLayout: z.array(BathroomSchema).max(50).nullable(),
  cleaningFeeMinor: minorAmount.nullable(),
  cleaningCurrency: CurrencySchema,
  cleaningWaivedFromNights: optionalPositive,
  depositMinor: minorAmount.nullable(),
  depositCurrency: CurrencySchema,
  poolHeatingFeeMinor: minorAmount.nullable(),
  poolHeatingCurrency: CurrencySchema,
  poolHeatingMonths: z.array(z.number().int().min(1).max(12)).max(12).nullable(),
  minimumStayNights: optionalPositive,
  /** Giriş / çıkış saati "SS:DD" (24 saat); boş = belirtilmedi. */
  checkInTime: clockTime,
  checkOutTime: clockTime,
  prepaymentRateBp: z.number().int().min(1).max(10_000).nullable(),
  commissionRateBp: z.number().int().min(0).max(10_000),
  latitude: coordinate(90),
  longitude: coordinate(180),
  tourismDocumentNumber: z.string().trim().max(40).nullable(),
  noindex: z.boolean(),
  translations: z.array(VillaTranslationInput).min(1).max(10),
  typeIds: z.array(uuid).max(50),
  featureIds: z.array(uuid).max(300),
  ruleIds: z.array(uuid).max(100),
  inclusionIds: z.array(uuid).max(100),
  pools: z.array(PoolInput).max(3),
  /** Mesafeler: yer katalogdan (mesafe yerleri) seçilir; mesafe sayı + birim. */
  distances: z.array(DistanceInput).max(50),
  /** YouTube bağlantısı veya video kimliği. */
  /** Villada tek YouTube videosu (dizi biçimi korunur). */
  videos: z.array(z.string().trim().min(1).max(300)).max(1),
});
export type VillaSave = z.infer<typeof VillaSaveSchema>;

/**
 * Villa bilgilerinden açıklama yazdırma: formdaki (kaydedilmemiş olabilir) bilgiler gönderilir, yazı döner,
 * hiçbir şey kaydedilmez.
 */
export const VillaTextSchema = z.strictObject({
  ...VillaSaveSchema.pick({
    regionId: true,
    maxGuests: true,
    bedrooms: true,
    bathrooms: true,
    bedroomLayout: true,
    bathroomLayout: true,
    checkInTime: true,
    checkOutTime: true,
    typeIds: true,
    featureIds: true,
    ruleIds: true,
    inclusionIds: true,
    pools: true,
    distances: true,
  }).shape,
  title: z.string().trim().min(1, "Önce villanın başlığını yazın").max(200),
  locales: z
    .array(z.enum(["de", "tr", "en"]))
    .min(1)
    .max(3),
  length: z.enum(["short", "long"]),
  /** "Başka türlü yaz" her basışta artar. */
  variant: z.number().int().min(0).max(9999),
});
export interface VillaTextResult {
  texts: {
    locale: "de" | "tr" | "en";
    /** Dilin başlığı boşsa kullanılacak villa adı. */
    title: string;
    sections: { heading: string | null; text: string }[];
    html: string;
    seoTitle: string;
    seoDescription: string;
  }[];
  /** Girilirse yazıyı zenginleştirecek bilgiler. */
  missing: string[];
  /** Kayıtlı eski yazıda geçen ama panelde işaretli olmayan bilgiler. */
  hints: string[];
}

export const VillaListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  /** Alt bölgeler dahil. */
  regionId: uuid.optional(),
  status: z.enum(["all", "active", "draft", "deleted"]).default("all"),
  /** manual: sitedeki sıra; updated_desc: son değişen; title_asc: ada göre. */
  sort: z.enum(["manual", "updated_desc", "title_asc"]).default("manual"),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

/* ───────────── Görseller ───────────── */

/** Drive klasör (veya tek fotoğraf) bağlantısı; ayrıştırma sunucuda. */
export const DriveListSchema = z.strictObject({ url: z.string().trim().min(1).max(500) });
export const DriveImportSchema = z.strictObject({
  fileId: z.string().regex(/^[\w-]{10,120}$/),
  resourceKey: z
    .string()
    .regex(/^[\w-]{1,120}$/)
    .nullable()
    .default(null),
});
export interface DrivePhoto {
  fileId: string;
  resourceKey: string | null;
  name: string;
  bytes: number;
  thumb: string | null;
  /** Aktarılamıyorsa nedeni. */
  issue: string | null;
}
export interface DriveList {
  folder: string;
  photos: DrivePhoto[];
  /** Fotoğraf olmayan (video, belge) dosya sayısı. */
  skipped: number;
}

export const ImageUploadRequestSchema = z.object({
  contentType: z.string().max(100),
  byteSize: z.number().int().min(1),
});
export const ImageUpdateSchema = z.object({
  /** Dil → alt metin; boş metin o dilin alt metnini siler. */
  alts: z.record(locale, z.string().trim().max(200)),
});
export const ImageOrderSchema = z.object({ imageIds: z.array(uuid).max(200) });

/* ───────────── Fiyatlar ve indirimler ───────────── */

const nightRange = {
  firstNight: CalendarDateSchema,
  /** Son gece (dahil). Çıkış günü = son geceden bir sonraki gün. */
  lastNight: CalendarDateSchema,
};

export const PriceInputSchema = z.object({
  ...nightRange,
  nightlyAmount: AmountSchema,
  currency: CurrencySchema,
  /**
   * strict: mevcut bir dönemle çakışırsa reddedilir (409, çakışan dönem bildirilir).
   * overwrite: aralıktaki mevcut dönemler kırpılır/bölünür, aralık dışındaki geceler değişmez.
   */
  mode: z.enum(["strict", "overwrite"]).default("strict"),
});
/** Birden çok fiyat dönemi tek seferde (mesajdan giriş): ya hepsi kaydedilir ya hiçbiri. */
export const PriceBulkSchema = z.object({
  periods: z
    .array(z.object({ ...nightRange, nightlyAmount: AmountSchema, currency: CurrencySchema }))
    .min(1)
    .max(100),
  mode: z.enum(["strict", "overwrite"]).default("strict"),
});
/** Fiyat listesinin fotoğrafı (tarayıcıda küçültülmüş JPEG, base64). Yanıt: { text }. */
export const PricePhotoSchema = z.object({
  data: z
    .string()
    .max(1_900_000, "Fotoğraf çok büyük")
    .regex(/^\/9j\/[A-Za-z0-9+/]+=*$/, "Geçersiz fotoğraf"),
});
export const PriceUpdateSchema = z.object({
  ...nightRange,
  nightlyAmount: AmountSchema,
  currency: CurrencySchema,
});
export const RangeSchema = z.object(nightRange);

export const DiscountInputSchema = z.object({
  ...nightRange,
  kind: z.enum(["percent", "fixed"]),
  /** percent: 0.01–100 */
  percent: z.number().min(0.01).max(100).optional(),
  /** fixed: o gecenin nihai özel fiyatı */
  fixedAmount: AmountSchema.optional(),
  /** YOK SAYILIR: para birimi, seçilen tarihlerdeki fiyat döneminden sunucuda alınır (eski istemciler için kabul). */
  fixedCurrency: CurrencySchema.optional(),
  mode: z.enum(["strict", "overwrite"]).default("strict"),
});

export const PriceQuerySchema = z.object({
  from: CalendarDateSchema.optional(),
  to: CalendarDateSchema.optional(),
});

/** Villanın sırası (1'den başlar). swap: o sıradakiyle yer değiştirir; insert: araya girer, aradakiler birer kayar. */
export const VillaPositionSchema = z.object({
  position: z.number().int().min(1).max(100_000),
  mode: z.enum(["swap", "insert"]),
});
export type VillaPositionInput = z.infer<typeof VillaPositionSchema>;

/** Villanın iğnesinden yer mesafeleri: panelin o anki (kaydedilmemiş olabilir) konumu gönderilir, hiçbir şey kaydedilmez. */
export const DistanceSuggestSchema = z.strictObject({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
export interface DistanceSuggestion {
  items: { placeId: string; value: number; unit: "km" | "m"; found: string | null }[];
  /** unknown: yerin ne olduğu adından anlaşılmadı; not_found: çevrede yok; unavailable: harita yanıt vermedi. */
  missing: { placeId: string; reason: "unknown" | "not_found" | "unavailable" }[];
}
