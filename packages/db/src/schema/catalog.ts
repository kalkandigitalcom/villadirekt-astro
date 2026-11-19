import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  integer,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { encrypted, id, timestamps } from "./_shared.ts";
import { locales } from "./system.ts";

/** URL parçası biçimi: küçük harf, rakam, tek tire; 1–160 karakter. */
export const SLUG_CHECK = "^[a-z0-9]+(-[a-z0-9]+)*$";
const slugCheck = (column: unknown) =>
  sql`${column} IS NULL OR (char_length(${column}) BETWEEN 1 AND 160 AND ${column} ~ ${sql.raw(`'${SLUG_CHECK}'`)})`;

const localeRef = () =>
  text()
    .notNull()
    .references(() => locales.code);

/* ───────────── Bölgeler (eski: villa_locations) ───────────── */

/** Bölge adları özel isimdir; slug dile göre değişmez (eski karar korunur). */
export const locations = pgTable(
  "locations",
  {
    id: id(),
    slug: text(),
    coverImageKey: text(),
    showInFilter: boolean().notNull().default(false),
    filterGroupName: text(),
    sortOrder: integer().notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("locations_slug_key")
      .on(t.slug)
      .where(sql`${t.slug} IS NOT NULL`),
    check("locations_slug_format", slugCheck(t.slug)),
  ],
);

export const locationTranslations = pgTable(
  "location_translations",
  {
    locationId: uuid()
      .notNull()
      .references(() => locations.id, { onDelete: "cascade" }),
    locale: localeRef(),
    name: text().notNull(),
    ...timestamps(),
  },
  (t) => [primaryKey({ columns: [t.locationId, t.locale] })],
);

/* ───────────── Villa tipleri (kategoriler) ───────────── */

export const villaTypes = pgTable("villa_types", {
  id: id(),
  coverImageKey: text(),
  showOnHomepage: boolean().notNull().default(true),
  sortOrder: integer().notNull().default(0),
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
    slug: text(),
    ...timestamps(),
  },
  (t) => [
    primaryKey({ columns: [t.typeId, t.locale] }),
    uniqueIndex("villa_type_translations_locale_slug_key")
      .on(t.locale, t.slug)
      .where(sql`${t.slug} IS NOT NULL`),
    check("villa_type_translations_slug_format", slugCheck(t.slug)),
  ],
);

/* ───────────── Özellikler, kurallar, fiyata dahiller ───────────── */

export const features = pgTable("features", {
  id: id(),
  sortOrder: integer().notNull().default(0),
  ...timestamps(),
});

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

/** Ev kuralları (eski: rule_items / villa_rules). */
export const houseRules = pgTable("house_rules", {
  id: id(),
  sortOrder: integer().notNull().default(0),
  ...timestamps(),
});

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

/** Fiyata dahil olanlar (eski: price_include_items). */
export const priceInclusions = pgTable("price_inclusions", {
  id: id(),
  sortOrder: integer().notNull().default(0),
  ...timestamps(),
});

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

/* ───────────── Mülk sahipleri ───────────── */

/** IBAN finansal hesap bilgisidir: uygulama seviyesinde şifreli saklanır (eskisi düz metin). */
export const propertyOwners = pgTable("property_owners", {
  id: id(),
  firstName: text(),
  lastName: text(),
  phone: text(),
  email: text(),
  ibanEncrypted: encrypted(),
  ...timestamps(),
});
