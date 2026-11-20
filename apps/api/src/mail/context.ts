import {
  bankAccounts,
  contactMessages,
  offerRequests,
  paymentMethods,
  reservations,
  siteSettings,
  villaTranslations,
  westernUnionAccounts,
} from "@villa/db/schema";
import { sitePath } from "@villa/domain";
import type { Database } from "@villa/db";
import { and, asc, eq } from "drizzle-orm";
import { parseRange } from "../admin/villas-routes.ts";
import type { Tx } from "../http/db.ts";
import { createShareLink } from "../reservations/share.ts";
import type { Brand, Locale, ReservationView } from "./templates.ts";

type Db = Database | Tx;

export const toLocale = (value: string | null | undefined): Locale =>
  value === "tr" ? "tr" : value ? "en" : "tr";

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
    "Villa";
  const stay = parseRange(r.stay);
  const [method] = r.paymentMethodId
    ? await db
        .select({ type: paymentMethods.type })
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
    expiresAt: r.expiresAt,
    bankAccounts: banks,
    westernUnion: wu,
    shareUrl,
  };
}

/** Yönetici bildirimi verisi (kişisel veri yalnız yönetici adresine gider). */
export async function loadAdminNotice(
  db: Database,
  template: "admin.reservation_request" | "admin.offer_request" | "admin.contact_message",
  entityId: string,
  adminOrigin: string,
): Promise<{ title: string; items: [string, string][]; link: string | null } | null> {
  if (template === "admin.reservation_request") {
    const [r] = await db.select().from(reservations).where(eq(reservations.id, entityId));
    if (!r) return null;
    const stay = parseRange(r.stay);
    return {
      title: r.code,
      items: [
        ["Kod", r.code],
        ["Misafir", r.guestName],
        ["Telefon", r.phone],
        ["Giriş", stay.start],
        ["Çıkış", stay.end],
        ["Toplam (kuruş)", String(r.totalTryMinor)],
      ],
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
        ["Not", o.note ?? "-"],
      ],
      link: `${adminOrigin}/teklif-talepleri/${o.id}`,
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
    ],
    link: `${adminOrigin}/mesajlar/${m.id}`,
  };
}
