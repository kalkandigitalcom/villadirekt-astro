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
});

export const SiteSettingsSchema = z.object({
  /** İyimser eşzamanlılık: okunan `updatedAt` aynen geri gönderilir. */
  expectedUpdatedAt: z.iso.datetime({ offset: true }),
  siteName: text(120),
  contactEmail: z.email().max(254).nullable().default(null),
  contactPhone: text(30),
  contactAddress: text(300),
  mailFromAddress: z.email().max(254).nullable().default(null),
  mailFromName: text(80),
  defaultLocale: locale,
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
  translations: z.array(SiteSettingsTranslationSchema).max(20).default([]),
});

export const LocaleUpdateSchema = z.object({ isEnabled: z.boolean() });

export const PaymentMethodSchema = z.object({
  type: z.enum(["credit_card", "bank_transfer", "western_union", "cash"]),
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

export const FinanceReportQuerySchema = z.object({
  from: z.iso.date(),
  to: z.iso.date(),
  villaId: z.uuid().optional(),
});
