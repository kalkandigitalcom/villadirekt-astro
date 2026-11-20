import { z } from "zod";
import { AmountSchema, CalendarDateSchema, CurrencySchema } from "./catalog.ts";

/**
 * REZERVASYON, TAKVİM VE ÖDEME SÖZLEŞMESİ (Faz 5).
 * Konaklama `checkIn` – `checkOut` (çıkış günü gece sayılmaz). Takvim blokları "ilk gece – son gece".
 * İstemci hiçbir zaman tutar göndermez (özel fiyat hariç, yalnız yetkili admin); tutarları sunucu hesaplar.
 */
const uuid = z.uuid();
const optionalText = (max: number) => z.string().trim().max(max).nullable().default(null);

export const GuestInputSchema = z.object({
  guestName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(5).max(30),
  phone2: z.string().trim().max(30).nullable().default(null),
  email: z.email().max(254).nullable().default(null),
  /** TC kimlik veya pasaport (şifreli saklanır). */
  identityNumber: z.string().trim().max(20).nullable().default(null),
  country: optionalText(80),
  city: optionalText(80),
  address: optionalText(300),
  guests: z.number().int().min(1).max(100),
  guestNames: z.array(z.string().trim().min(1).max(120)).max(100).default([]),
  note: optionalText(2000),
});

export const StayInputSchema = z.object({
  villaId: uuid,
  checkIn: CalendarDateSchema,
  checkOut: CalendarDateSchema,
  poolHeating: z.boolean().default(false),
});

export const QuoteRequestSchema = StayInputSchema;

/** Admin özel fiyatı: TRY tutarlar; gerekçe zorunlu. */
export const CustomPriceSchema = z.object({
  accommodation: AmountSchema,
  cleaning: AmountSchema.default("0"),
  poolHeating: AmountSchema.default("0"),
  note: z.string().trim().min(3).max(500),
});

export const AdminReservationCreateSchema = StayInputSchema.extend(GuestInputSchema.shape).extend({
  paymentPreference: z.enum(["prepayment", "full_payment"]).default("prepayment"),
  paymentMethodId: uuid.nullable().default(null),
  locale: z
    .string()
    .regex(/^[a-z]{2}$/)
    .nullable()
    .default(null),
  customPrice: CustomPriceSchema.nullable().default(null),
  /** Minimum konaklama / boş gün kurallarını bilerek aş (yalnız admin; denetlenir). */
  overrideStayRules: z.boolean().default(false),
});

export const AdminReservationUpdateSchema = AdminReservationCreateSchema.extend({
  expectedRevision: z.number().int().min(1),
  /** Tarih/villa değişince fiyat yeniden hesaplansın mı? false ise mevcut tutarlar korunur. */
  repriced: z.boolean().default(true),
});

export const StatusChangeSchema = z.object({
  to: z.enum(["confirmed", "rejected", "cancelled", "pending"]),
  reason: z.string().trim().min(3).max(500).nullable().default(null),
});

export const LedgerEntrySchema = z.object({
  kind: z.enum(["payment", "refund", "deposit_received", "deposit_returned", "deposit_withheld"]),
  /** TRY tutar (ör. "1500.50"). */
  amount: AmountSchema,
  /** Yabancı parayla alındıysa asıl tutar (bilgi). */
  originalAmount: AmountSchema.nullable().default(null),
  originalCurrency: CurrencySchema.nullable().default(null),
  method: z
    .enum(["credit_card", "bank_transfer", "western_union", "cash"])
    .nullable()
    .default(null),
  receivedOn: CalendarDateSchema,
  reference: optionalText(120),
  note: optionalText(500),
});

/** Ödemeyi onayla: tahsilat + onay + ödeme linki "ödendi" — tek işlem. */
export const ConfirmPaymentSchema = LedgerEntrySchema.omit({ kind: true });

export const VoidEntrySchema = z.object({ reason: z.string().trim().min(3).max(500) });

export const PaymentLinkSchema = z.object({
  url: z.url({ protocol: /^https$/ }).max(500),
});
export const PaymentLinkStatusSchema = z.object({ status: z.enum(["expired"]) });

export const ReservationListQuerySchema = z.object({
  status: z.enum(["pending", "confirmed", "rejected", "cancelled"]).optional(),
  villaId: uuid.optional(),
  /** Bu aralıkla kesişen konaklamalar. */
  from: CalendarDateSchema.optional(),
  to: CalendarDateSchema.optional(),
  search: z.string().trim().max(100).optional(),
  source: z.enum(["public", "admin"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

/* ─── Takvim ─── */

export const OwnerBlockSchema = z.object({
  firstNight: CalendarDateSchema,
  lastNight: CalendarDateSchema,
  note: z.string().trim().max(500).nullable().default(null),
  source: z.string().trim().max(80).nullable().default(null),
});

export const CalendarQuerySchema = z.object({
  from: CalendarDateSchema.optional(),
  to: CalendarDateSchema.optional(),
});

export const CalendarSourceCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  icalUrl: z.url({ protocol: /^https$/ }).max(1000),
});
export const CalendarSourceUpdateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  isActive: z.boolean().optional(),
});

export const ExchangeRateSchema = z.object({
  /** 1 birim = N TRY (en fazla 8 ondalık). */
  rate: z.string().regex(/^\d{1,10}(\.\d{1,8})?$/, "Geçersiz kur"),
  /** Manuel kurun gerekçesi (denetim kaydına yazılır). */
  note: z.string().trim().max(200).nullable().default(null),
});

/* ─── Public ─── */

export const PublicReservationRequestSchema = StayInputSchema.extend(GuestInputSchema.shape).extend(
  {
    paymentPreference: z.enum(["prepayment", "full_payment"]).default("prepayment"),
    paymentMethodId: uuid.nullable().default(null),
    locale: z
      .string()
      .regex(/^[a-z]{2}$/)
      .default("tr"),
    termsAccepted: z.literal(true, { error: "Koşulları kabul etmelisiniz" }),
    /** Bot tuzağı: insan kullanıcı bu alanı boş bırakır. */
    website: z.string().max(0).optional(),
  },
);

/** KRR-22: bekleyen public talebin son tarihini uzatma (ISO tarih-saat, saat dilimli). */
export const ExpiryExtendSchema = z.object({
  until: z.iso.datetime({ offset: true }),
  reason: z.string().trim().min(3).max(500),
});
