import { z } from "zod";
import { CurrencySchema } from "./catalog.ts";

/** Site ayarları, diller, ödeme yöntemleri ve hesaplar (Faz 7). */
const text = (max: number) => z.string().trim().max(max).nullable().default(null);
const locale = z.string().regex(/^[a-z]{2}$/);

export const SiteSettingsTranslationSchema = z.object({
  locale,
  heroTitle: text(160),
  heroSubtitle: text(300),
  heroBadgeText: text(80),
  heroPrimaryCtaText: text(60),
  heroSecondaryCtaText: text(60),
  footerCopyright: text(200),
  businessHours: text(200),
  defaultMetaTitle: text(70),
  defaultMetaDescription: text(170),
  allVillasTitle: text(120),
  allVillasIntro: text(4000),
  allVillasMetaTitle: text(70),
  allVillasMetaDescription: text(170),
});

/** Instagram kullanıcı adı: harf, rakam, nokta, alt çizgi; en çok 30. */
export const INSTAGRAM_USERNAME = /^[a-z0-9._]{1,30}$/;
/** "@ad", "instagram.com/ad/?igsh=…" ya da "ad" → "ad". */
export const instagramUsername = (raw: string) =>
  raw
    .trim()
    .toLowerCase()
    .replace(/^(https?:\/\/)?((www|m)\.)?instagram\.com\//, "")
    .replace(/^@/, "")
    .replace(/[/?#].*$/, "");

/**
 * Instagram dışındaki sosyal medya hesapları. `base`: yalnız kullanıcı adı yazılınca önüne gelen adres; bağlantı
 * yapıştırılırsa alan adı `host` ile sınanır (başka siteye bağlantı kaydedilemez).
 */
export const SOCIAL_PLATFORMS = {
  facebook: { name: "Facebook", base: "https://www.facebook.com/", host: /(^|\.)facebook\.com$/ },
  tiktok: { name: "TikTok", base: "https://www.tiktok.com/@", host: /(^|\.)tiktok\.com$/ },
  youtube: {
    name: "YouTube",
    base: "https://www.youtube.com/@",
    host: /(^|\.)(youtube\.com|youtu\.be)$/,
  },
  x: { name: "X", base: "https://x.com/", host: /(^|\.)(x|twitter)\.com$/ },
  pinterest: {
    name: "Pinterest",
    base: "https://www.pinterest.com/",
    host: /(^|\.)pinterest\.(com|co\.uk|[a-z]{2})$/,
  },
  linkedin: {
    name: "LinkedIn",
    base: "https://www.linkedin.com/company/",
    host: /(^|\.)linkedin\.com$/,
  },
} as const;
export type SocialPlatform = keyof typeof SOCIAL_PLATFORMS;
export const SOCIAL_KEYS = Object.keys(SOCIAL_PLATFORMS) as SocialPlatform[];

/** "@ad", "ad" ya da profil bağlantısı → https adresi; boşsa null, geçersizse undefined. */
export function socialUrl(platform: SocialPlatform, raw: string): string | null | undefined {
  const { base, host } = SOCIAL_PLATFORMS[platform];
  const v = raw.trim();
  if (!v) return null;
  const name = v.replace(/^@/, "");
  if (/^[\w.-]{1,100}$/.test(name) && !host.test(name.toLowerCase())) return base + name;
  const m =
    /^(?:https?:\/\/)?([a-z0-9.-]+)(\/[\p{L}\p{N}\-._~%@+/]*)(?:\?([^#\s]*))?(?:#\S*)?$/iu.exec(v);
  const [domain, path] = [m?.[1]?.toLowerCase() ?? "", m?.[2]?.replace(/\/+$/, "") ?? ""];
  if (!host.test(domain) || !path) return undefined;
  // facebook.com/profile.php?id=… dışında sorgu (izleme parametresi) atılır.
  const id = platform === "facebook" ? /(?:^|&)id=(\d+)(?:&|$)/.exec(m?.[3] ?? "")?.[1] : null;
  return `https://${domain}${path}${id ? `?id=${id}` : ""}`;
}

const social = (platform: SocialPlatform) =>
  z
    .string()
    .max(300)
    .nullable()
    .default(null)
    .transform((v, ctx) => {
      const url = v === null ? null : socialUrl(platform, v);
      if (url === undefined) {
        ctx.addIssue({
          code: "custom",
          message: `${SOCIAL_PLATFORMS[platform].name} profil bağlantısı ya da kullanıcı adı girin`,
        });
        return z.NEVER;
      }
      return url;
    });
export const SocialLinksSchema = z.object({
  facebook: social("facebook"),
  tiktok: social("tiktok"),
  youtube: social("youtube"),
  x: social("x"),
  pinterest: social("pinterest"),
  linkedin: social("linkedin"),
});
export type SocialLinks = z.infer<typeof SocialLinksSchema>;

/** Google Tag Manager kapsayıcı kimliği: yalnız harf/rakam (betiğe güvenle yerleşir). */
export const GTM_ID = /^GTM-[A-Z0-9]{4,15}$/;

/** "0532 123 45 67", "+90 532…", "0049…" → "905321234567" (wa.me biçimi: ülke kodu, yalnız rakam). */
export function whatsappDigits(raw: string): string {
  const d = raw.replace(/\D/g, "");
  if (d.startsWith("00")) return d.slice(2);
  if (/^0\d{10}$/.test(d)) return `9${d}`;
  return /^5\d{9}$/.test(d) ? `90${d}` : d;
}

/** Ücretli özelliklerin kilitleri (yalnız Super Admin). `whatsapp` kilit ekranlarında görünür. */
export const PaidFeaturesSchema = z.strictObject({
  /** Mesajdan / fotoğraftan fiyat girişi. */
  priceImport: z.boolean(),
  /** Google Drive linkinden fotoğraf aktarma. */
  driveImport: z.boolean(),
  /** WhatsApp villa gruplarından takvim kapatma. */
  whatsappCalendar: z.boolean(),
  whatsapp: z
    .string()
    .trim()
    .max(30)
    .transform((v) => whatsappDigits(v) || null)
    .refine((v) => v === null || /^[1-9]\d{9,14}$/.test(v), "WhatsApp numarası geçersiz")
    .nullable(),
});
export type PaidFeatures = z.infer<typeof PaidFeaturesSchema>;

export const SiteSettingsSchema = z.object({
  /** İyimser eşzamanlılık: okunan `updatedAt` aynen geri gönderilir. */
  expectedUpdatedAt: z.iso.datetime({ offset: true }),
  siteName: text(120),
  contactEmail: z.email().max(254).nullable().default(null),
  contactPhone: text(30),
  contactAddress: text(300),
  /** Anasayfadaki Instagram kutusu; ad ya da profil bağlantısı. Boş = kutu yok, gönderilmezse değişmez. */
  instagramUsername: z
    .string()
    .max(200)
    .transform((v) => instagramUsername(v) || null)
    .pipe(z.string().regex(INSTAGRAM_USERNAME, "Instagram kullanıcı adı geçersiz").nullable())
    .nullable()
    .optional(),
  /** Diğer sosyal medya hesapları (alt bilgide). Gönderilmezse değişmez. */
  socialLinks: SocialLinksSchema.optional(),
  mailFromAddress: z.email().max(254).nullable().default(null),
  mailFromName: text(80),
  defaultLocale: locale,
  /**
   * Public sitenin ana görüntüleme para birimi (sayfalar bu para biriminde açılır). Fiyat ve ödeme kayıtları TL
   * kalır; yalnız gösterimdir. Gönderilmezse değişmez.
   */
  defaultCurrency: CurrencySchema.optional(),
  multilingualEnabled: z.boolean(),
  /** Ön ödeme oranı yüzde (0,01–100). */
  prepaymentPercent: z.number().min(0.01).max(100),
  maxStayNights: z.number().int().min(1).max(365),
  orphanGapRuleEnabled: z.boolean(),
  heroEnabled: z.boolean(),
  heroPrimaryCtaHref: text(300),
  heroSecondaryCtaHref: text(300),
  watermarkEnabled: z.boolean(),
  watermarkOpacity: z.number().min(0.05).max(1).nullable().default(null),
  watermarkPosition: z
    .enum(["top-left", "top-right", "bottom-left", "bottom-right", "center"])
    .nullable()
    .default(null),
  watermarkSizePercent: z.number().int().min(5).max(50).nullable().default(null),
  /** Villa sayfası özellik ikonları: renk (#rrggbb) ve boyut (px). Boş = varsayılan. */
  featureIconColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .nullable()
    .default(null),
  featureIconSize: z.number().int().min(16).max(48).nullable().default(null),
  translations: z.array(SiteSettingsTranslationSchema).max(20).default([]),
  /**
   * Yasal metin sayfaları (Faz 8.4): KVKK aydınlatma metni ve kiralama koşulları (CMS sayfası). Gönderilmezse
   * değişmez; ikisi seçili ve yayında değilse public rezervasyon talebi alınmaz.
   */
  privacyPageId: z.uuid().nullable().optional(),
  termsPageId: z.uuid().nullable().optional(),
  /** Çerez bandındaki "Çerez politikası" bağlantısı (CMS sayfası); boşsa KVKK sayfası. Gönderilmezse değişmez. */
  cookiePageId: z.uuid().nullable().optional(),
  /**
   * Google Tag Manager kapsayıcı kimliği (GTM-XXXXXXX). Boş = izleme yok (çerez bandı da gösterilmez).
   * Gönderilmezse değişmez.
   */
  gtmContainerId: z
    .string()
    .trim()
    .toUpperCase()
    .transform((v) => v || null)
    .pipe(z.string().regex(GTM_ID, "Geçerli bir GTM kimliği girin (ör. GTM-ABC1234)").nullable())
    .nullable()
    .optional(),
});

export const LocaleUpdateSchema = z.object({ isEnabled: z.boolean() });

export const PaymentMethodSchema = z.object({
  type: z.enum(["credit_card", "bank_transfer", "western_union", "cash", "paypal"]),
  /** PayPal hesabının e-postası; ödeme talebi e-postasında misafire yazılır (başka türlerde boş). */
  paypalEmail: z.email({ error: "Geçerli bir e-posta adresi girin" }).max(254).nullish(),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(1000).default(0),
  translations: z
    .array(z.object({ locale, name: z.string().trim().min(1).max(80) }))
    .min(1)
    .max(20),
});
export const PaymentMethodUpdateSchema = PaymentMethodSchema.partial();

export const BankAccountSchema = z.object({
  paymentMethodId: z.uuid().nullable().default(null),
  bankName: z.string().trim().min(2).max(80),
  accountHolder: z.string().trim().min(2).max(120),
  iban: z.string().trim().min(15).max(42),
  currency: CurrencySchema.default("TRY"),
  notes: text(300),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(1000).default(0),
});
export const BankAccountUpdateSchema = BankAccountSchema.partial();

export const WesternUnionAccountSchema = z.object({
  recipientName: z.string().trim().min(2).max(120),
  country: text(80),
  city: text(80),
  phone: text(30),
  instructions: text(500),
  isActive: z.boolean().default(true),
});
export const WesternUnionAccountUpdateSchema = WesternUnionAccountSchema.partial();

/** Finans göstergeleri: oluşturulma tarihine göre hazır aralık (eski sistemle aynı). */
export const FinanceReportQuerySchema = z.object({
  range: z.enum(["7d", "30d", "1y", "all"]).default("30d"),
});
