import { z } from "zod";
import { CalendarDateSchema, CurrencySchema } from "./catalog.ts";

/** Teklif talepleri, iletişim mesajları ve misafirin rezervasyon kontrol sayfası (Faz 6). */
const text = (max: number) => z.string().trim().max(max).nullable().default(null);
const tokens = z.array(z.string().trim().min(1).max(80)).max(30).default([]);
const honeypot = z.string().max(0).optional();

/**
 * Faz 8.5 (public formlar): site dili (misafire giden "talebiniz alındı" maili bu dilde; şimdilik TR/EN), KVKK
 * aydınlatma metninin okunduğu beyanı (zorunlu) ve mükerrer gönderim anahtarı (aynı anahtarla ikinci kayıt
 * oluşmaz; ilk sonuç döner).
 */
const publicFormFields = {
  locale: z.enum(["tr", "en"]).default("tr"),
  privacyAcknowledged: z.literal(true, {
    error: "Aydınlatma metnini okuduğunuzu onaylamalısınız",
  }),
  requestKey: z.uuid().optional(),
};

export const OfferRequestSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(5).max(30),
  /** Faz 8.5: zorunlu ("talebiniz alındı" maili ve dönüş için). */
  email: z.email({ error: "Geçerli bir e-posta adresi girin" }).max(254),
  startDate: CalendarDateSchema.nullable().default(null),
  endDate: CalendarDateSchema.nullable().default(null),
  adults: z.number().int().min(1).max(100).default(1),
  children: z.number().int().min(0).max(100).default(0),
  travelGroup: text(80),
  budgetMin: z.number().int().min(0).max(100_000_000).nullable().default(null),
  budgetMax: z.number().int().min(0).max(100_000_000).nullable().default(null),
  budgetCurrency: CurrencySchema.default("TRY"),
  regionTokens: tokens,
  villaTypeTokens: tokens,
  featureTokens: tokens,
  note: text(2000),
  website: honeypot,
  ...publicFormFields,
});

export const ContactMessageSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.email().max(254).nullable().default(null),
  phone: z.string().trim().min(5).max(30).nullable().default(null),
  message: z.string().trim().min(10).max(5000),
  sourcePage: text(300),
  website: honeypot,
  ...publicFormFields,
});

export const ReservationCheckSchema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{20,100}$/),
  /** Sayfanın dili: villa adı ve bağlantısı bu dilde (yoksa rezervasyonun dilinde). */
  locale: z
    .string()
    .regex(/^[a-z]{2}$/)
    .optional(),
});

/** "rez 2026 42", "REZ-2026-0042", "2026-0042" → "REZ-2026-0042"; tanınmazsa null. */
export function reservationCode(raw: string): string | null {
  const m = /^(?:REZ)?[\s\-–_]*(20\d{2})[\s\-–_]*(\d{1,8})$/i.exec(raw.trim());
  return m ? `REZ-${m[1]}-${(m[2] ?? "").replace(/^0+(?=\d)/, "").padStart(4, "0")}` : null;
}

/** "Rezervasyonum": kod + talepte yazılan e-posta ya da telefon. */
export const ReservationLookupSchema = z.object({
  code: z.string().max(40),
  contact: z.string().trim().min(5).max(254),
  website: honeypot,
});

export const OfferStatusSchema = z.object({ status: z.enum(["pending", "contacted", "closed"]) });
export const MessageUpdateSchema = z.object({
  isRead: z.boolean().optional(),
  archived: z.boolean().optional(),
});
export const InquiryListQuerySchema = z.object({
  status: z.enum(["pending", "contacted", "closed"]).optional(),
  unread: z.enum(["true", "false"]).optional(),
  archived: z.enum(["true", "false"]).default("false"),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
