import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  integer,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
} from "drizzle-orm/pg-core";
import { timestamps } from "./_shared.ts";
import { assetRef } from "./media.ts";
import { locales } from "./system.ts";

export const watermarkPosition = pgEnum("watermark_position", [
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
  "center",
]);

/**
 * Site ayarları — TEK satır (id = 1).
 *
 * - SIR YOK: mail API anahtarı gibi sırlar yalnız ortam değişkenindedir (GVN-04).
 * - Sistem parametreleri tipli ve sınırlı: ön ödeme oranı baz puan, azami gece 1–365.
 * - Çevrilebilir metinler (hero başlığı, footer, meta) `site_settings_translations`'ta.
 */
export const siteSettings = pgTable(
  "site_settings",
  {
    id: smallint().primaryKey().default(1),

    siteName: text(),
    /** Görseller medya varlıklarıdır (ADR 0016). */
    siteLogoAssetId: assetRef(),
    footerLogoAssetId: assetRef(),
    /** Paylaşımlarda (Open Graph) varsayılan görsel. */
    defaultOgImageAssetId: assetRef(),
    contactEmail: text(),
    contactPhone: text(),
    contactAddress: text(),
    mailFromAddress: text(),
    mailFromName: text(),

    // İş kuralı parametreleri
    defaultLocale: text()
      .notNull()
      .default("tr")
      .references(() => locales.code),
    multilingualEnabled: boolean().notNull().default(false),
    /** Ön ödeme oranı (baz puan, %20 = 2000). Villa bazında geçersiz kılınabilir. */
    prepaymentRateBp: integer().notNull().default(2000),
    /** Tek rezervasyonda azami gece (RZV-05). */
    maxStayNights: integer().notNull().default(90),
    orphanGapRuleEnabled: boolean().notNull().default(true),

    // Anasayfa hero (dil bağımsız kısım)
    heroEnabled: boolean().notNull().default(true),
    heroBackgroundAssetId: assetRef(),
    pageHeroBackgroundAssetId: assetRef(),
    heroOverlayOpacity: numeric({ precision: 3, scale: 2 }),
    heroPrimaryCtaHref: text(),
    heroSecondaryCtaHref: text(),

    // Görsel filigran
    watermarkEnabled: boolean().notNull().default(false),
    watermarkLogoAssetId: assetRef(),
    watermarkOpacity: numeric({ precision: 3, scale: 2 }),
    watermarkPosition: watermarkPosition(),
    watermarkSizePercent: integer(),

    ...timestamps(),
  },
  (t) => [
    check("site_settings_singleton", sql`${t.id} = 1`),
    check("site_settings_prepayment_rate", sql`${t.prepaymentRateBp} BETWEEN 1 AND 10000`),
    check("site_settings_max_stay_nights", sql`${t.maxStayNights} BETWEEN 1 AND 365`),
    check(
      "site_settings_hero_opacity",
      sql`${t.heroOverlayOpacity} IS NULL OR ${t.heroOverlayOpacity} BETWEEN 0 AND 1`,
    ),
    check(
      "site_settings_watermark_opacity",
      sql`${t.watermarkOpacity} IS NULL OR ${t.watermarkOpacity} BETWEEN 0 AND 1`,
    ),
    check(
      "site_settings_watermark_size",
      sql`${t.watermarkSizePercent} IS NULL OR ${t.watermarkSizePercent} BETWEEN 1 AND 100`,
    ),
  ],
);

export const siteSettingsTranslations = pgTable(
  "site_settings_translations",
  {
    settingsId: smallint()
      .notNull()
      .references(() => siteSettings.id, { onDelete: "cascade" }),
    locale: text()
      .notNull()
      .references(() => locales.code),
    heroTitle: text(),
    heroSubtitle: text(),
    heroBadgeText: text(),
    heroPrimaryCtaText: text(),
    heroSecondaryCtaText: text(),
    footerCopyright: text(),
    businessHours: text(),
    defaultMetaTitle: text(),
    defaultMetaDescription: text(),
    ...timestamps(),
  },
  (t) => [primaryKey({ columns: [t.settingsId, t.locale] })],
);
