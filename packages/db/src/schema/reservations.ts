import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, currency, daterange, encrypted, id, minor, timestamps } from "./_shared.ts";
import { users } from "./identity.ts";
import { discountKind } from "./pricing.ts";
import { locales } from "./system.ts";
import { villas } from "./villas.ts";

/* ───────────── Ödeme yöntemleri ve hesaplar ───────────── */

export const paymentMethodType = pgEnum("payment_method_type", [
  "credit_card",
  "bank_transfer",
  "western_union",
  "cash",
  "paypal",
]);

export const paymentMethods = pgTable("payment_methods", {
  id: id(),
  type: paymentMethodType().notNull(),
  /** Yalnız PayPal: ödemenin gönderileceği PayPal e-posta adresi. */
  paypalEmail: text(),
  isActive: boolean().notNull().default(true),
  sortOrder: integer().notNull().default(0),
  ...timestamps(),
});

export const paymentMethodTranslations = pgTable(
  "payment_method_translations",
  {
    paymentMethodId: uuid()
      .notNull()
      .references(() => paymentMethods.id, { onDelete: "cascade" }),
    locale: text()
      .notNull()
      .references(() => locales.code),
    name: text().notNull(),
    ...timestamps(),
  },
  (t) => [primaryKey({ columns: [t.paymentMethodId, t.locale] })],
);

/** Şirketin banka hesapları (havale seçen misafire gösterilir). */
export const bankAccounts = pgTable("bank_accounts", {
  id: id(),
  paymentMethodId: uuid().references(() => paymentMethods.id, { onDelete: "set null" }),
  bankName: text().notNull(),
  accountHolder: text().notNull(),
  iban: text().notNull(),
  currency: currency().notNull().default("TRY"),
  notes: text(),
  isActive: boolean().notNull().default(true),
  sortOrder: integer().notNull().default(0),
  ...timestamps(),
});

export const westernUnionAccounts = pgTable("western_union_accounts", {
  id: id(),
  recipientName: text().notNull(),
  country: text(),
  city: text(),
  phone: text(),
  instructions: text(),
  isActive: boolean().notNull().default(true),
  ...timestamps(),
});

/* ───────────── Rezervasyonlar ───────────── */

export const reservationStatus = pgEnum("reservation_status", [
  "pending",
  "confirmed",
  "rejected",
  "cancelled",
]);
export const reservationSource = pgEnum("reservation_source", ["public", "admin"]);
export const paymentPreference = pgEnum("payment_preference", ["prepayment", "full_payment"]);
export const paymentLinkStatus = pgEnum("payment_link_status", [
  "pending",
  "sent",
  "paid",
  "expired",
]);

/**
 * Rezervasyon. Finansal alanlar rezervasyon anında DONDURULUR (snapshot); villa fiyatı
 * sonradan değişse de rezervasyon tutarı değişmez. Tüm tutarlar kuruş cinsinden.
 *
 * Takvim: yalnız ONAYLI rezervasyonun `villa_blocks`'ta bloğu vardır (trigger yönetir); çakışan onay
 * VERİTABANI tarafından reddedilir (SQLSTATE 23P01). Bekleyen talep takvimi kapatmaz (aynı tarihlere birden çok
 * talep olabilir) ama dolu (bloklu) tarihlere giremez (0020).
 *
 * Onay kuralı veritabanında da: confirmed rezervasyonda alınan tutar > 0.
 */
export const reservations = pgTable(
  "reservations",
  {
    id: id(),
    /** Görünen kod (ör. REZ-2026-0042). Veritabanı üretir. */
    code: text().notNull(),
    villaId: uuid()
      .notNull()
      .references(() => villas.id, { onDelete: "restrict" }),
    stay: daterange().notNull(),
    status: reservationStatus().notNull().default("pending"),
    source: reservationSource().notNull(),
    locale: text().references(() => locales.code),

    // Misafir
    guestName: text().notNull(),
    phone: text().notNull(),
    phone2: text(),
    email: text(),
    /** TC kimlik / pasaport: uygulama seviyesinde şifreli (RZV-07). */
    identityNumberEncrypted: encrypted(),
    country: text(),
    city: text(),
    address: text(),
    guests: integer(),
    /** Toplam kişi (`guests`) içindeki çocuk sayısı; yetişkin = guests − children. */
    children: integer().notNull().default(0),
    guestNames: text().array(),
    note: text(),
    /** "Bizim not": yalnız yönetim panelinde görünür; misafire, public siteye ve e-postalara gitmez. */
    internalNote: text(),
    termsAcceptedAt: timestamp({ withTimezone: true }),

    // Ödeme tercihi
    paymentMethodId: uuid().references(() => paymentMethods.id, { onDelete: "restrict" }),
    paymentPreference: paymentPreference().notNull().default("prepayment"),

    // ─── Finansal snapshot ───
    /** Villanın fiyat para birimi ve rezervasyon anındaki kuru (1 birim = N TRY). */
    quoteCurrency: currency().notNull(),
    exchangeRate: numeric({ precision: 18, scale: 8 }),
    accommodationOriginalMinor: minor(),
    accommodationTryMinor: minor().notNull(),
    accommodationBeforeDiscountTryMinor: minor(),
    discountKind: discountKind(),
    discountPercentBp: integer(),
    discountFixedMinor: minor(),
    discountCurrency: currency(),
    /** İndirimsiz − indirimli (TRY). Özel fiyat normalden yüksekse negatif olabilir. */
    discountAmountTryMinor: minor(),
    cleaningOriginalMinor: minor(),
    cleaningCurrency: currency(),
    cleaningTryMinor: minor().notNull().default(0),
    poolHeatingRequested: boolean().notNull().default(false),
    poolHeatingOriginalMinor: minor(),
    poolHeatingCurrency: currency(),
    poolHeatingTryMinor: minor().notNull().default(0),
    totalTryMinor: minor().notNull(),
    prepaymentTryMinor: minor().notNull().default(0),
    remainingTryMinor: minor().notNull().default(0),
    /**
     * Toplam alınan tutar = yapılmış ön ödeme + yapılmış kapıda ödeme. Tetikleyici hesaplar (0013);
     * uygulama doğrudan yazmaz.
     */
    paidTryMinor: minor().notNull().default(0),
    /** Yapılmış ön ödeme / yapılmış kapıda ödeme: yönetici ayrı ayrı girer (0013). */
    prepaymentPaidTryMinor: minor().notNull().default(0),
    onArrivalPaidTryMinor: minor().notNull().default(0),
    /**
     * Rezervasyona özel indirim (0014; villa fiyat dönemi indiriminden ayrı, admin elle girer). Kayıtlı toplam,
     * ön ödeme, kapıda ödeme ve komisyon bu indirimler UYGULANMIŞ tutarlardır; indirimsiz taban = kayıtlı +
     * indirimler. Emlak sahibi indirimi kapıda ödemeden, firma indirimi ön ödemeden (ve komisyondan) düşer.
     */
    ownerDiscountTryMinor: minor().notNull().default(0),
    companyDiscountTryMinor: minor().notNull().default(0),
    depositOriginalMinor: minor(),
    depositCurrency: currency(),
    depositTryMinor: minor(),
    commissionRateBp: integer(),
    commissionTryMinor: minor(),

    // Ödeme linki
    paymentLinkUrl: text(),
    paymentLinkStatus: paymentLinkStatus(),
    paymentLinkSentAt: timestamp({ withTimezone: true }),

    confirmedAt: timestamp({ withTimezone: true }),
    cancelledAt: timestamp({ withTimezone: true }),
    /** İyimser eşzamanlılık: düzenlemede artar; eski revizyonla kayıt reddedilir. */
    revision: integer().notNull().default(1),
    createdByUserId: uuid().references(() => users.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("reservations_code_key").on(t.code),
    index("reservations_villa_stay_idx").using("gist", t.villaId, t.stay),
    index("reservations_status_created_idx").on(t.status, t.createdAt.desc()),
    index("reservations_created_idx").on(t.createdAt.desc()),
    check(
      "reservations_stay",
      sql`NOT isempty(${t.stay}) AND NOT upper_inf(${t.stay}) AND NOT lower_inf(${t.stay})`,
    ),
    check("reservations_guests_positive", sql`${t.guests} IS NULL OR ${t.guests} > 0`),
    // Çocuklar toplam kişinin içindedir: en az bir yetişkin kalır.
    check(
      "reservations_children_valid",
      sql`${t.children} >= 0 AND (${t.guests} IS NULL OR ${t.children} < ${t.guests})`,
    ),
    check(
      "reservations_special_discount_nonneg",
      sql`${t.ownerDiscountTryMinor} >= 0 AND ${t.companyDiscountTryMinor} >= 0`,
    ),
    check(
      "reservations_manual_paid_nonneg",
      sql`${t.prepaymentPaidTryMinor} >= 0 AND ${t.onArrivalPaidTryMinor} >= 0`,
    ),
    check(
      "reservations_amounts_nonneg",
      sql`${t.accommodationTryMinor} >= 0 AND ${t.cleaningTryMinor} >= 0 AND ${t.poolHeatingTryMinor} >= 0
      AND ${t.totalTryMinor} >= 0 AND ${t.prepaymentTryMinor} >= 0 AND ${t.remainingTryMinor} >= 0 AND ${t.paidTryMinor} >= 0
      AND coalesce(${t.depositTryMinor}, 0) >= 0 AND coalesce(${t.commissionTryMinor}, 0) >= 0`,
    ),
    check(
      "reservations_confirmed_requires_payment",
      sql`${t.status} <> 'confirmed' OR ${t.paidTryMinor} > 0`,
    ),
    check(
      "reservations_exchange_rate_positive",
      sql`${t.exchangeRate} IS NULL OR ${t.exchangeRate} > 0`,
    ),
    check(
      "reservations_commission_rate",
      sql`${t.commissionRateBp} IS NULL OR ${t.commissionRateBp} BETWEEN 0 AND 10000`,
    ),
    check(
      "reservations_discount_shape",
      sql`(${t.discountKind} IS NULL AND ${t.discountPercentBp} IS NULL AND ${t.discountFixedMinor} IS NULL)
       OR (${t.discountKind} = 'percent' AND ${t.discountPercentBp} BETWEEN 1 AND 10000)
       OR (${t.discountKind} = 'fixed' AND ${t.discountFixedMinor} > 0 AND ${t.discountCurrency} IS NOT NULL)`,
    ),
  ],
);

/** Durum geçmişi (RZV-08): kim, ne zaman, hangi durumdan hangisine. */
export const reservationStatusHistory = pgTable(
  "reservation_status_history",
  {
    id: id(),
    reservationId: uuid()
      .notNull()
      .references(() => reservations.id, { onDelete: "cascade" }),
    fromStatus: reservationStatus(),
    toStatus: reservationStatus().notNull(),
    changedByUserId: uuid().references(() => users.id, { onDelete: "set null" }),
    reason: text(),
    changedAt: createdAt(),
  },
  (t) => [index("reservation_status_history_reservation_idx").on(t.reservationId, t.changedAt)],
);

/** Rezervasyon kodu sayaçları: yıl başına sıra (REZ-YYYY-NNNN). */
export const reservationCodeCounters = pgTable(
  "reservation_code_counters",
  {
    year: smallint().primaryKey(),
    lastValue: integer().notNull().default(0),
  },
  (t) => [check("reservation_code_counters_nonneg", sql`${t.lastValue} >= 0`)],
);

/** Misafirle paylaşılan rezervasyon bağlantıları. Token yalnız hash olarak saklanır. */
export const reservationShareLinks = pgTable(
  "reservation_share_links",
  {
    id: id(),
    reservationId: uuid()
      .notNull()
      .references(() => reservations.id, { onDelete: "cascade" }),
    tokenHash: text().notNull(),
    createdByUserId: uuid().references(() => users.id, { onDelete: "set null" }),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    revokedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("reservation_share_links_token_hash_key").on(t.tokenHash),
    index("reservation_share_links_reservation_idx").on(t.reservationId, t.createdAt.desc()),
    check("reservation_share_links_expiry", sql`${t.expiresAt} > ${t.createdAt}`),
  ],
);
