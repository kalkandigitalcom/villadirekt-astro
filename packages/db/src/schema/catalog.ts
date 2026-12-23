import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgTable,
  smallint,
  type AnyPgColumn,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { encrypted, id, timestamps } from "./_shared.ts";
import { assetRef } from "./media.ts";
import { locales } from "./system.ts";

/** URL parçası biçimi: küçük harf, rakam, tek tire; 1–160 karakter. */
export const SLUG_CHECK = "^[a-z0-9]+(-[a-z0-9]+)*$";
const slugCheck = (column: unknown) =>
  sql`${column} IS NULL OR (char_length(${column}) BETWEEN 1 AND 160 AND ${column} ~ ${sql.raw(`'${SLUG_CHECK}'`)})`;

const localeRef = () =>
  text()
    .notNull()
    .references(() => locales.code);

/* ───────────── Bölgeler (hiyerarşik) — ADR 0009 ───────────── */

/**
 * Bölge ağacı. Gerçek ilişki `parent_id`; `path` (kökten kendisine kadar kimlikler) ve
 * `depth` veritabanı trigger'ı tarafından YÖNETİLİR — uygulama bunlara yazamaz.
 *
 * Veritabanı garantileri (migration 0001, bölüm 10):
 *   - döngü oluşturan taşıma reddedilir (eşzamanlı taşımalar dahil; ağaç kilidi)
 *   - derinlik en fazla 5 (6 seviye); taşımada alt ağacın en derin noktası kontrol edilir
 *   - taşıma sonrası tüm alt bölgelerin yolu aynı transaction'da güncellenir
 *   - alt bölgesi veya villası olan bölge silinemez (önce taşınmalı)
 *
 * "Kaş seçilince Kalkan villaları da gelsin": `path @> ARRAY[<kaş>]` (GIN indeksli).
 */
export const regions = pgTable(
  "regions",
  {
    id: id(),
    parentId: uuid().references((): AnyPgColumn => regions.id, { onDelete: "restrict" }),
    /** Kökten bu bölgeye kadar kimlikler (bu bölge dahil). Trigger yönetir. */
    path: uuid()
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    /** 0 = kök. Trigger yönetir. */
    depth: smallint().notNull().default(0),
    sortOrder: integer().notNull().default(0),
    isActive: boolean().notNull().default(true),
    /** Arama filtresinde seçenek olarak gösterilsin mi. */
    showInFilter: boolean().notNull().default(true),
    latitude: numeric({ precision: 9, scale: 6 }),
    longitude: numeric({ precision: 9, scale: 6 }),
    coverAssetId: assetRef(),
    ...timestamps(),
  },
  (t) => [
    index("regions_parent_sort_idx").on(t.parentId, t.sortOrder),
    index("regions_path_gin").using("gin", t.path),
    check("regions_not_own_parent", sql`${t.parentId} IS NULL OR ${t.parentId} <> ${t.id}`),
    check("regions_depth_range", sql`${t.depth} BETWEEN 0 AND 5`),
    check(
      "regions_path_shape",
      sql`cardinality(${t.path}) = ${t.depth} + 1 AND ${t.path}[${t.depth} + 1] = ${t.id}`,
    ),
    check("regions_root_shape", sql`(${t.parentId} IS NULL) = (${t.depth} = 0)`),
    check(
      "regions_coordinates",
      sql`(${t.latitude} IS NULL OR ${t.latitude} BETWEEN -90 AND 90) AND (${t.longitude} IS NULL OR ${t.longitude} BETWEEN -180 AND 180)`,
    ),
  ],
);

/** Bölge adı ve SEO slug'ı her dil için. Slug dil içinde benzersizdir (düz URL; taşımada URL değişmez). */
export const regionTranslations = pgTable(
  "region_translations",
  {
    regionId: uuid()
      .notNull()
      .references(() => regions.id, { onDelete: "cascade" }),
    locale: localeRef(),
    name: text().notNull(),
    slug: text().notNull(),
    description: text(),
    seoTitle: text(),
    seoDescription: text(),
    ...timestamps(),
  },
  (t) => [
    primaryKey({ columns: [t.regionId, t.locale] }),
    uniqueIndex("region_translations_locale_slug_key").on(t.locale, t.slug),
    check("region_translations_slug_format", slugCheck(t.slug)),
    check("region_translations_name", sql`char_length(btrim(${t.name})) BETWEEN 1 AND 120`),
  ],
);

/* ───────────── Villa tipleri (kategoriler) ───────────── */

export const villaTypes = pgTable("villa_types", {
  id: id(),
  showOnHomepage: boolean().notNull().default(true),
  sortOrder: integer().notNull().default(0),
  coverAssetId: assetRef(),
  ...timestamps(),
});

/** Tip adı ve dil bazlı slug. Aynı dilde iki tip aynı slug'ı alamaz. */
export const villaTypeTranslations = pgTable(
  "villa_type_translations",
  {
    typeId: uuid()
      .notNull()
      .references(() => villaTypes.id, { onDelete: "cascade" }),
    locale: localeRef(),
    name: text().notNull(),
    slug: text().notNull(),
    ...timestamps(),
  },
  (t) => [
    primaryKey({ columns: [t.typeId, t.locale] }),
    uniqueIndex("villa_type_translations_locale_slug_key").on(t.locale, t.slug),
    check("villa_type_translations_slug_format", slugCheck(t.slug)),
  ],
);

/* ───────────── Özellikler, kurallar, fiyata dahiller ───────────── */

export const features = pgTable(
  "features",
  {
    id: id(),
    sortOrder: integer().notNull().default(0),
    /**
     * İkon anahtarı (@villa/contracts FEATURE_ICONS, Lucide seçkisi). Boşsa sitede addan önerilen ikon gösterilir.
     * Geçerlilik uygulamada denetlenir (seçki kodda; veritabanı yalnız biçimi sınırlar).
     */
    icon: text(),
    ...timestamps(),
  },
  (t) => [check("features_icon", sql`${t.icon} IS NULL OR ${t.icon} ~ '^[a-z0-9-]{1,64}$'`)],
);

export const featureTranslations = pgTable(
  "feature_translations",
  {
    featureId: uuid()
      .notNull()
      .references(() => features.id, { onDelete: "cascade" }),
    locale: localeRef(),
    name: text().notNull(),
    ...timestamps(),
  },
  (t) => [primaryKey({ columns: [t.featureId, t.locale] })],
);

/** Ev kuralları. */
export const houseRules = pgTable(
  "house_rules",
  {
    id: id(),
    sortOrder: integer().notNull().default(0),
    /** İkon anahtarı (@villa/contracts FEATURE_ICONS); boşsa sitede addan önerilir. */
    icon: text(),
    ...timestamps(),
  },
  (t) => [check("house_rules_icon", sql`${t.icon} IS NULL OR ${t.icon} ~ '^[a-z0-9-]{1,64}$'`)],
);

export const houseRuleTranslations = pgTable(
  "house_rule_translations",
  {
    ruleId: uuid()
      .notNull()
      .references(() => houseRules.id, { onDelete: "cascade" }),
    locale: localeRef(),
    title: text().notNull(),
    ...timestamps(),
  },
  (t) => [primaryKey({ columns: [t.ruleId, t.locale] })],
);

/** Fiyata dahil olanlar. */
export const priceInclusions = pgTable(
  "price_inclusions",
  {
    id: id(),
    sortOrder: integer().notNull().default(0),
    /** İkon anahtarı (@villa/contracts FEATURE_ICONS); boşsa sitede addan önerilir. */
    icon: text(),
    ...timestamps(),
  },
  (t) => [
    check("price_inclusions_icon", sql`${t.icon} IS NULL OR ${t.icon} ~ '^[a-z0-9-]{1,64}$'`),
  ],
);

export const priceInclusionTranslations = pgTable(
  "price_inclusion_translations",
  {
    inclusionId: uuid()
      .notNull()
      .references(() => priceInclusions.id, { onDelete: "cascade" }),
    locale: localeRef(),
    title: text().notNull(),
    ...timestamps(),
  },
  (t) => [primaryKey({ columns: [t.inclusionId, t.locale] })],
);

/** Mesafe yerleri (plaj, market, havalimanı…): villalarda bu listeden seçilip mesafesi girilir. */
export const distancePlaces = pgTable(
  "distance_places",
  {
    id: id(),
    sortOrder: integer().notNull().default(0),
    /** İkon anahtarı (@villa/contracts FEATURE_ICONS); boşsa sitede addan önerilir. */
    icon: text(),
    ...timestamps(),
  },
  (t) => [check("distance_places_icon", sql`${t.icon} IS NULL OR ${t.icon} ~ '^[a-z0-9-]{1,64}$'`)],
);

export const distancePlaceTranslations = pgTable(
  "distance_place_translations",
  {
    placeId: uuid()
      .notNull()
      .references(() => distancePlaces.id, { onDelete: "cascade" }),
    locale: localeRef(),
    title: text().notNull(),
    ...timestamps(),
  },
  (t) => [primaryKey({ columns: [t.placeId, t.locale] })],
);

/* ───────────── Mülk sahipleri ───────────── */

/** IBAN finansal hesap bilgisidir: uygulama seviyesinde şifreli saklanır. Görme/yönetme ayrı izinlere bağlıdır. */
export const propertyOwners = pgTable("property_owners", {
  id: id(),
  firstName: text(),
  lastName: text(),
  phone: text(),
  email: text(),
  ibanEncrypted: encrypted(),
  ...timestamps(),
});
