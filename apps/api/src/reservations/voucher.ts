import { maskPhone, paymentState } from "@villa/domain";
import type { Database } from "@villa/db";
import { reservations } from "@villa/db/schema";
import { eq } from "drizzle-orm";
import { loadReservationView, toLocale } from "../mail/context.ts";

/**
 * VOUCHER / REZERVASYON KONTROL VERİSİ — misafirin paylaşım bağlantısıyla gördüğü ve adminin yazdırdığı özet.
 * Kimlik numarası, adres, iç notlar, komisyon ve kur ayrıntısı YOK; telefon maskeli.
 * (PDF/HTML görünümü public sitede — Faz 8; burada veri sözleşmesi.)
 */
export async function voucherData(db: Database, reservationId: string, now: Date) {
  const [r] = await db.select().from(reservations).where(eq(reservations.id, reservationId));
  if (!r) return null;
  const locale = toLocale(r.locale);
  const view = await loadReservationView(db, reservationId, {
    locale,
    withShareLink: false,
    publicSiteOrigin: null,
    now,
  });
  if (!view) return null;
  return {
    code: view.code,
    status: r.status,
    locale,
    guestName: view.guestName,
    phone: maskPhone(r.phone),
    guests: view.guests,
    villaTitle: view.villaTitle,
    checkIn: view.checkIn,
    checkOut: view.checkOut,
    nights: view.nights,
    currency: "TRY" as const,
    // Eski sistemle aynı görünürlük: iptal/ret edilmiş rezervasyonda ödeme bilgileri gösterilmez;
    // onaylıda "şimdi ödenecek" gösterilmez. Şimdi ödenecek = tam ödemede toplam, aksi halde ön ödeme.
    showPayment: r.status !== "cancelled" && r.status !== "rejected",
    totalMinor: view.totalMinor,
    prepaymentMinor:
      r.status === "pending"
        ? view.paymentPreference === "full_payment"
          ? view.totalMinor
          : view.prepaymentMinor
        : null,
    paidMinor: view.paidMinor,
    balanceMinor: Math.max(view.totalMinor - view.paidMinor, 0),
    depositMinor: view.depositMinor,
    paymentState: paymentState(view.totalMinor, view.paidMinor).state,
    paymentMethod: view.paymentMethod,
    paymentLinkUrl:
      r.status === "pending" && r.paymentLinkStatus === "sent" ? r.paymentLinkUrl : null,
  };
}
