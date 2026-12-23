import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, currency, id, timestamps } from "./_shared.ts";
import { SLUG_CHECK } from "./catalog.ts";
import { users } from "./identity.ts";
import { assetRef } from "./media.ts";
import { locales } from "./system.ts";
import { villas } from "./villas.ts";

const localeRef = () =>
  text()
    .notNull()
    .references(() => locales.code);
const slugFormat = (name: string, column: unknown) =>
  check(
    name,
    sql`${column} IS NULL OR (char_length(${column}) BETWEEN 1 AND 160 AND ${column} ~ ${sql.raw(`'${SLUG_CHECK}'`)})`,
  );

/* ───────────── CMS sayfaları ───────────── */

export const pages = pgTable("pages", {
  id: id(),
  coverAssetId: assetRef(),
  isActive: boolean().notNull().default(false),
  noindex: boolean().notNull().default(false),
  showInMenu: boolean().notNull().default(false),
  menuParentId: uuid(),
  menuOrder: integer().notNull().default(0),
  ...timestamps(),
});

export const pageTranslations = pgTable(
  "page_translations",
  {
    pageId: uuid()
      .notNull()
      .references(() => pages.id, { onDelete: "cascade" }),
    locale: localeRef(),
    title: text().notNull(),
    slug: text().notNull(),
    excerpt: text(),
    /** Zengin metin KAYDEDİLİRKEN sanitize edilir. */
    body: text(),
    sections: jsonb()
      .notNull()
      .default(sql`'[]'::jsonb`),
    seoTitle: text(),
    seoDescription: text(),
    ...timestamps(),
  },
  (t) => [
    primaryKey({ columns: [t.pageId, t.locale] }),
    uniqueIndex("page_translations_locale_slug_key").on(t.locale, t.slug),
    slugFormat("page_translations_slug_format", t.slug),
    check("page_translations_sections_array", sql`jsonb_typeof(${t.sections}) = 'array'`),
  ],
);

/* ───────────── Menü ───────────── */

export const menuSourceType = pgEnum("menu_source_type", [
  "custom",
  "page",
  "villa_type",
  "region",
  "blog",
  "blog_category",
]);

export const menuItems = pgTable(
  "menu_items",
  {
    id: id(),
    parentId: uuid(),
    sourceType: menuSourceType().notNull().default("custom"),
    /** Kaynak kayıt (sayfa, tip, bölge). Kayıt silinirse menü öğesi uygulama tarafından kaldırılır. */
    sourceId: uuid(),
    href: text(),
    isActive: boolean().notNull().default(true),
    sortOrder: integer().notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    index("menu_items_parent_idx").on(t.parentId, t.sortOrder),
    check("menu_items_not_own_parent", sql`${t.parentId} IS NULL OR ${t.parentId} <> ${t.id}`),
    check(
      "menu_items_source",
      sql`(${t.sourceType} = 'custom' AND ${t.href} IS NOT NULL) OR (${t.sourceType} = 'blog' AND ${t.sourceId} IS NULL) OR (${t.sourceType} NOT IN ('custom', 'blog') AND ${t.sourceId} IS NOT NULL)`,
    ),
  ],
);

export const menuItemTranslations = pgTable(
  "menu_item_translations",
  {
    menuItemId: uuid()
      .notNull()
      .references(() => menuItems.id, { onDelete: "cascade" }),
    locale: localeRef(),
    name: text().notNull(),
    ...timestamps(),
  },
  (t) => [primaryKey({ columns: [t.menuItemId, t.locale] })],
);

/* ───────────── Blog ───────────── */

/** Blog kategorileri (dil bazlı ad ve slug; ADR 0016). Kategori silinirse yazılar kategorisiz kalır. */
export const blogCategories = pgTable("blog_categories", {
  id: id(),
  isActive: boolean().notNull().default(true),
  sortOrder: integer().notNull().default(0),
  ...timestamps(),
});

export const blogCategoryTranslations = pgTable(
  "blog_category_translations",
  {
    categoryId: uuid()
      .notNull()
      .references(() => blogCategories.id, { onDelete: "cascade" }),
    locale: localeRef(),
    name: text().notNull(),
    slug: text().notNull(),
    description: text(),
    seoTitle: text(),
    seoDescription: text(),
    ...timestamps(),
  },
  (t) => [
    primaryKey({ columns: [t.categoryId, t.locale] }),
    uniqueIndex("blog_category_translations_locale_slug_key").on(t.locale, t.slug),
    slugFormat("blog_category_translations_slug_format", t.slug),
  ],
);

export const blogPosts = pgTable(
  "blog_posts",
  {
    id: id(),
    author: text(),
    categoryId: uuid().references(() => blogCategories.id, { onDelete: "set null" }),
    coverAssetId: assetRef(),
    ogImageAssetId: assetRef(),
    isActive: boolean().notNull().default(false),
    noindex: boolean().notNull().default(false),
    publishedAt: timestamp({ withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    index("blog_posts_published_idx").on(t.isActive, t.publishedAt.desc()),
    index("blog_posts_category_idx").on(t.categoryId),
  ],
);

export const blogPostTranslations = pgTable(
  "blog_post_translations",
  {
    postId: uuid()
      .notNull()
      .references(() => blogPosts.id, { onDelete: "cascade" }),
    locale: localeRef(),
    title: text().notNull(),
    slug: text().notNull(),
    excerpt: text(),
    body: text(),
    seoTitle: text(),
    seoDescription: text(),
    ...timestamps(),
  },
  (t) => [
    primaryKey({ columns: [t.postId, t.locale] }),
    uniqueIndex("blog_post_translations_locale_slug_key").on(t.locale, t.slug),
    slugFormat("blog_post_translations_slug_format", t.slug),
  ],
);

/* ───────────── SSS ───────────── */

export const faqs = pgTable("faqs", {
  id: id(),
  isActive: boolean().notNull().default(true),
  sortOrder: integer().notNull().default(0),
  ...timestamps(),
});

export const faqTranslations = pgTable(
  "faq_translations",
  {
    faqId: uuid()
      .notNull()
      .references(() => faqs.id, { onDelete: "cascade" }),
    locale: localeRef(),
    question: text().notNull(),
    answer: text().notNull(),
    ...timestamps(),
  },
  (t) => [primaryKey({ columns: [t.faqId, t.locale] })],
);

/* ───────────── Anasayfa ve indirim koleksiyonları ───────────── */

export const homepageCollections = pgTable(
  "homepage_collections",
  {
    id: id(),
    villaId: uuid()
      .notNull()
      .references(() => villas.id, { onDelete: "cascade" }),
    customCoverImageKey: text(),
    isActive: boolean().notNull().default(true),
    sortOrder: integer().notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("homepage_collections_villa_key").on(t.villaId),
    index("homepage_collections_active_sort_idx").on(t.isActive, t.sortOrder),
  ],
);

export const homepageCollectionTranslations = pgTable(
  "homepage_collection_translations",
  {
    collectionId: uuid()
      .notNull()
      .references(() => homepageCollections.id, { onDelete: "cascade" }),
    locale: localeRef(),
    customTitle: text(),
    ...timestamps(),
  },
  (t) => [primaryKey({ columns: [t.collectionId, t.locale] })],
);

export const discountCollections = pgTable(
  "discount_collections",
  {
    id: id(),
    villaId: uuid()
      .notNull()
      .references(() => villas.id, { onDelete: "cascade" }),
    customCoverImageKey: text(),
    /** Gösterilecek indirim dönemleri (villa_discounts id listesi). Boş = tümü. */
    selectedDiscountIds: uuid().array(),
    isActive: boolean().notNull().default(true),
    sortOrder: integer().notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("discount_collections_villa_key").on(t.villaId),
    index("discount_collections_active_sort_idx").on(t.isActive, t.sortOrder),
  ],
);

export const discountCollectionTranslations = pgTable(
  "discount_collection_translations",
  {
    collectionId: uuid()
      .notNull()
      .references(() => discountCollections.id, { onDelete: "cascade" }),
    locale: localeRef(),
    customTitle: text(),
    ...timestamps(),
  },
  (t) => [primaryKey({ columns: [t.collectionId, t.locale] })],
);

/* ───────────── Site popup'ı ───────────── */

export const popupDisplayScope = pgEnum("popup_display_scope", ["home", "all"]);
export const popupDismissDuration = pgEnum("popup_dismiss_duration", [
  "session",
  "day",
  "week",
  "forever",
]);

export const sitePopup = pgTable(
  "site_popup",
  {
    id: smallint().primaryKey().default(1),
    isEnabled: boolean().notNull().default(false),
    displayScope: popupDisplayScope().notNull().default("home"),
    dismissDuration: popupDismissDuration().notNull().default("session"),
    imageKey: text(),
    showButton: boolean().notNull().default(true),
    buttonUrl: text(),
    startsAt: timestamp({ withTimezone: true }),
    endsAt: timestamp({ withTimezone: true }),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("site_popup_singleton", sql`${t.id} = 1`),
    check(
      "site_popup_window",
      sql`${t.startsAt} IS NULL OR ${t.endsAt} IS NULL OR ${t.endsAt} > ${t.startsAt}`,
    ),
  ],
);

export const sitePopupTranslations = pgTable(
  "site_popup_translations",
  {
    popupId: smallint()
      .notNull()
      .references(() => sitePopup.id, { onDelete: "cascade" }),
    locale: localeRef(),
    title: text(),
    description: text(),
    highlightText: text(),
    buttonText: text(),
    stats: jsonb()
      .notNull()
      .default(sql`'[]'::jsonb`),
    ...timestamps(),
  },
  (t) => [
    primaryKey({ columns: [t.popupId, t.locale] }),
    check("site_popup_translations_stats_array", sql`jsonb_typeof(${t.stats}) = 'array'`),
    check(
      "site_popup_translations_lengths",
      sql`coalesce(char_length(${t.title}), 0) <= 120 AND coalesce(char_length(${t.description}), 0) <= 600`,
    ),
  ],
);

/* ───────────── URL yönlendirmeleri ───────────── */

export const redirectEntityKind = pgEnum("redirect_entity_kind", [
  "villa",
  "villa_type",
  "region",
  "page",
  "blog_post",
  "blog_category",
]);

/** Slug değiştiğinde eski adres kalıcı olarak yeni adrese yönlendirilir (SEO kaybı olmaz). */
export const urlRedirects = pgTable(
  "url_redirects",
  {
    id: id(),
    entityKind: redirectEntityKind().notNull(),
    entityId: uuid().notNull(),
    locale: localeRef(),
    oldSlug: text().notNull(),
    statusCode: smallint().notNull().default(308),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("url_redirects_kind_locale_slug_key").on(t.entityKind, t.locale, t.oldSlug),
    index("url_redirects_entity_idx").on(t.entityKind, t.entityId),
    check("url_redirects_status", sql`${t.statusCode} IN (301, 308)`),
    slugFormat("url_redirects_old_slug_format", t.oldSlug),
  ],
);

/* ───────────── Yorumlar ───────────── */

export const villaReviews = pgTable(
  "villa_reviews",
  {
    id: id(),
    villaId: uuid()
      .notNull()
      .references(() => villas.id, { onDelete: "cascade" }),
    guestName: text().notNull(),
    rating: smallint().notNull(),
    comment: text().notNull(),
    stayDate: date(),
    isApproved: boolean().notNull().default(false),
    isFeatured: boolean().notNull().default(false),
    approvedAt: timestamp({ withTimezone: true }),
    ...timestamps(),
  },
  (t) => [
    index("villa_reviews_villa_idx").on(t.villaId, t.isApproved),
    index("villa_reviews_recent_idx")
      .on(t.createdAt.desc())
      .where(sql`${t.isApproved}`),
    check("villa_reviews_rating", sql`${t.rating} BETWEEN 1 AND 5`),
  ],
);

/* ───────────── Paylaşılan listeler ve bağlantılar ───────────── */

/** Misafirin paylaştığı favori listesi. */
export const sharedFavoriteLists = pgTable(
  "shared_favorite_lists",
  {
    id: id(),
    token: text().notNull(),
    villaIds: uuid().array().notNull(),
    expiresAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("shared_favorite_lists_token_key").on(t.token),
    check("shared_favorite_lists_size", sql`cardinality(${t.villaIds}) BETWEEN 1 AND 100`),
  ],
);

/** Admin'in müşteriye hazırladığı villa listesi. */
export const sharedVillaLists = pgTable(
  "shared_villa_lists",
  {
    id: id(),
    /** Bağlantı token'ının SHA-256 hash'i; token yalnız oluşturulurken bir kez gösterilir. */
    tokenHash: text().notNull(),
    title: text(),
    note: text(),
    villaIds: uuid().array().notNull(),
    searchParams: jsonb(),
    createdByUserId: uuid().references(() => users.id, { onDelete: "set null" }),
    expiresAt: timestamp({ withTimezone: true }),
    revokedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("shared_villa_lists_token_hash_key").on(t.tokenHash),
    check("shared_villa_lists_size", sql`cardinality(${t.villaIds}) BETWEEN 1 AND 200`),
  ],
);

/** Villa görsellerinin ZIP indirme bağlantıları (süreli). */
export const villaZipLinks = pgTable(
  "villa_zip_links",
  {
    id: id(),
    villaId: uuid()
      .notNull()
      .references(() => villas.id, { onDelete: "cascade" }),
    token: text().notNull(),
    createdByUserId: uuid().references(() => users.id, { onDelete: "set null" }),
    downloadCount: integer().notNull().default(0),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    revokedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("villa_zip_links_token_key").on(t.token),
    index("villa_zip_links_expires_idx").on(t.expiresAt),
    check("villa_zip_links_downloads_nonneg", sql`${t.downloadCount} >= 0`),
  ],
);

/* ───────────── Talepler ve mesajlar ───────────── */

export const offerRequestStatus = pgEnum("offer_request_status", [
  "pending",
  "contacted",
  "closed",
]);

export const offerRequests = pgTable(
  "offer_requests",
  {
    id: id(),
    fullName: text().notNull(),
    phone: text().notNull(),
    email: text(),
    startDate: date(),
    endDate: date(),
    adults: smallint().notNull().default(1),
    children: smallint().notNull().default(0),
    travelGroup: text(),
    budgetMin: integer(),
    budgetMax: integer(),
    budgetCurrency: currency().notNull().default("TRY"),
    regionTokens: text()
      .array()
      .notNull()
      .default(sql`'{}'`),
    villaTypeTokens: text()
      .array()
      .notNull()
      .default(sql`'{}'`),
    featureTokens: text()
      .array()
      .notNull()
      .default(sql`'{}'`),
    note: text(),
    /** Formun gönderildiği site dili (misafire giden mail bu dilde). Faz 8.5 öncesi kayıtlarda boş. */
    locale: text().references(() => locales.code),
    /** KVKK aydınlatma metninin okunduğu an (sunucu saati). Faz 8.5 öncesi kayıtlarda boş. */
    privacyAcknowledgedAt: timestamp({ withTimezone: true }),
    status: offerRequestStatus().notNull().default("pending"),
    ...timestamps(),
  },
  (t) => [
    index("offer_requests_status_idx").on(t.status, t.createdAt.desc()),
    check(
      "offer_requests_dates",
      sql`${t.startDate} IS NULL OR ${t.endDate} IS NULL OR ${t.endDate} > ${t.startDate}`,
    ),
    check("offer_requests_people", sql`${t.adults} >= 1 AND ${t.children} >= 0`),
    check(
      "offer_requests_budget",
      sql`${t.budgetMin} IS NULL OR ${t.budgetMax} IS NULL OR ${t.budgetMax} >= ${t.budgetMin}`,
    ),
  ],
);

export const contactMessages = pgTable(
  "contact_messages",
  {
    id: id(),
    fullName: text().notNull(),
    email: text(),
    phone: text(),
    message: text().notNull(),
    sourcePage: text(),
    /** Formun gönderildiği site dili. Faz 8.5 öncesi kayıtlarda boş. */
    locale: text().references(() => locales.code),
    /** KVKK aydınlatma metninin okunduğu an. Faz 8.5 öncesi kayıtlarda boş. */
    privacyAcknowledgedAt: timestamp({ withTimezone: true }),
    isRead: boolean().notNull().default(false),
    archivedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("contact_messages_created_idx").on(t.createdAt.desc()),
    index("contact_messages_unread_idx")
      .on(t.isRead)
      .where(sql`NOT ${t.isRead}`),
  ],
);
