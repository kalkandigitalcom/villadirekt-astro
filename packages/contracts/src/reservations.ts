import { z } from "zod";
import { AmountSchema, CalendarDateSchema } from "./catalog.ts";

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

/**
 * Admin teklifi. Düzenlemede `reservationId` verilir: o rezervasyonun KENDİ bloğu müsaitlik ve boş gün
 * kurallarında hariç tutulur (kaydetme ucu `PUT /reservations/:id` ile aynı); diğer bütün bloklar denetlenir.
 */
export const QuoteRequestSchema = StayInputSchema.extend({
  reservationId: uuid.optional(),
});

/**
 * Public teklif (site takvimi, Faz 8.3): kişi sayısı verilirse kapasite de denetlenir. Tutar yine sunucuda
 * hesaplanır; talep oluşturulurken tüm kurallar ve fiyat yeniden uygulanır.
 */
export const PublicQuoteRequestSchema = StayInputSchema.extend({
  guests: z.number().int().min(1).max(100).optional(),
});

/**
 * Rezervasyona özel indirim (TRY): emlak sahibi indirimi kapıda ödemeden, firma indirimi ön ödemeden düşer.
 * Villa fiyat dönemi indiriminden ayrıdır; sınırları sunucu denetler.
 */
export const SpecialDiscountSchema = z.object({
  owner: AmountSchema,
  company: AmountSchema,
});

export const AdminReservationCreateSchema = StayInputSchema.extend(GuestInputSchema.shape).extend({
  /** Toplam kişi (`guests`) içindeki çocuk sayısı; en az bir yetişkin kalmalı (sunucu denetler). */
  children: z.number().int().min(0).max(99).default(0),
  /** "Bizim not": yalnız yönetim panelinde görünür. */
  internalNote: optionalText(2000),
  /**
   * "Şimdi ödenecek tutar" elle girildiyse (TRY; eski sistemde `prepayment_amount` düzenlemesi). Boş (null) →
   * otomatik ön ödeme. Yalnız ön ödeme tercihinde geçerli; 0 ile toplam arasına sıkıştırılır. Tarih/villa
   * değişince yok sayılır (otomatik hesaba döner).
   */
  prepaymentAmount: AmountSchema.nullable().default(null),
  paymentPreference: z.enum(["prepayment", "full_payment"]).default("prepayment"),
  paymentMethodId: uuid.nullable().default(null),
  locale: z
    .string()
    .regex(/^[a-z]{2}$/)
    .nullable()
    .default(null),
  /** Minimum konaklama / boş gün kurallarını bilerek aş (yalnız admin; denetlenir). */
  overrideStayRules: z.boolean().default(false),
  specialDiscount: SpecialDiscountSchema.default({ owner: "0", company: "0" }),
});

export const AdminReservationUpdateSchema = AdminReservationCreateSchema.extend({
  expectedRevision: z.number().int().min(1),
  /**
   * Yapılmış ön ödeme / yapılmış kapıda ödeme (TRY). Toplam alınan tutar ikisinin toplamıdır (0013).
   * Gönderilmeyen alan mevcut değerini korur.
   */
  prepaymentPaid: AmountSchema.optional(),
  onArrivalPaid: AmountSchema.optional(),
  /**
   * Durum değişikliği kayıtla birlikte (eski sistemle aynı: durumu "Onaylandı" yapıp kaydetmek). Yalnız
   * bekleyen → onaylandı; alınan tutar > 0 olmalı. Ret/iptal ayrı uçtan (gerekçeyle).
   */
  status: z.enum(["pending", "confirmed"]).optional(),
  /** Gönderilmezse kayıtlı özel indirim korunur. */
  specialDiscount: SpecialDiscountSchema.optional(),
});

/**
 * Tahsilat: yapılmış ön ödeme ve yapılmış kapıda ödeme (TRY). Toplam alınan = ikisinin toplamı; onaylı
 * rezervasyonda 0'dan büyük olmalı (sunucu denetler).
 */
export const PaidAmountSchema = z.object({
  prepaymentPaid: AmountSchema,
  onArrivalPaid: AmountSchema,
});

export const StatusChangeSchema = z.object({
  to: z.enum(["confirmed", "rejected", "cancelled", "pending"]),
  reason: z.string().trim().min(3).max(500).nullable().default(null),
});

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

/** Takvim kapatma listesi: elle kapatılan (owner) ve iCal'dan gelen (external) dönemler. */
export const OwnerBlockListQuerySchema = z.object({
  villaId: uuid.optional(),
  /** owner: elle kapatılan, external: iCal ile gelen, all: ikisi. */
  kind: z.enum(["owner", "external", "all"]).default("all"),
  /** created: en son kapatılan üstte; date: tarihe göre (geçmişte en yeni tarih üstte). */
  sort: z.enum(["created", "date"]).default("date"),
  /** upcoming: bitmemiş (bugün ve sonrası), past: bitmiş, all: hepsi. */
  when: z.enum(["upcoming", "past", "all"]).default("upcoming"),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

/** Tüm villaların iCal kayıtları (kanallardan gelen dolu tarihler). */
export const ExternalEventListQuerySchema = z.object({
  villaId: uuid.optional(),
  sourceId: uuid.optional(),
  /** active: takvimi kapatan, inactive: kanalda artık yok (senkron kapattı), manual: elle kapatılan. */
  status: z.enum(["active", "inactive", "manual", "all"]).default("active"),
  when: z.enum(["upcoming", "past", "all"]).default("upcoming"),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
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
    /** Faz 8.4: e-posta public talepte zorunlu ("talep alındı" maili ve rezervasyon kontrol bağlantısı). */
    email: z.email({ error: "Geçerli bir e-posta adresi girin" }).max(254),
    /** Faz 8.4: KVKK aydınlatma metninin okunduğu beyanı (açık rıza değil; bilgilendirme onayı). */
    privacyAcknowledged: z.literal(true, {
      error: "Aydınlatma metnini okuduğunuzu onaylamalısınız",
    }),
    /**
     * Faz 8.4: mükerrer gönderim koruması. İstemci form başına bir anahtar üretir; aynı anahtarla tekrar gelen
     * istek yeni talep oluşturmaz, ilk sonucu döner.
     */
    requestKey: z.uuid().optional(),
    /**
     * Faz 8.4: misafirin onayladığı toplam (TRY kuruş). Tutar HESAPLAMAYA GİRMEZ; yalnız karşılaştırılır.
     * Sunucunun güncel toplamı farklıysa talep oluşturulmaz (409), misafirden yeni tutarla onay istenir.
     */
    expectedTotalMinor: z.number().int().min(0).optional(),
  },
);
