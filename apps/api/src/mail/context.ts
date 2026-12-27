import {
  bankAccounts,
  contactMessages,
  exchangeRates,
  offerRequests,
  paymentMethods,
  reservations,
  siteSettings,
  villaTranslations,
  westernUnionAccounts,
  villaReviews,
} from "@villa/db/schema";
import { sitePath } from "@villa/domain";
import type { Database } from "@villa/db";
import { and, asc, eq, sql } from "drizzle-orm";
import { parseRange } from "../admin/villas-routes.ts";
import type { Tx } from "../http/db.ts";
import { createShareLink } from "../reservations/share.ts";
import {
  formatDate,
  formatTry,
  type Brand,
  type GuestInquiryTemplate,
  type GuestInquiryView,
  type Locale,
  type ReservationView,
} from "./templates.ts";

type Db = Database | Tx;

export const toLocale = (value: string | null | undefined): Locale =>
  value === "tr" || value === "de" ? value : value ? "en" : "tr";

export async function loadBrand(
  db: Db,
): Promise<Brand & { from: string | null; fromName: string | null }> {
  const [s] = await db
    .select({
      siteName: siteSettings.siteName,
      contactEmail: siteSettings.contactEmail,
      contactPhone: siteSettings.contactPhone,
      mailFromAddress: siteSettings.mailFromAddress,
      mailFromName: siteSettings.mailFromName,
    })
    .from(siteSettings);
  return {
    siteName: s?.siteName ?? "Villa",
    contactEmail: s?.contactEmail ?? null,
    contactPhone: s?.contactPhone ?? null,
    from: s?.mailFromAddress ?? null,
    fromName: s?.mailFromName ?? s?.siteName ?? null,
  };
}

/**
 * Rezervasyon mailinin verisi gönderim anında okunur (snapshot tutarları değişmez; ad/villa başlığı güncel).
 * Paylaşım bağlantısı gerekiyorsa burada üretilir: ham token yalnız maile girer, veritabanında hash'i kalır.
 */
export async function loadReservationView(
  db: Database,
  reservationId: string,
  options: { locale: Locale; withShareLink: boolean; publicSiteOrigin: string | null; now: Date },
): Promise<ReservationView | null> {
  const [r] = await db.select().from(reservations).where(eq(reservations.id, reservationId));
  if (!r) return null;
  const titles = await db
    .select({ locale: villaTranslations.locale, title: villaTranslations.title })
    .from(villaTranslations)
    .where(eq(villaTranslations.villaId, r.villaId));
  const villaTitle =
    titles.find((t) => t.locale === options.locale)?.title ??
    titles.find((t) => t.locale === "tr")?.title ??
    titles[0]?.title ??
    "Villa";
  const stay = parseRange(r.stay);
  const [method] = r.paymentMethodId
    ? await db
        .select({ type: paymentMethods.type, paypalEmail: paymentMethods.paypalEmail })
        .from(paymentMethods)
        .where(eq(paymentMethods.id, r.paymentMethodId))
    : [];
  const type = method?.type ?? null;
  const banks =
    type === "bank_transfer"
      ? await db
          .select({
            bankName: bankAccounts.bankName,
            accountHolder: bankAccounts.accountHolder,
            iban: bankAccounts.iban,
            currency: bankAccounts.currency,
          })
          .from(bankAccounts)
          .where(and(eq(bankAccounts.isActive, true)))
          .orderBy(asc(bankAccounts.sortOrder))
      : [];
  const wu =
    type === "western_union"
      ? await db
          .select({
            recipientName: westernUnionAccounts.recipientName,
            country: westernUnionAccounts.country,
            city: westernUnionAccounts.city,
          })
          .from(westernUnionAccounts)
          .where(eq(westernUnionAccounts.isActive, true))
      : [];
  let paypal: ReservationView["paypal"] = null;
  if (type === "paypal" && method?.paypalEmail) {
    const [eur] = await db
      .select({ rate: exchangeRates.rate })
      .from(exchangeRates)
      .where(eq(exchangeRates.currency, "EUR"));
    const rate = Number(eur?.rate);
    const due = r.paymentPreference === "full_payment" ? r.totalTryMinor : r.prepaymentTryMinor;
    paypal = {
      email: method.paypalEmail,
      eurMinor: Number.isFinite(rate) && rate > 0 ? Math.round(due / rate) : null,
    };
  }
  let shareUrl: string | null = null;
  if (options.withShareLink && options.publicSiteOrigin) {
    const token = await createShareLink(db, {
      reservationId: r.id,
      checkOut: stay.end,
      actorId: null,
      now: options.now,
    });
    shareUrl = `${options.publicSiteOrigin}${sitePath(options.locale, "reservation_check")}#${token}`;
  }
  return {
    code: r.code,
    guestName: r.guestName,
    villaTitle,
    checkIn: stay.start,
    checkOut: stay.end,
    nights: Math.round((Date.parse(stay.end) - Date.parse(stay.start)) / 86_400_000),
    guests: r.guests,
    totalMinor: r.totalTryMinor,
    prepaymentMinor: r.prepaymentTryMinor,
    remainingMinor: r.remainingTryMinor,
    paidMinor: r.paidTryMinor,
    depositMinor: r.depositTryMinor,
    paymentMethod: type,
    paymentLinkUrl: r.paymentLinkUrl,
    paymentPreference: r.paymentPreference,
    bankAccounts: banks,
    westernUnion: wu,
    paypal,
    shareUrl,
  };
}

/** Yönetici bildirimi verisi (kişisel veri yalnız yönetici adresine gider). */
export async function loadAdminNotice(
  db: Database,
  template:
    | "admin.reservation_request"
    | "admin.payment_received"
    | "admin.reservation_confirmed"
    | "admin.offer_request"
    | "admin.contact_message"
    | "admin.review_pending",
  entityId: string,
  adminOrigin: string,
): Promise<{ title: string; items: [string, string][]; link: string | null } | null> {
  if (
    template === "admin.reservation_request" ||
    template === "admin.payment_received" ||
    template === "admin.reservation_confirmed"
  ) {
    const [r] = await db.select().from(reservations).where(eq(reservations.id, entityId));
    if (!r) return null;
    const stay = parseRange(r.stay);
    const items: [string, string][] = [
      ["Kod", r.code],
      ["Misafir", r.guestName],
      ["Telefon", r.phone],
      ["Giriş", stay.start],
      ["Çıkış", stay.end],
      ["Toplam", formatTry(r.totalTryMinor, "tr")],
    ];
    if (template !== "admin.reservation_request") {
      items.push(["Alınan", formatTry(r.paidTryMinor, "tr")]);
      items.push(["Kalan", formatTry(Math.max(r.totalTryMinor - r.paidTryMinor, 0), "tr")]);
    }
    return {
      title: r.code,
      items,
      link: `${adminOrigin}/rezervasyonlar/${r.id}`,
    };
  }
  if (template === "admin.offer_request") {
    const [o] = await db.select().from(offerRequests).where(eq(offerRequests.id, entityId));
    if (!o) return null;
    return {
      title: o.fullName,
      items: [
        ["Ad", o.fullName],
        ["Telefon", o.phone],
        ["E-posta", o.email ?? "-"],
        ["Tarihler", o.startDate && o.endDate ? `${o.startDate} – ${o.endDate}` : "-"],
        ["Kişi", `${o.adults} yetişkin, ${o.children} çocuk`],
        ["Bütçe", budgetText(o) ?? "-"],
        ["Bölge", o.regionTokens.join(", ") || "-"],
        ["Villa tipi", o.villaTypeTokens.join(", ") || "-"],
        ["Özellikler", o.featureTokens.join(", ") || "-"],
        ["Not", o.note ?? "-"],
        ["Form dili", o.locale ?? "-"],
        ["KVKK aydınlatma onayı", o.privacyAcknowledgedAt ? "Evet" : "Kayıt yok (eski form)"],
      ],
      link: `${adminOrigin}/teklif-talepleri/${o.id}`,
    };
  }
  if (template === "admin.review_pending") {
    const [r] = await db
      .select({
        id: villaReviews.id,
        guestName: villaReviews.guestName,
        rating: villaReviews.rating,
        comment: villaReviews.comment,
        villa: sql<
          string | null
        >`(SELECT coalesce(v.real_title, (SELECT t.title FROM villa_translations t WHERE t.villa_id = v.id ORDER BY t.locale LIMIT 1)) FROM villas v WHERE v.id = ${villaReviews.villaId})`,
      })
      .from(villaReviews)
      .where(eq(villaReviews.id, entityId));
    if (!r) return null;
    return {
      title: r.villa ?? r.guestName,
      items: [
        ["Villa", r.villa ?? "-"],
        ["Misafir", r.guestName],
        ["Puan", `${"★".repeat(r.rating)}${"☆".repeat(5 - r.rating)} (${r.rating}/5)`],
        ["Yorum", r.comment],
      ],
      link: `${adminOrigin}/yorumlar`,
    };
  }
  const [m] = await db.select().from(contactMessages).where(eq(contactMessages.id, entityId));
  if (!m) return null;
  return {
    title: m.fullName,
    items: [
      ["Ad", m.fullName],
      ["E-posta", m.email ?? "-"],
      ["Telefon", m.phone ?? "-"],
      ["Mesaj", m.message],
      ["Kaynak sayfa", m.sourcePage ?? "-"],
      ["Form dili", m.locale ?? "-"],
      ["KVKK aydınlatma onayı", m.privacyAcknowledgedAt ? "Evet" : "Kayıt yok (eski form)"],
    ],
    link: `${adminOrigin}/mesajlar/${m.id}`,
  };
}

function budgetText(o: {
  budgetMin: number | null;
  budgetMax: number | null;
  budgetCurrency: string;
}): string | null {
  if (o.budgetMin === null && o.budgetMax === null) return null;
  const fmt = (n: number) => n.toLocaleString("tr-TR");
  if (o.budgetMin !== null && o.budgetMax !== null)
    return `${fmt(o.budgetMin)} – ${fmt(o.budgetMax)} ${o.budgetCurrency}`;
  return o.budgetMin !== null
    ? `${fmt(o.budgetMin)}+ ${o.budgetCurrency}`
    : `≤ ${fmt(o.budgetMax as number)} ${o.budgetCurrency}`;
}

const GUEST_LABELS = {
  tr: {
    dates: "Tarihler",
    people: "Kişi",
    peopleText: (a: number, c: number) => `${a} yetişkin${c ? `, ${c} çocuk` : ""}`,
    budget: "Bütçe",
    regions: "Bölge",
    types: "Villa tipi",
    features: "Özellikler",
    note: "Notunuz",
    phone: "Telefon",
    email: "E-posta",
  },
  en: {
    dates: "Dates",
    people: "Guests",
    peopleText: (a: number, c: number) =>
      `${a} adult${a === 1 ? "" : "s"}${c ? `, ${c} child${c === 1 ? "" : "ren"}` : ""}`,
    budget: "Budget",
    regions: "Region",
    types: "Villa type",
    features: "Features",
    note: "Your note",
    phone: "Phone",
    email: "Email",
  },
  de: {
    dates: "Reisedaten",
    people: "Gäste",
    peopleText: (a: number, c: number) =>
      `${a} Erwachsene${c ? `, ${c} ${c === 1 ? "Kind" : "Kinder"}` : ""}`,
    budget: "Budget",
    regions: "Region",
    types: "Villentyp",
    features: "Ausstattung",
    note: "Ihre Nachricht",
    phone: "Telefon",
    email: "E-Mail",
  },
} as const;

/**
 * Misafirin "talebiniz alındı" maili verisi — yalnız misafirin kendi gönderdiği alanlar (durum, iç notlar ve
 * panel bağlantısı yok). Kayıt silinmişse null (mail gönderilmez).
 */
export async function loadGuestInquiry(
  db: Database,
  template: GuestInquiryTemplate,
  entityId: string,
  locale: Locale,
): Promise<GuestInquiryView | null> {
  const L = GUEST_LABELS[locale];
  if (template === "guest.offer_received") {
    const [o] = await db.select().from(offerRequests).where(eq(offerRequests.id, entityId));
    if (!o) return null;
    const items: [string, string][] = [];
    if (o.startDate && o.endDate)
      items.push([
        L.dates,
        `${formatDate(o.startDate, locale)} – ${formatDate(o.endDate, locale)}`,
      ]);
    items.push([L.people, L.peopleText(o.adults, o.children)]);
    const budget = budgetText(o);
    if (budget) items.push([L.budget, budget]);
    if (o.regionTokens.length) items.push([L.regions, o.regionTokens.join(", ")]);
    if (o.villaTypeTokens.length) items.push([L.types, o.villaTypeTokens.join(", ")]);
    if (o.featureTokens.length) items.push([L.features, o.featureTokens.join(", ")]);
    items.push([L.phone, o.phone]);
    if (o.note) items.push([L.note, o.note]);
    return { fullName: o.fullName, items, message: null };
  }
  const [m] = await db.select().from(contactMessages).where(eq(contactMessages.id, entityId));
  if (!m) return null;
  const items: [string, string][] = [];
  if (m.phone) items.push([L.phone, m.phone]);
  if (m.email) items.push([L.email, m.email]);
  return { fullName: m.fullName, items, message: m.message };
}
