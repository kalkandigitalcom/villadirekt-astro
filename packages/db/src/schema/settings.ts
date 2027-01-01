import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  uuid,
} from "drizzle-orm/pg-core";
import { currency, timestamps } from "./_shared.ts";
import { pages } from "./content.ts";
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
    /** Sitenin sekme simgesi (favicon); boşsa varsayılan simge. */
    faviconAssetId: assetRef(),
    /**
     * Yönetim paneli logosu (menü ve giriş ekranı) ve sekme simgesi; boşsa panelin varsayılan yazısı/simgesi.
     * `adminLogo` koyu temada (beyaz logo), `adminLogoLight` açık temada (siyah logo) gösterilir.
     */
    adminLogoAssetId: assetRef(),
    adminLogoLightAssetId: assetRef(),
    adminIconAssetId: assetRef(),
    /** Paylaşımlarda (Open Graph) varsayılan görsel. */
    defaultOgImageAssetId: assetRef(),
    /**
     * Ücretli özellik: mesajdan / fotoğraftan fiyat girişi. Yalnız Super Admin açar; kapalıyken diğer
     * kullanıcılara kilitlidir ve panel bu WhatsApp numarasını (yalnız rakam, ülke koduyla) gösterir.
     */
    priceImportEnabled: boolean().notNull().default(false),
    /** Ücretli özellik: Google Drive linkinden fotoğraf aktarma. */
    driveImportEnabled: boolean().notNull().default(false),
    /** WhatsApp villa gruplarından takvim kapatma (ücretli). */
    whatsappCalendarEnabled: boolean().notNull().default(false),
    /** Anasayfadaki "Villalar": true = yalnız elle seçilenler (`homepage_collections`), false = sıra numarasıyla. */
    homepageVillasManual: boolean().notNull().default(false),
    /** Anasayfadaki "İndirimli villalar": true = yalnız elle seçilenler (`discount_collections`), false = tarihi en yakınlar. */
    homepageDealsManual: boolean().notNull().default(false),
    /** Bütün ücretli özelliklerin kilit ekranında görünen numara. */
    priceImportWhatsapp: text(),
    contactEmail: text(),
    contactPhone: text(),
    contactAddress: text(),
    /** Instagram kullanıcı adı (@ olmadan); boşsa anasayfada kutu yok. */
    instagramUsername: text(),
    /** Diğer sosyal medya profilleri: { facebook, tiktok, youtube, x, pinterest, linkedin } → https adresi ya da null. */
    socialLinks: jsonb().$type<Partial<Record<string, string | null>>>().notNull().default({}),
    mailFromAddress: text(),
    mailFromName: text(),

    // İş kuralı parametreleri
    defaultLocale: text()
      .notNull()
      .default("tr")
      .references(() => locales.code),
    multilingualEnabled: boolean().notNull().default(false),
    /**
     * Public sitenin ana (varsayılan) görüntüleme para birimi: sayfalar bu para biriminde açılır, ziyaretçi
     * başka birini seçebilir. Fiyat, teklif ve ödeme kayıtları TL'dir; bu yalnız gösterimdir (kur tablosuyla).
     */
    defaultCurrency: currency().notNull().default("TRY"),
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
    // Villa sayfasındaki özellik ikonlarının görünümü (boşsa varsayılan: #5f5a54, 24 px).
    featureIconColor: text(),
    featureIconSize: integer(),

    // Yasal metinler (Faz 8.4): public rezervasyon talebinde bağlantı verilen CMS sayfaları. İçerik yöneticinindir;
    // ikisi seçili ve yayında değilse public talep alınmaz.
    privacyPageId: uuid().references(() => pages.id, { onDelete: "set null" }),
    termsPageId: uuid().references(() => pages.id, { onDelete: "set null" }),
    // Çerez politikası sayfası (çerez bandındaki bağlantı); boşsa KVKK sayfası kullanılır.
    cookiePageId: uuid().references(() => pages.id, { onDelete: "set null" }),
    // Google Tag Manager kapsayıcı kimliği (GTM-XXXXXXX). Boşsa izleme ve çerez bandı yok; doluysa GTM yalnız
    // ziyaretçi analiz veya pazarlama çerezine izin verince yüklenir (Consent Mode v2).
    gtmContainerId: text(),
    /** Analiz, reklam ve site doğrulama kodları (contracts: TRACKING_FIELDS); boş alan = araç kapalı. */
    tracking: jsonb().$type<Partial<Record<string, string | null>>>().notNull().default({}),

    ...timestamps(),
  },
  (t) => [
    check("site_settings_singleton", sql`${t.id} = 1`),
    check(
      "site_settings_gtm_container_id",
      sql`${t.gtmContainerId} IS NULL OR ${t.gtmContainerId} ~ '^GTM-[A-Z0-9]{4,15}$'`,
    ),
    check(
      "site_settings_instagram_username",
      sql`${t.instagramUsername} IS NULL OR ${t.instagramUsername} ~ '^[a-z0-9._]{1,30}$'`,
    ),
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
    check(
      "site_settings_feature_icon_color",
      sql`${t.featureIconColor} IS NULL OR ${t.featureIconColor} ~ '^#[0-9a-fA-F]{6}$'`,
    ),
    check(
      "site_settings_feature_icon_size",
      sql`${t.featureIconSize} IS NULL OR ${t.featureIconSize} BETWEEN 16 AND 48`,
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
    /** "Kiralık villalar" (tüm villalar) sayfası: başlık, giriş metni ve SEO; boşsa sitenin varsayılanı. */
    allVillasTitle: text(),
    allVillasIntro: text(),
    allVillasMetaTitle: text(),
    allVillasMetaDescription: text(),
    ...timestamps(),
  },
  (t) => [primaryKey({ columns: [t.settingsId, t.locale] })],
);
