import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { currency, id, minor, timestamps, createdAt } from "./_shared.ts";
import {
  SLUG_CHECK,
  features,
  houseRules,
  priceInclusions,
  propertyOwners,
  regions,
  villaTypes,
} from "./catalog.ts";
import { locales } from "./system.ts";

/** Türkçe karakter katlama + küçük harf + boşluk sadeleştirme (domain `normalizeSearchText` ile uyumlu). */
const searchable = (column: string) =>
  sql.raw(
    `btrim(regexp_replace(lower(translate(coalesce(${column}, ''), 'çÇğĞıİöÖşŞüÜâÂîÎûÛ', 'ccggiioossuuaaiiuu')), '[^a-z0-9]+', ' ', 'g'))`,
  );

/**
 * Villa — dil bağımsız bilgiler. Görünen ad, açıklama, rozet, SEO ve slug
 * dil bazında `villa_translations` tablosundadır (Türkçe dahil, tüm diller aynı modelde).
 *
 * Silme: villa soft delete ile kaldırılır (`deleted_at`). Rezervasyonu olan bir villa
 * fiziksel olarak silinemez (rezervasyon yabancı anahtarı RESTRICT).
 */
export const villas = pgTable(
  "villas",
  {
    id: id(),
    /** İç kullanım için gerçek ad (müşteriye gösterilmez). */
    realTitle: text(),
    realTitleSearch: text().generatedAlwaysAs(searchable("real_title")),

    /** Villanın bölgesi (ağacın herhangi bir seviyesi; genelde en alt). Üst bölge aramasında alt bölgeler dahil. */
    regionId: uuid().references(() => regions.id, { onDelete: "restrict" }),
    ownerId: uuid().references(() => propertyOwners.id, { onDelete: "set null" }),

    maxGuests: integer(),
    bedrooms: integer(),
    bathrooms: integer(),
    /** Yatak odası / banyo yerleşimi. Biçim API'de Zod ile doğrulanır; DB dizi olduğunu garanti eder. */
    bedroomLayout: jsonb(),
    bathroomLayout: jsonb(),

    // Fiyatlandırma yapılandırması (fiyatlar `villa_prices` tablosunda)
    /** Admin yeni fiyat girerken varsayılan para birimi. */
    pricingCurrency: currency().notNull().default("TRY"),
    cleaningFeeMinor: minor(),
    cleaningCurrency: currency().notNull().default("TRY"),
    /** Bu gece sayısına ulaşan konaklamada temizlik alınmaz; NULL = her zaman alınır. */
    cleaningWaivedFromNights: integer(),
    depositMinor: minor(),
    depositCurrency: currency().notNull().default("TRY"),
    poolHeatingFeeMinor: minor(),
    poolHeatingCurrency: currency().notNull().default("TRY"),
    /** Isıtmanın sunulduğu aylar (1–12). NULL = 12 ay. */
    poolHeatingMonths: smallint().array(),
    minimumStayNights: integer(),
    /** Villaya özel ön ödeme oranı (baz puan); NULL = site ayarı. */
    prepaymentRateBp: integer(),
    /** Komisyon oranı (baz puan). Rezervasyon anında snapshot'a kopyalanır. */
    commissionRateBp: integer().notNull().default(2000),

    // Konum
    latitude: numeric({ precision: 9, scale: 6 }),
    longitude: numeric({ precision: 9, scale: 6 }),
    mapEmbed: text(),
    mapType: text(),

    tourismDocumentNumber: text(),

    /**
     * Gizli villa sayfası bağlantısı: token yalnız SHA-256 hash olarak saklanır (KRR-01).
     * Bağlantı oluşturulduğunda bir kez gösterilir; kaybolursa yenisi üretilir, eskisi geçersiz olur.
     */
    privateAccessTokenHash: text(),

    isActive: boolean().notNull().default(true),
    noindex: boolean().notNull().default(false),
    sortOrder: integer().notNull().default(0),
    deletedAt: timestamp({ withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    index("villas_visible_idx")
      .on(t.isActive, t.sortOrder)
      .where(sql`${t.deletedAt} IS NULL`),
    index("villas_region_idx").on(t.regionId),
    index("villas_owner_idx").on(t.ownerId),
    uniqueIndex("villas_private_access_token_hash_key")
      .on(t.privateAccessTokenHash)
      .where(sql`${t.privateAccessTokenHash} IS NOT NULL`),
    index("villas_real_title_search_trgm").using("gin", sql`${t.realTitleSearch} gin_trgm_ops`),
    check(
      "villas_counts_nonneg",
      sql`coalesce(${t.maxGuests}, 1) > 0 AND coalesce(${t.bedrooms}, 0) >= 0 AND coalesce(${t.bathrooms}, 0) >= 0`,
    ),
    check(
      "villas_fees_nonneg",
      sql`coalesce(${t.cleaningFeeMinor}, 0) >= 0 AND coalesce(${t.depositMinor}, 0) >= 0 AND coalesce(${t.poolHeatingFeeMinor}, 0) >= 0`,
    ),
    check(
      "villas_cleaning_waiver",
      sql`${t.cleaningWaivedFromNights} IS NULL OR ${t.cleaningWaivedFromNights} > 0`,
    ),
    check(
      "villas_pool_heating_months",
      sql`${t.poolHeatingMonths} IS NULL OR ${t.poolHeatingMonths} <@ ARRAY[1,2,3,4,5,6,7,8,9,10,11,12]::smallint[]`,
    ),
    check(
      "villas_minimum_stay",
      sql`${t.minimumStayNights} IS NULL OR ${t.minimumStayNights} >= 1`,
    ),
    check(
      "villas_prepayment_rate",
      sql`${t.prepaymentRateBp} IS NULL OR ${t.prepaymentRateBp} BETWEEN 1 AND 10000`,
    ),
    check("villas_commission_rate", sql`${t.commissionRateBp} BETWEEN 0 AND 10000`),
    check(
      "villas_coordinates",
      sql`(${t.latitude} IS NULL OR ${t.latitude} BETWEEN -90 AND 90) AND (${t.longitude} IS NULL OR ${t.longitude} BETWEEN -180 AND 180)`,
    ),
    check(
      "villas_layouts_are_arrays",
      sql`(${t.bedroomLayout} IS NULL OR jsonb_typeof(${t.bedroomLayout}) = 'array') AND (${t.bathroomLayout} IS NULL OR jsonb_typeof(${t.bathroomLayout}) = 'array')`,
    ),
  ],
);

export const villaTranslations = pgTable(
  "villa_translations",
  {
    villaId: uuid()
      .notNull()
      .references(() => villas.id, { onDelete: "cascade" }),
    locale: text()
      .notNull()
      .references(() => locales.code),
    title: text().notNull(),
    titleSearch: text().generatedAlwaysAs(searchable("title")),
    slug: text().notNull(),
    description: text(),
    badge: text(),
    seoTitle: text(),
    seoDescription: text(),
    ...timestamps(),
  },
  (t) => [
    primaryKey({ columns: [t.villaId, t.locale] }),
    uniqueIndex("villa_translations_locale_slug_key").on(t.locale, t.slug),
    check(
      "villa_translations_slug_format",
      sql`${t.slug} IS NULL OR (char_length(${t.slug}) BETWEEN 1 AND 160 AND ${t.slug} ~ ${sql.raw(`'${SLUG_CHECK}'`)})`,
    ),
    index("villa_translations_title_search_trgm").using("gin", sql`${t.titleSearch} gin_trgm_ops`),
  ],
);

export const poolKind = pgEnum("pool_kind", ["main", "indoor", "child"]);

/**
 * Havuzlar: ana, kapalı ve çocuk havuzu ayrı satırlar. Ölçüler metre cinsinden sayı
 * (eski sistemde serbest metindi; filtrelenemez ve doğrulanamazdı).
 */
export const villaPools = pgTable(
  "villa_pools",
  {
    villaId: uuid()
      .notNull()
      .references(() => villas.id, { onDelete: "cascade" }),
    kind: poolKind().notNull(),
    poolType: text(),
    widthM: numeric({ precision: 5, scale: 2 }),
    lengthM: numeric({ precision: 5, scale: 2 }),
    depthM: numeric({ precision: 4, scale: 2 }),
    sheltered: boolean().notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    primaryKey({ columns: [t.villaId, t.kind] }),
    check(
      "villa_pools_dimensions_positive",
      sql`coalesce(${t.widthM}, 1) > 0 AND coalesce(${t.lengthM}, 1) > 0 AND coalesce(${t.depthM}, 1) > 0`,
    ),
  ],
);

/** Görseller. Dosya R2'de; burada yalnız nesne anahtarı. Villa başına en fazla bir kapak. */
export const villaImages = pgTable(
  "villa_images",
  {
    id: id(),
    villaId: uuid()
      .notNull()
      .references(() => villas.id, { onDelete: "cascade" }),
    storageKey: text().notNull(),
    isCover: boolean().notNull().default(false),
    sortOrder: integer().notNull().default(0),
    width: integer(),
    height: integer(),
    createdAt: createdAt(),
  },
  (t) => [
    index("villa_images_villa_sort_idx").on(t.villaId, t.sortOrder),
    uniqueIndex("villa_images_one_cover_per_villa")
      .on(t.villaId)
      .where(sql`${t.isCover}`),
  ],
);

/** YouTube videoları. Yalnız doğrulanmış video kimliği saklanır (domain `parseYoutubeVideoId`). */
export const villaVideos = pgTable(
  "villa_videos",
  {
    id: id(),
    villaId: uuid()
      .notNull()
      .references(() => villas.id, { onDelete: "cascade" }),
    youtubeId: text().notNull(),
    sortOrder: integer().notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    check("villa_videos_youtube_id", sql`${t.youtubeId} ~ '^[A-Za-z0-9_-]{11}$'`),
    uniqueIndex("villa_videos_villa_video_key").on(t.villaId, t.youtubeId),
  ],
);

/** Önemli yerlere mesafeler (plaj, market, havalimanı…). */
export const villaDistances = pgTable(
  "villa_distances",
  {
    id: id(),
    villaId: uuid()
      .notNull()
      .references(() => villas.id, { onDelete: "cascade" }),
    title: text().notNull(),
    distance: text().notNull(),
    sortOrder: integer().notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("villa_distances_villa_idx").on(t.villaId, t.sortOrder)],
);

/* ───────────── Villa ↔ sınıflandırma bağlantıları ───────────── */

const villaRef = () =>
  uuid()
    .notNull()
    .references(() => villas.id, { onDelete: "cascade" });

export const villaTypeLinks = pgTable(
  "villa_type_links",
  {
    villaId: villaRef(),
    typeId: uuid()
      .notNull()
      .references(() => villaTypes.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.villaId, t.typeId] }),
    index("villa_type_links_type_idx").on(t.typeId),
  ],
);

export const villaFeatureLinks = pgTable(
  "villa_feature_links",
  {
    villaId: villaRef(),
    featureId: uuid()
      .notNull()
      .references(() => features.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.villaId, t.featureId] }),
    index("villa_feature_links_feature_idx").on(t.featureId),
  ],
);

export const villaRuleLinks = pgTable(
  "villa_rule_links",
  {
    villaId: villaRef(),
    ruleId: uuid()
      .notNull()
      .references(() => houseRules.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.villaId, t.ruleId] })],
);

export const villaInclusionLinks = pgTable(
  "villa_inclusion_links",
  {
    villaId: villaRef(),
    inclusionId: uuid()
      .notNull()
      .references(() => priceInclusions.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.villaId, t.inclusionId] })],
);
