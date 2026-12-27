/**
 * MAIL ŞABLONLARI — misafir mailleri tr, en ve de; yönetici/kimlik mailleri tr ve en (diğer diller en'e düşer).
 *
 * Kurallar:
 * - Şablona giren HER değer HTML kaçışından geçer (`esc`); bağlantılar yalnız https/http ve kaçışlı.
 * - Tutarlar kuruştan biçimlenir (kayan nokta yok).
 * - Şablon veriyi kendisi okumaz; `context.ts` gönderim anında hazırlar.
 */
export type Locale = "tr" | "en" | "de";

export interface Rendered {
  subject: string;
  html: string;
  text: string;
}

export interface Brand {
  siteName: string;
  contactEmail: string | null;
  contactPhone: string | null;
}

export function esc(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function safeHref(url: string): string {
  return /^https?:\/\//i.test(url) ? esc(url) : "#";
}

/** 123456 → "1.234,56 TL" (tr) / "TRY 1,234.56" (en) / "1.234,56 TRY" (de). */
export function formatTry(minor: number, locale: Locale): string {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  const major = String(Math.trunc(abs / 100));
  const cents = String(abs % 100).padStart(2, "0");
  const groups = major.replace(/\B(?=(\d{3})+(?!\d))/g, locale === "en" ? "," : ".");
  if (locale === "tr") return `${sign}${groups},${cents} TL`;
  if (locale === "de") return `${sign}${groups},${cents} TRY`;
  return `${sign}TRY ${groups}.${cents}`;
}

/** Euro tutarı: 45120 → "451,20 €" (tr, de) / "€451.20" (en). */
export function formatEur(minor: number, locale: Locale): string {
  const major = String(Math.trunc(minor / 100));
  const cents = String(minor % 100).padStart(2, "0");
  const groups = major.replace(/\B(?=(\d{3})+(?!\d))/g, locale === "en" ? "," : ".");
  return locale === "en" ? `€${groups}.${cents}` : `${groups},${cents} €`;
}

/** "2027-06-01" → "01.06.2027" (tr, de) / "1 Jun 2027" (en) — saat dilimi dönüşümü YOK. */
export function formatDate(iso: string, locale: Locale): string {
  const [y, m, d] = iso.split("-");
  if (locale === "tr" || locale === "de") return `${d}.${m}.${y}`;
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  return `${Number(d)} ${months[Number(m) - 1] ?? m} ${y}`;
}

function shell(brand: Brand, locale: Locale, title: string, bodyHtml: string): string {
  const footer = [brand.contactPhone, brand.contactEmail].filter(Boolean).map(esc).join(" · ");
  return `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><title>${esc(title)}</title></head>
<body style="margin:0;padding:24px;background:#f5f5f4;font-family:Arial,Helvetica,sans-serif;color:#1c1917">
<table role="presentation" width="100%" style="max-width:600px;margin:0 auto;background:#fff;border-radius:8px">
<tr><td style="padding:24px 28px;border-bottom:1px solid #e7e5e4;font-size:18px;font-weight:bold">${esc(brand.siteName)}</td></tr>
<tr><td style="padding:24px 28px;font-size:15px;line-height:1.55">${bodyHtml}</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #e7e5e4;font-size:12px;color:#78716c">${footer}</td></tr>
</table></body></html>`;
}

function button(href: string, label: string) {
  return `<p style="margin:24px 0"><a href="${safeHref(href)}" style="background:#1c1917;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none">${esc(label)}</a></p>`;
}

function rows(items: [string, string][]): { html: string; text: string } {
  return {
    html: `<table role="presentation" style="border-collapse:collapse;margin:12px 0">${items
      .map(
        ([k, v]) =>
          `<tr><td style="padding:4px 16px 4px 0;color:#78716c">${esc(k)}</td><td style="padding:4px 0"><strong>${esc(v)}</strong></td></tr>`,
      )
      .join("")}</table>`,
    text: items.map(([k, v]) => `${k}: ${v}`).join("\n"),
  };
}

function para(...lines: string[]) {
  return lines.map((l) => `<p>${esc(l)}</p>`).join("");
}

/* ───────────── Kimlik e-postaları ───────────── */

type Person = { fullName: string };

const AUTH = {
  "auth.invite": (p: Person & { link: string }, l: Locale) =>
    l === "tr"
      ? {
          subject: "Yönetim paneline davet edildiniz",
          lines: [
            `Merhaba ${p.fullName},`,
            "Yönetim paneline erişim için hesabınızı oluşturun. Bağlantı 72 saat geçerlidir ve tek kullanımlıktır.",
          ],
          cta: ["Hesabı oluştur", p.link] as const,
        }
      : {
          subject: "You have been invited to the admin panel",
          lines: [
            `Hello ${p.fullName},`,
            "Create your account to access the admin panel. The link is valid for 72 hours and can be used once.",
          ],
          cta: ["Create account", p.link] as const,
        },
  "auth.password_reset": (p: Person & { link: string }, l: Locale) =>
    l === "tr"
      ? {
          subject: "Şifre sıfırlama",
          lines: [
            `Merhaba ${p.fullName},`,
            "Şifrenizi sıfırlamak için aşağıdaki bağlantıyı kullanın. Bu isteği siz yapmadıysanız bu e-postayı yok sayın.",
          ],
          cta: ["Şifreyi sıfırla", p.link] as const,
        }
      : {
          subject: "Password reset",
          lines: [
            `Hello ${p.fullName},`,
            "Use the link below to reset your password. If you did not request this, ignore this email.",
          ],
          cta: ["Reset password", p.link] as const,
        },
  "auth.password_reset_super_admin_denied": (p: Person, l: Locale) =>
    l === "tr"
      ? {
          subject: "Şifre sıfırlama isteği",
          lines: [
            `Merhaba ${p.fullName},`,
            "Super Admin hesapları için e-postayla şifre sıfırlama kapalıdır. Başka bir Super Admin'den yardım isteyin veya sunucu yöneticisine başvurun.",
          ],
          cta: null,
        }
      : {
          subject: "Password reset request",
          lines: [
            `Hello ${p.fullName},`,
            "Password reset by email is disabled for Super Admin accounts. Ask another Super Admin or the server administrator.",
          ],
          cta: null,
        },
  "auth.password_changed": (p: Person & { at: string }, l: Locale) =>
    l === "tr"
      ? {
          subject: "Şifreniz değiştirildi",
          lines: [
            `Merhaba ${p.fullName},`,
            "Hesabınızın şifresi değiştirildi ve tüm oturumlar kapatıldı. Bu işlemi siz yapmadıysanız hemen yöneticinize bildirin.",
          ],
          cta: null,
        }
      : {
          subject: "Your password was changed",
          lines: [
            `Hello ${p.fullName},`,
            "Your password was changed and all sessions were signed out. If this was not you, contact your administrator immediately.",
          ],
          cta: null,
        },
  "auth.mfa_reset": (p: Person, l: Locale) =>
    l === "tr"
      ? {
          subject: "İki adımlı doğrulamanız sıfırlandı",
          lines: [
            `Merhaba ${p.fullName},`,
            "Bir yönetici iki adımlı doğrulamanızı sıfırladı. Bir sonraki girişte yeniden kurmanız istenecek.",
          ],
          cta: null,
        }
      : {
          subject: "Your two-step verification was reset",
          lines: [
            `Hello ${p.fullName},`,
            "An administrator reset your two-step verification. You will be asked to set it up again at next sign-in.",
          ],
          cta: null,
        },
} as const;

export type AuthTemplate = keyof typeof AUTH;
export const AUTH_TEMPLATES = Object.keys(AUTH) as AuthTemplate[];

export function renderAuth(
  template: AuthTemplate,
  payload: unknown,
  locale: Locale,
  brand: Brand,
): Rendered {
  const p = payload as Person & { link: string; at: string };
  if (typeof p?.fullName !== "string") throw new Error("payload_invalid");
  if (
    (template === "auth.invite" || template === "auth.password_reset") &&
    typeof p.link !== "string"
  )
    throw new Error("payload_invalid");
  const t = AUTH[template](p, locale);
  const html = para(...t.lines) + (t.cta ? button(t.cta[1], t.cta[0]) : "");
  const text = [...t.lines, ...(t.cta ? [`${t.cta[0]}: ${t.cta[1]}`] : [])].join("\n\n");
  return { subject: t.subject, html: shell(brand, locale, t.subject, html), text };
}

/* ───────────── Rezervasyon e-postaları ───────────── */

export interface ReservationView {
  code: string;
  guestName: string;
  villaTitle: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  guests: number | null;
  totalMinor: number;
  prepaymentMinor: number;
  remainingMinor: number;
  paidMinor: number;
  depositMinor: number | null;
  paymentMethod: "credit_card" | "bank_transfer" | "western_union" | "cash" | "paypal" | null;
  paymentLinkUrl: string | null;
  paymentPreference: "prepayment" | "full_payment";
  bankAccounts: { bankName: string; accountHolder: string; iban: string; currency: string }[];
  westernUnion: { recipientName: string; country: string | null; city: string | null }[];
  /** PayPal adresi ve şimdi ödenecek tutarın gönderim anındaki kurla Euro karşılığı (kur yoksa null). */
  paypal: { email: string; eurMinor: number | null } | null;
  shareUrl: string | null;
}

/**
 * Rezervasyon e-postaları (eski sistemle aynı akış):
 * - received: talep alındı (public talep ve admin oluşturma)
 * - payment_link / bank_details / western_union_details / paypal_details: ödeme talebi (ödeme yöntemine göre)
 * - payment_received: "Ödemeniz alındı" (onaya geçişte, önce bu)
 * - confirmed: "Rezervasyonunuz onaylandı" (onaya geçişte, sonra bu)
 * - cancelled: ret veya iptal
 */
export type ReservationTemplate =
  | "reservation.received"
  | "reservation.confirmed"
  | "reservation.cancelled"
  | "reservation.payment_link"
  | "reservation.payment_received"
  | "reservation.bank_details"
  | "reservation.western_union_details"
  | "reservation.paypal_details";
export const RESERVATION_TEMPLATES: ReservationTemplate[] = [
  "reservation.received",
  "reservation.confirmed",
  "reservation.cancelled",
  "reservation.payment_link",
  "reservation.payment_received",
  "reservation.bank_details",
  "reservation.western_union_details",
  "reservation.paypal_details",
];

const L = {
  tr: {
    code: "Rezervasyon kodu",
    villa: "Villa",
    checkIn: "Giriş",
    checkOut: "Çıkış",
    nights: "Gece",
    guests: "Kişi",
    total: "Toplam",
    prepayment: "Şimdi ödenecek",
    remaining: "Kalan (girişte)",
    paid: "Alınan",
    deposit: "Hasar depozitosu (iade edilir)",
    view: "Rezervasyonu görüntüle",
    pay: "Ödemeyi yap",
    hello: (n: string) => `Merhaba ${n},`,
  },
  en: {
    code: "Booking code",
    villa: "Villa",
    checkIn: "Check-in",
    checkOut: "Check-out",
    nights: "Nights",
    guests: "Guests",
    total: "Total",
    prepayment: "Due now",
    remaining: "Balance (at check-in)",
    paid: "Paid",
    deposit: "Damage deposit (refundable)",
    view: "View booking",
    pay: "Pay now",
    hello: (n: string) => `Hello ${n},`,
  },
  de: {
    code: "Buchungscode",
    villa: "Villa",
    checkIn: "Anreise",
    checkOut: "Abreise",
    nights: "Nächte",
    guests: "Gäste",
    total: "Gesamt",
    prepayment: "Jetzt fällig",
    remaining: "Restbetrag (bei Anreise)",
    paid: "Bezahlt",
    deposit: "Kaution (wird erstattet)",
    view: "Buchung ansehen",
    pay: "Jetzt bezahlen",
    hello: (n: string) => `Hallo ${n},`,
  },
} as const;

/** Rezervasyon maillerinin konu ve giriş metinleri (dil başına). */
const RES_TEXT: Record<
  Locale,
  {
    subjects: Record<ReservationTemplate, (code: string) => string>;
    intros: Record<ReservationTemplate, string>;
    bankHead: (code: string) => string;
    wuHead: string;
    cardLater: string;
    paypalLater: string;
    paypalHead: (code: string) => string;
    paypalTo: string;
    paypalAmount: string;
    contactLater: string;
  }
> = {
  tr: {
    subjects: {
      "reservation.received": (c) => `Rezervasyon talebiniz alındı (${c})`,
      "reservation.payment_link": (c) => `Ödeme bağlantınız (${c})`,
      "reservation.confirmed": (c) => `Rezervasyonunuz onaylandı (${c})`,
      "reservation.payment_received": (c) => `Ödemeniz alındı (${c})`,
      "reservation.bank_details": (c) => `Havale / EFT ödeme bilgileri (${c})`,
      "reservation.western_union_details": (c) => `Western Union ödeme bilgileri (${c})`,
      "reservation.paypal_details": (c) => `PayPal ödeme bilgileri (${c})`,
      "reservation.cancelled": (c) => `Rezervasyonunuz iptal edildi (${c})`,
    },
    intros: {
      "reservation.received":
        "Rezervasyon talebiniz bize ulaştı. Ön ödeme alındığında rezervasyonunuz onaylanır.",
      "reservation.payment_link": "Ön ödemeyi aşağıdaki güvenli bağlantıdan yapabilirsiniz.",
      "reservation.confirmed": "Rezervasyonunuz onaylandı. İyi tatiller dileriz.",
      "reservation.payment_received": "Ödemeniz alındı. Teşekkür ederiz.",
      "reservation.bank_details": "Ödemenizi aşağıdaki bilgilerle yapabilirsiniz.",
      "reservation.western_union_details": "Ödemenizi aşağıdaki bilgilerle yapabilirsiniz.",
      "reservation.paypal_details": "Ödemenizi PayPal ile yapabilirsiniz.",
      "reservation.cancelled":
        "Rezervasyonunuz iptal edildi. İade ile ilgili bilgi için bizimle iletişime geçebilirsiniz.",
    },
    bankHead: (c) =>
      `Ön ödemeyi aşağıdaki hesaplardan birine, açıklamaya rezervasyon kodunu (${c}) yazarak gönderebilirsiniz:`,
    wuHead: "Western Union ile ödeme bilgileri:",
    paypalLater: "PayPal ödeme bilgileri ayrıca gönderilecektir.",
    paypalHead: (c) =>
      `PayPal uygulamasında "Gönder"e girip aşağıdaki adrese ödeme yapın; açıklamaya rezervasyon kodunuzu (${c}) yazın:`,
    paypalTo: "PayPal adresi",
    paypalAmount: "Gönderilecek tutar",
    cardLater: "Kartla ödeme bağlantınız ayrıca gönderilecektir.",
    contactLater: "Ödeme bilgileri için sizinle iletişime geçeceğiz.",
  },
  en: {
    subjects: {
      "reservation.received": (c) => `We received your booking request (${c})`,
      "reservation.payment_link": (c) => `Your payment link (${c})`,
      "reservation.confirmed": (c) => `Your booking is confirmed (${c})`,
      "reservation.payment_received": (c) => `Your payment was received (${c})`,
      "reservation.bank_details": (c) => `Bank transfer details (${c})`,
      "reservation.western_union_details": (c) => `Western Union payment details (${c})`,
      "reservation.paypal_details": (c) => `PayPal payment details (${c})`,
      "reservation.cancelled": (c) => `Your booking was cancelled (${c})`,
    },
    intros: {
      "reservation.received":
        "Your booking request has reached us. Your booking is confirmed once the prepayment is received.",
      "reservation.payment_link": "You can make the prepayment using the secure link below.",
      "reservation.confirmed": "Your booking is confirmed. We wish you a great holiday.",
      "reservation.payment_received": "Your payment was received. Thank you.",
      "reservation.bank_details": "You can make your payment with the details below.",
      "reservation.western_union_details": "You can make your payment with the details below.",
      "reservation.paypal_details": "You can make your payment with PayPal.",
      "reservation.cancelled":
        "Your booking was cancelled. Please contact us for any refund questions.",
    },
    bankHead: (c) =>
      `Please transfer the prepayment to one of the accounts below with your booking code (${c}) as reference:`,
    wuHead: "Western Union payment details:",
    paypalLater: "We will send you the PayPal payment details separately.",
    paypalHead: (c) =>
      `In PayPal, choose "Send" and pay to the address below, adding your booking code (${c}) as a note:`,
    paypalTo: "PayPal address",
    paypalAmount: "Amount to send",
    cardLater: "We will send you a secure card payment link separately.",
    contactLater: "We will contact you with payment details.",
  },
  de: {
    subjects: {
      "reservation.received": (c) => `Ihre Buchungsanfrage ist eingegangen (${c})`,
      "reservation.payment_link": (c) => `Ihr Zahlungslink (${c})`,
      "reservation.confirmed": (c) => `Ihre Buchung ist bestätigt (${c})`,
      "reservation.payment_received": (c) => `Ihre Zahlung ist eingegangen (${c})`,
      "reservation.bank_details": (c) => `Bankverbindung für Ihre Überweisung (${c})`,
      "reservation.western_union_details": (c) => `Zahlungsdaten für Western Union (${c})`,
      "reservation.paypal_details": (c) => `Zahlungsdaten für PayPal (${c})`,
      "reservation.cancelled": (c) => `Ihre Buchung wurde storniert (${c})`,
    },
    intros: {
      "reservation.received":
        "Ihre Buchungsanfrage ist bei uns eingegangen. Ihre Buchung wird bestätigt, sobald die Anzahlung eingegangen ist.",
      "reservation.payment_link":
        "Sie können die Anzahlung über den folgenden sicheren Link leisten.",
      "reservation.confirmed":
        "Ihre Buchung ist bestätigt. Wir wünschen Ihnen einen schönen Urlaub.",
      "reservation.payment_received": "Ihre Zahlung ist eingegangen. Vielen Dank.",
      "reservation.bank_details": "Sie können Ihre Zahlung mit den folgenden Angaben leisten.",
      "reservation.western_union_details":
        "Sie können Ihre Zahlung mit den folgenden Angaben leisten.",
      "reservation.paypal_details": "Sie können Ihre Zahlung mit PayPal leisten.",
      "reservation.cancelled":
        "Ihre Buchung wurde storniert. Bei Fragen zur Erstattung kontaktieren Sie uns bitte.",
    },
    bankHead: (c) =>
      `Bitte überweisen Sie die Anzahlung auf eines der folgenden Konten und geben Sie Ihren Buchungscode (${c}) als Verwendungszweck an:`,
    wuHead: "Zahlungsdaten für Western Union:",
    paypalLater: "Die PayPal-Zahlungsdaten senden wir Ihnen separat.",
    paypalHead: (c) =>
      `Wählen Sie in PayPal „Senden“ und zahlen Sie an die folgende Adresse; geben Sie Ihren Buchungscode (${c}) als Mitteilung an:`,
    paypalTo: "PayPal-Adresse",
    paypalAmount: "Zu sendender Betrag",
    cardLater: "Den sicheren Link zur Kartenzahlung senden wir Ihnen separat.",
    contactLater: "Wir kontaktieren Sie mit den Zahlungsdetails.",
  },
};

function summary(r: ReservationView, l: Locale, withPaid: boolean) {
  const t = L[l];
  const items: [string, string][] = [
    [t.code, r.code],
    [t.villa, r.villaTitle],
    [t.checkIn, formatDate(r.checkIn, l)],
    [t.checkOut, formatDate(r.checkOut, l)],
    [t.nights, String(r.nights)],
  ];
  if (r.guests) items.push([t.guests, String(r.guests)]);
  items.push([t.total, formatTry(r.totalMinor, l)]);
  // Eski sistemle aynı: ödeme öncesi "şimdi ödenecek" (tam ödemede toplam), ödeme sonrası "alınan".
  const payNow = r.paymentPreference === "full_payment" ? r.totalMinor : r.prepaymentMinor;
  if (withPaid) items.push([t.paid, formatTry(r.paidMinor, l)]);
  else items.push([t.prepayment, formatTry(payNow, l)]);
  items.push([
    t.remaining,
    formatTry(Math.max(r.totalMinor - (withPaid ? r.paidMinor : payNow), 0), l),
  ]);
  if (r.depositMinor) items.push([t.deposit, formatTry(r.depositMinor, l)]);
  return rows(items);
}

function paymentInstructions(r: ReservationView, l: Locale): { html: string; text: string } {
  const x = RES_TEXT[l];
  if (r.paymentMethod === "bank_transfer" && r.bankAccounts.length > 0) {
    const head = x.bankHead(r.code);
    const list = r.bankAccounts.map(
      (a) => `${a.bankName} — ${a.accountHolder} — ${a.iban} (${a.currency})`,
    );
    return {
      html: para(head) + `<ul>${list.map((y) => `<li>${esc(y)}</li>`).join("")}</ul>`,
      text: [head, ...list].join("\n"),
    };
  }
  if (r.paymentMethod === "western_union" && r.westernUnion.length > 0) {
    const head = x.wuHead;
    const list = r.westernUnion.map((w) =>
      [w.recipientName, w.city, w.country].filter(Boolean).join(", "),
    );
    return {
      html: para(head) + `<ul>${list.map((y) => `<li>${esc(y)}</li>`).join("")}</ul>`,
      text: [head, ...list].join("\n"),
    };
  }
  const msg =
    r.paymentMethod === "credit_card"
      ? x.cardLater
      : r.paymentMethod === "paypal"
        ? x.paypalLater
        : x.contactLater;
  return { html: para(msg), text: msg };
}

/** PayPal ödeme talebi: adres, Euro tutarı (PayPal TL göndermez) ve açıklamaya yazılacak kod. */
function paypalInstructions(r: ReservationView, l: Locale): { html: string; text: string } {
  const x = RES_TEXT[l];
  if (!r.paypal) return { html: para(x.contactLater), text: x.contactLater };
  const items: [string, string][] = [[x.paypalTo, r.paypal.email]];
  if (r.paypal.eurMinor !== null) items.push([x.paypalAmount, formatEur(r.paypal.eurMinor, l)]);
  const head = x.paypalHead(r.code);
  const list = rows(items);
  return { html: para(head) + list.html, text: `${head}\n${list.text}` };
}

export function renderReservation(
  template: ReservationTemplate,
  r: ReservationView,
  locale: Locale,
  brand: Brand,
): Rendered {
  const t = L[locale];
  const x = RES_TEXT[locale];
  const subject = x.subjects[template](r.code);
  const intro = [t.hello(r.guestName), x.intros[template]];
  let extra = { html: "", text: "" };
  let withPaid = false;
  let cta: [string, string] | null = r.shareUrl ? [t.view, r.shareUrl] : null;
  switch (template) {
    case "reservation.received":
    case "reservation.bank_details":
    case "reservation.western_union_details":
      extra = paymentInstructions(r, locale);
      break;
    case "reservation.paypal_details":
      extra = paypalInstructions(r, locale);
      break;
    case "reservation.payment_link":
      cta = r.paymentLinkUrl ? [t.pay, r.paymentLinkUrl] : cta;
      break;
    case "reservation.confirmed":
    case "reservation.payment_received":
      withPaid = true;
      break;
    case "reservation.cancelled":
      withPaid = true;
      cta = null;
      break;
  }
  const s = summary(r, locale, withPaid);
  const html = para(...intro) + s.html + extra.html + (cta ? button(cta[1], cta[0]) : "");
  const text = [...intro, s.text, extra.text, ...(cta ? [`${cta[0]}: ${cta[1]}`] : [])]
    .filter(Boolean)
    .join("\n\n");
  return { subject, html: shell(brand, locale, subject, html), text };
}

/* ───────────── Yönetici bildirimleri (yalnız tr) ───────────── */

export type AdminTemplate =
  | "admin.reservation_request"
  | "admin.payment_received"
  | "admin.reservation_confirmed"
  | "admin.offer_request"
  | "admin.contact_message"
  | "admin.review_pending";
export const ADMIN_TEMPLATES: AdminTemplate[] = [
  "admin.reservation_request",
  "admin.payment_received",
  "admin.reservation_confirmed",
  "admin.offer_request",
  "admin.contact_message",
  "admin.review_pending",
];

export function renderAdmin(
  template: AdminTemplate,
  data: { title: string; items: [string, string][]; link: string | null },
  brand: Brand,
): Rendered {
  const subjects: Record<AdminTemplate, string> = {
    "admin.reservation_request": "Yeni rezervasyon talebi",
    "admin.payment_received": "Ödemeyi onayladınız",
    "admin.reservation_confirmed": "Rezervasyon onaylandı",
    "admin.offer_request": "Yeni teklif talebi",
    "admin.contact_message": "Yeni iletişim mesajı",
    "admin.review_pending": "Onay bekleyen misafir yorumu",
  };
  const subject = `${subjects[template]}: ${data.title}`;
  const r = rows(data.items);
  const html = r.html + (data.link ? button(data.link, "Panelde aç") : "");
  return {
    subject,
    html: shell(brand, "tr", subject, html),
    text: [r.text, data.link ?? ""].filter(Boolean).join("\n\n"),
  };
}

/* ───────────── Misafire "talebiniz alındı" (Faz 8.5; tr/en/de) ───────────── */

export type GuestInquiryTemplate = "guest.offer_received" | "guest.contact_received";
export const GUEST_INQUIRY_TEMPLATES: GuestInquiryTemplate[] = [
  "guest.offer_received",
  "guest.contact_received",
];

/**
 * Misafirin kendi gönderdiği bilgilerin özeti (gönderim anında veritabanından okunur; kuyruk yükünde kişisel veri
 * tutulmaz). Yönetim notları, durum ve iç bağlantılar misafire GİTMEZ.
 */
export interface GuestInquiryView {
  fullName: string;
  items: [string, string][];
  /** İletişim mesajının kendisi (yalnız iletişim maili; düz metin, kaçışlı). */
  message: string | null;
}

const GUEST_TEXT = {
  tr: {
    offerSubject: "Teklif talebiniz alındı",
    contactSubject: "Mesajınız alındı",
    hello: (n: string) => `Merhaba ${n},`,
    offerBody:
      "Teklif talebiniz bize ulaştı. Ölçütlerinize uygun villaları inceleyip en kısa sürede size dönüş yapacağız.",
    contactBody: "Mesajınız bize ulaştı. En kısa sürede size dönüş yapacağız.",
    summary: "Gönderdiğiniz bilgiler:",
    yourMessage: "Mesajınız:",
    noReply:
      "Bu e-posta otomatik gönderilmiştir. Bilgilerinizde düzeltme gerekiyorsa bize iletişim bilgilerimizden ulaşabilirsiniz.",
  },
  en: {
    offerSubject: "We have received your request",
    contactSubject: "We have received your message",
    hello: (n: string) => `Hello ${n},`,
    offerBody:
      "Thank you for your request. We will review villas matching your criteria and get back to you shortly.",
    contactBody: "Thank you for your message. We will get back to you shortly.",
    summary: "The details you sent:",
    yourMessage: "Your message:",
    noReply:
      "This is an automated email. If any of your details need correcting, please contact us using the details below.",
  },
  de: {
    offerSubject: "Ihre Anfrage ist eingegangen",
    contactSubject: "Ihre Nachricht ist eingegangen",
    hello: (n: string) => `Hallo ${n},`,
    offerBody:
      "Vielen Dank für Ihre Anfrage. Wir prüfen passende Villen und melden uns in Kürze bei Ihnen.",
    contactBody: "Vielen Dank für Ihre Nachricht. Wir melden uns in Kürze bei Ihnen.",
    summary: "Ihre Angaben:",
    yourMessage: "Ihre Nachricht:",
    noReply:
      "Diese E-Mail wurde automatisch versendet. Falls Angaben korrigiert werden müssen, kontaktieren Sie uns bitte über die unten stehenden Kontaktdaten.",
  },
} as const;

export function renderGuestInquiry(
  template: GuestInquiryTemplate,
  view: GuestInquiryView,
  locale: Locale,
  brand: Brand,
): Rendered {
  const t = GUEST_TEXT[locale];
  const offer = template === "guest.offer_received";
  const subject = `${offer ? t.offerSubject : t.contactSubject} — ${brand.siteName}`;
  const r = rows(view.items);
  const msg = view.message
    ? `<p style="margin:16px 0 4px;color:#78716c">${esc(t.yourMessage)}</p><blockquote style="margin:0;padding:8px 12px;border-left:3px solid #e7e5e4;white-space:pre-wrap">${esc(view.message)}</blockquote>`
    : "";
  const html =
    para(t.hello(view.fullName), offer ? t.offerBody : t.contactBody) +
    (view.items.length
      ? `<p style="margin:16px 0 0;color:#78716c">${esc(t.summary)}</p>${r.html}`
      : "") +
    msg +
    `<p style="margin-top:20px;font-size:13px;color:#78716c">${esc(t.noReply)}</p>`;
  const text = [
    t.hello(view.fullName),
    offer ? t.offerBody : t.contactBody,
    view.items.length ? `${t.summary}\n${r.text}` : "",
    view.message ? `${t.yourMessage}\n${view.message}` : "",
    t.noReply,
  ]
    .filter(Boolean)
    .join("\n\n");
  return { subject, html: shell(brand, locale, subject, html), text };
}
