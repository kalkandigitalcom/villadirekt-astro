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

export const CatalogItemCreateSchema = z.object({
  sortOrder: z.number().int().min(0).max(100_000).optional(),
  showOnHomepage: z.boolean().optional(),
  translations: z.array(CatalogTranslationInput).min(1).max(10),
});
export const CatalogItemUpdateSchema = z.object({
  sortOrder: z.number().int().min(0).max(100_000).optional(),
  showOnHomepage: z.boolean().optional(),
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

export const VillaCreateSchema = z.object({
  realTitle: z.string().trim().min(1).max(160),
  regionId: uuid.nullable().default(null),
  translations: z.array(VillaTranslationInput).min(1).max(10),
});

const room = z.object({
  name: z.string().trim().min(1).max(80),
  detail: z.string().trim().max(200).default(""),
});
const minorAmount = z.number().int().min(0).max(1_000_000_000_000);
const optionalPositive = z.number().int().min(1).max(10_000).nullable();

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
  realTitle: z.string().trim().min(1).max(160),
  regionId: uuid.nullable(),
  ownerId: uuid.nullable(),
  maxGuests: optionalPositive,
  bedrooms: z.number().int().min(0).max(100).nullable(),
  bathrooms: z.number().int().min(0).max(100).nullable(),
  bedroomLayout: z.array(room).max(50).nullable(),
  bathroomLayout: z.array(room).max(50).nullable(),
  pricingCurrency: CurrencySchema,
  cleaningFeeMinor: minorAmount.nullable(),
  cleaningCurrency: CurrencySchema,
  cleaningWaivedFromNights: optionalPositive,
  depositMinor: minorAmount.nullable(),
  depositCurrency: CurrencySchema,
  poolHeatingFeeMinor: minorAmount.nullable(),
  poolHeatingCurrency: CurrencySchema,
  poolHeatingMonths: z.array(z.number().int().min(1).max(12)).max(12).nullable(),
  minimumStayNights: optionalPositive,
  prepaymentRateBp: z.number().int().min(1).max(10_000).nullable(),
  commissionRateBp: z.number().int().min(0).max(10_000),
  latitude: coordinate(90),
  longitude: coordinate(180),
  tourismDocumentNumber: z.string().trim().max(40).nullable(),
  noindex: z.boolean(),
  sortOrder: z.number().int().min(0).max(100_000),
  translations: z.array(VillaTranslationInput).min(1).max(10),
  typeIds: z.array(uuid).max(50),
  featureIds: z.array(uuid).max(300),
  ruleIds: z.array(uuid).max(100),
  inclusionIds: z.array(uuid).max(100),
  pools: z.array(PoolInput).max(3),
  distances: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(80),
        distance: z.string().trim().min(1).max(40),
      }),
    )
    .max(50),
  /** YouTube bağlantısı veya video kimliği. */
  videos: z.array(z.string().trim().min(1).max(300)).max(20),
});
export type VillaSave = z.infer<typeof VillaSaveSchema>;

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
  fixedCurrency: CurrencySchema.optional(),
  mode: z.enum(["strict", "overwrite"]).default("strict"),
});

export const PriceQuerySchema = z.object({
  from: CalendarDateSchema.optional(),
  to: CalendarDateSchema.optional(),
});
