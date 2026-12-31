import { z } from "zod";

/**
 * İÇERİK YÖNETİMİ (Faz 8, ADR 0016): site görselleri, sayfalar, blog ve kategorileri, menü,
 * paylaşımlı villa listeleri. Çeviriler ve slug'lar diğer modüllerle aynı kuralları izler
 * (dil açık olmalı, varsayılan dil zorunlu, slug dil içinde benzersiz, değişince 301 yönlendirme).
 * Zengin metin (`body`) sunucuda izinli etiket listesine göre temizlenerek saklanır.
 */
const locale = z.string().regex(/^[a-z]{2}$/, "Geçersiz dil kodu");
const slug = z
  .string()
  .trim()
  .max(160)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Yalnız küçük harf, rakam ve tire");
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();
const uuid = z.uuid();
const isoDateTime = z.iso.datetime({ offset: true });

/* ───────────── Medya varlıkları ───────────── */

export const ASSET_PURPOSES = [
  "site_logo",
  "footer_logo",
  "hero_background",
  "page_hero_background",
  "watermark_logo",
  "page_cover",
  "blog_cover",
  "og_image",
  "region_cover",
  "villa_type_cover",
  "favicon",
  "admin_logo",
  "admin_icon",
] as const;
export const AssetPurposeSchema = z.enum(ASSET_PURPOSES);
export type AssetPurpose = z.infer<typeof AssetPurposeSchema>;

export const AssetUploadRequestSchema = z.object({
  purpose: AssetPurposeSchema,
  contentType: z.string().max(100),
  byteSize: z.number().int().positive(),
  /** Dosya adı tabanı için (SEO); verilmezse amaçtan üretilir. */
  name: z.string().trim().max(120).optional(),
});
export const AssetUpdateSchema = z.object({ alt: optionalText(250) });

/* ───────────── Site görselleri ───────────── */

export const SiteImagesSchema = z.object({
  siteLogoAssetId: uuid.nullable().optional(),
  faviconAssetId: uuid.nullable().optional(),
  adminLogoAssetId: uuid.nullable().optional(),
  adminLogoLightAssetId: uuid.nullable().optional(),
  adminIconAssetId: uuid.nullable().optional(),
  footerLogoAssetId: uuid.nullable().optional(),
  defaultOgImageAssetId: uuid.nullable().optional(),
  heroBackgroundAssetId: uuid.nullable().optional(),
  pageHeroBackgroundAssetId: uuid.nullable().optional(),
  watermarkLogoAssetId: uuid.nullable().optional(),
});
export type SiteImagesInput = z.infer<typeof SiteImagesSchema>;

/* ───────────── Ortak liste sorgusu ───────────── */

export const ContentListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  status: z.enum(["all", "active", "draft"]).default("all"),
  categoryId: uuid.optional(),
  sort: z.enum(["updated_desc", "title_asc", "published_desc"]).default("updated_desc"),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

/* ───────────── Sayfalar ───────────── */

export const PageTranslationInput = z.object({
  locale,
  title: z.string().trim().min(1).max(160),
  slug: slug.optional(),
  excerpt: optionalText(500),
  body: optionalText(200_000),
  seoTitle: optionalText(160),
  seoDescription: optionalText(320),
});

export const PageSaveSchema = z.object({
  /** Güncellemede iyimser kilit: okunan `updatedAt` aynen geri gönderilir. */
  expectedUpdatedAt: isoDateTime.optional(),
  isActive: z.boolean().default(false),
  noindex: z.boolean().default(false),
  coverAssetId: uuid.nullable().default(null),
  translations: z.array(PageTranslationInput).min(1).max(10),
});

/* ───────────── SSS ───────────── */

/** Sık sorulan soru: düz metin (satır sonları korunur, HTML yok). Sırayı liste düzeni belirler. */
export const FAQ_MAX = 100;

export const FaqTranslationInput = z.object({
  locale,
  question: z.string().trim().min(1).max(300),
  answer: z.string().trim().min(1).max(4000),
});

export const FaqSaveSchema = z.object({
  expectedUpdatedAt: isoDateTime.optional(),
  isActive: z.boolean().default(true),
  translations: z.array(FaqTranslationInput).min(1).max(10),
});

export const FaqPublishSchema = z.object({ isActive: z.boolean() });

export const FaqOrderSchema = z.object({
  ids: z.array(uuid).min(1).max(FAQ_MAX),
});

/* ───────────── Blog ───────────── */

export const BlogCategoryTranslationInput = z.object({
  locale,
  name: z.string().trim().min(1).max(120),
  slug: slug.optional(),
  description: optionalText(2000),
  seoTitle: optionalText(160),
  seoDescription: optionalText(320),
});

export const BlogCategorySaveSchema = z.object({
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(100_000).default(0),
  translations: z.array(BlogCategoryTranslationInput).min(1).max(10),
});

/** Kategorilerin sitedeki sırası: bütün kategori kimlikleri, sırayla. */
export const BlogCategoryOrderSchema = z.object({ ids: z.array(uuid).min(1).max(500) });
export const BlogCategoryPublishSchema = z.object({ isActive: z.boolean() });

export const BlogPostTranslationInput = z.object({
  locale,
  title: z.string().trim().min(1).max(200),
  slug: slug.optional(),
  excerpt: optionalText(600),
  body: optionalText(200_000),
  seoTitle: optionalText(160),
  seoDescription: optionalText(320),
});

export const BlogPostSaveSchema = z.object({
  expectedUpdatedAt: isoDateTime.optional(),
  categoryId: uuid.nullable().default(null),
  author: optionalText(120),
  isActive: z.boolean().default(false),
  noindex: z.boolean().default(false),
  /** Yayın tarihi; yayına alınırken boşsa şimdiki zaman yazılır. İleri tarih planlı yayındır. */
  publishedAt: isoDateTime.nullable().default(null),
  coverAssetId: uuid.nullable().default(null),
  ogImageAssetId: uuid.nullable().default(null),
  translations: z.array(BlogPostTranslationInput).min(1).max(10),
});

/* ───────────── Menü ───────────── */

export const MENU_SOURCES = [
  "custom",
  "page",
  "villa_type",
  "region",
  "blog",
  "blog_category",
] as const;

export const MenuItemSaveSchema = z
  .object({
    parentId: uuid.nullable().default(null),
    sourceType: z.enum(MENU_SOURCES),
    sourceId: uuid.nullable().default(null),
    /** Yalnız `custom`: site içi yol ("/iletisim"; sitede dile göre çevrilir), https adresi veya "#" (bağlantısız başlık). */
    href: z.string().trim().max(500).nullable().default(null),
    isActive: z.boolean().default(true),
    translations: z
      .array(z.object({ locale, name: z.string().trim().min(1).max(80) }))
      .min(1)
      .max(10),
  })
  .superRefine((v, ctx) => {
    if (v.sourceType === "custom") {
      if (!v.href) ctx.addIssue({ code: "custom", path: ["href"], message: "Bağlantı zorunlu" });
      else if (
        v.href !== "#" &&
        !/^\/(?!\/)[^\s]*$/.test(v.href) &&
        !/^https:\/\/[^\s]+$/.test(v.href)
      )
        ctx.addIssue({
          code: "custom",
          path: ["href"],
          message: "Site içi yol (/…) veya https:// adresi olmalı",
        });
    } else if (v.sourceType !== "blog" && !v.sourceId)
      ctx.addIssue({ code: "custom", path: ["sourceId"], message: "Kaynak seçilmeli" });
  });

export const MenuPublishSchema = z.object({ isActive: z.boolean() });

export const MenuOrderSchema = z.object({
  parentId: uuid.nullable(),
  ids: z.array(uuid).min(1).max(200),
});

/* ───────────── Paylaşımlı villa listeleri ───────────── */

/** Bağlantının ömrü (saat); listede olmayan süre kabul edilmez. `none`: iptal edilene kadar. */
export const SHARED_LIST_HOURS = { "6h": 6, "24h": 24, "3d": 72, "7d": 168, none: null } as const;
export const SHARED_LIST_MAX = 200;

const stayDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Tarih geçersiz");

export const SharedVillaListSaveSchema = z.object({
  title: optionalText(160),
  note: optionalText(2000),
  /** Müşterinin göreceği sırayla. */
  villaIds: z.array(uuid).min(1).max(SHARED_LIST_MAX),
  expiresIn: z.enum(["6h", "24h", "3d", "7d", "none"]).default("24h"),
  /** Seçilen konaklama: müşteri kartlarda bu tarihlerin toplam fiyatını görür. */
  checkIn: stayDay.nullable().default(null),
  checkOut: stayDay.nullable().default(null),
  guests: z.number().int().min(1).max(100).nullable().default(null),
  /** Müşterinin dili; verilmezse sitenin ana dili. */
  locale: z.string().trim().min(2).max(10).optional(),
});

const idList = z
  .string()
  .optional()
  .transform((v) => (v ? v.split(",") : []))
  .pipe(z.array(uuid).max(50));

/** Panelde müşteriye villa arama: sitedeki aramayla aynı kurallar, yayında olmayan villalar da bulunur. */
export const SharedListSearchSchema = z.object({
  checkIn: stayDay.optional(),
  checkOut: stayDay.optional(),
  /** Ana tarihte dolu olup 1–3 gün önce/sonra boş olanlar ayrıca gelsin. */
  flex: z.enum(["1"]).optional(),
  guests: z.coerce.number().int().min(1).max(100).optional(),
  regions: idList,
  types: idList,
  features: idList,
  status: z.enum(["all", "active", "passive"]).default("all"),
  search: z.string().trim().max(100).optional(),
  sort: z
    .enum(["recommended", "price_asc", "price_desc", "capacity_asc", "capacity_desc"])
    .default("recommended"),
  page: z.coerce.number().int().min(1).max(500).default(1),
});

/** Anasayfadaki "Villalar" bölümü: otomatik (sıra numarası) ya da elle seçim. */
export const HOMEPAGE_VILLAS_MAX = 24;
/** "İndirimli villalar" bölümünde gösterilebilecek en çok villa (elle ve otomatik). */
export const HOMEPAGE_DEALS_MAX = 12;
export const HomepageVillasSchema = z.strictObject({
  mode: z.enum(["auto", "manual"]),
  /** Gösterilecek sırayla. */
  villaIds: z
    .array(z.uuid())
    .max(HOMEPAGE_VILLAS_MAX, `En çok ${HOMEPAGE_VILLAS_MAX} villa seçilebilir`)
    .refine((ids) => new Set(ids).size === ids.length, "Aynı villa iki kez seçilemez"),
});
export interface HomepageVilla {
  id: string;
  title: string;
  regionName: string | null;
  coverUrl: string | null;
  /** Sitede neden görünmediği; görünüyorsa null. */
  hidden: "draft" | "deleted" | "region" | "no_discount" | null;
  /** Başlığı olmayan açık diller (o dilin anasayfasında çıkmaz). */
  missingLocales: string[];
  /** Yalnız indirimli villalar bölümünde: gösterilecek indirim. */
  discount?: { firstNight: string; lastNight: string; percent: number | null } | null;
}
export interface HomepageVillasView {
  mode: "auto" | "manual";
  items: HomepageVilla[];
  max: number;
  /** Otomatik seçimde şu an çıkan villalar (panel önizlemesi). */
  auto: HomepageVilla[];
}
