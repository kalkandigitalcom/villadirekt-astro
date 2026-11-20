/**
 * MAIL ŞABLONLARI — tr ve en (diğer diller en'e, o da yoksa tr'ye düşer).
 *
 * Kurallar:
 * - Şablona giren HER değer HTML kaçışından geçer (`esc`); bağlantılar yalnız https/http ve kaçışlı.
 * - Tutarlar kuruştan biçimlenir (kayan nokta yok).
 * - Şablon veriyi kendisi okumaz; `context.ts` gönderim anında hazırlar.
 */
export type Locale = "tr" | "en";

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

/** 123456 → "1.234,56 TL" (tr) / "TRY 1,234.56" (en). */
export function formatTry(minor: number, locale: Locale): string {
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  const major = String(Math.trunc(abs / 100));
  const cents = String(abs % 100).padStart(2, "0");
  const groups = major.replace(/\B(?=(\d{3})+(?!\d))/g, locale === "tr" ? "." : ",");
  return locale === "tr" ? `${sign}${groups},${cents} TL` : `${sign}TRY ${groups}.${cents}`;
}

/** "2027-06-01" → "01.06.2027" (tr) / "1 Jun 2027" (en) — saat dilimi dönüşümü YOK. */
export function formatDate(iso: string, locale: Locale): string {
  const [y, m, d] = iso.split("-");
  if (locale === "tr") return `${d}.${m}.${y}`;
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
  paymentMethod: "credit_card" | "bank_transfer" | "western_union" | "cash" | null;
  paymentLinkUrl: string | null;
  expiresAt: Date | null;
  bankAccounts: { bankName: string; accountHolder: string; iban: string; currency: string }[];
  westernUnion: { recipientName: string; country: string | null; city: string | null }[];
  shareUrl: string | null;
}

export type ReservationTemplate =
  | "reservation.received"
  | "reservation.confirmed"
  | "reservation.cancelled"
  | "reservation.expired"
  | "reservation.payment_link";
export const RESERVATION_TEMPLATES: ReservationTemplate[] = [
  "reservation.received",
  "reservation.confirmed",
  "reservation.cancelled",
  "reservation.expired",
  "reservation.payment_link",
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
    prepayment: "Ön ödeme",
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
    prepayment: "Prepayment",
    remaining: "Balance (at check-in)",
    paid: "Paid",
    deposit: "Damage deposit (refundable)",
    view: "View booking",
    pay: "Pay now",
    hello: (n: string) => `Hello ${n},`,
  },
} as const;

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
  if (withPaid) items.push([t.paid, formatTry(r.paidMinor, l)]);
  else items.push([t.prepayment, formatTry(r.prepaymentMinor, l)]);
  items.push([
    t.remaining,
    formatTry(Math.max(r.totalMinor - (withPaid ? r.paidMinor : r.prepaymentMinor), 0), l),
  ]);
  if (r.depositMinor) items.push([t.deposit, formatTry(r.depositMinor, l)]);
  return rows(items);
}

function deadline(d: Date, l: Locale): string {
  // İş saat dilimi (İstanbul) ile gösterilir.
  const s = d.toLocaleString(l === "tr" ? "tr-TR" : "en-GB", {
    timeZone: "Europe/Istanbul",
    dateStyle: "medium",
    timeStyle: "short",
  });
  return l === "tr" ? `${s} (TSİ)` : `${s} (Istanbul time)`;
}

function paymentInstructions(r: ReservationView, l: Locale): { html: string; text: string } {
  const tr = l === "tr";
  if (r.paymentMethod === "bank_transfer" && r.bankAccounts.length > 0) {
    const head = tr
      ? `Ön ödemeyi aşağıdaki hesaplardan birine, açıklamaya rezervasyon kodunu (${r.code}) yazarak gönderebilirsiniz:`
      : `Please transfer the prepayment to one of the accounts below with your booking code (${r.code}) as reference:`;
    const list = r.bankAccounts.map(
      (a) => `${a.bankName} — ${a.accountHolder} — ${a.iban} (${a.currency})`,
    );
    return {
      html: para(head) + `<ul>${list.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`,
      text: [head, ...list].join("\n"),
    };
  }
  if (r.paymentMethod === "western_union" && r.westernUnion.length > 0) {
    const head = tr ? "Western Union ile ödeme bilgileri:" : "Western Union payment details:";
    const list = r.westernUnion.map((w) =>
      [w.recipientName, w.city, w.country].filter(Boolean).join(", "),
    );
    return {
      html: para(head) + `<ul>${list.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`,
      text: [head, ...list].join("\n"),
    };
  }
  const msg =
    r.paymentMethod === "credit_card"
      ? tr
        ? "Kartla ödeme bağlantınız ayrıca gönderilecektir."
        : "We will send you a secure card payment link separately."
      : tr
        ? "Ödeme bilgileri için sizinle iletişime geçeceğiz."
        : "We will contact you with payment details.";
  return { html: para(msg), text: msg };
}

export function renderReservation(
  template: ReservationTemplate,
  r: ReservationView,
  locale: Locale,
  brand: Brand,
): Rendered {
  const tr = locale === "tr";
  const t = L[locale];
  let subject: string;
  let intro: string[];
  let extra = { html: "", text: "" };
  let withPaid = false;
  let cta: [string, string] | null = r.shareUrl ? [t.view, r.shareUrl] : null;
  switch (template) {
    case "reservation.received":
      subject = tr
        ? `Rezervasyon talebiniz alındı (${r.code})`
        : `We received your booking request (${r.code})`;
      intro = [
        t.hello(r.guestName),
        tr
          ? "Rezervasyon talebiniz bize ulaştı. Ön ödeme alındığında rezervasyonunuz onaylanır."
          : "Your booking request has reached us. Your booking is confirmed once the prepayment is received.",
        ...(r.expiresAt
          ? [
              tr
                ? `Ödeme ${deadline(r.expiresAt, "tr")} tarihine kadar alınmazsa talep otomatik olarak iptal edilir ve tarihler tekrar satışa açılır.`
                : `If payment is not received by ${deadline(r.expiresAt, "en")}, the request is cancelled automatically and the dates are released.`,
            ]
          : []),
      ];
      extra = paymentInstructions(r, locale);
      break;
    case "reservation.payment_link":
      subject = tr ? `Ödeme bağlantınız (${r.code})` : `Your payment link (${r.code})`;
      intro = [
        t.hello(r.guestName),
        tr
          ? "Ön ödemeyi aşağıdaki güvenli bağlantıdan yapabilirsiniz."
          : "You can make the prepayment using the secure link below.",
      ];
      cta = r.paymentLinkUrl ? [t.pay, r.paymentLinkUrl] : cta;
      break;
    case "reservation.confirmed":
      subject = tr
        ? `Rezervasyonunuz onaylandı (${r.code})`
        : `Your booking is confirmed (${r.code})`;
      intro = [
        t.hello(r.guestName),
        tr
          ? "Ödemeniz alındı, rezervasyonunuz onaylandı. İyi tatiller dileriz."
          : "Your payment was received and your booking is confirmed. We wish you a great holiday.",
      ];
      withPaid = true;
      break;
    case "reservation.cancelled":
      subject = tr
        ? `Rezervasyonunuz iptal edildi (${r.code})`
        : `Your booking was cancelled (${r.code})`;
      intro = [
        t.hello(r.guestName),
        tr
          ? "Rezervasyonunuz iptal edildi. İade ile ilgili bilgi için bizimle iletişime geçebilirsiniz."
          : "Your booking was cancelled. Please contact us for any refund questions.",
      ];
      withPaid = true;
      cta = null;
      break;
    case "reservation.expired":
      subject = tr
        ? `Rezervasyon talebinizin süresi doldu (${r.code})`
        : `Your booking request has expired (${r.code})`;
      intro = [
        t.hello(r.guestName),
        tr
          ? "Talebiniz için süresi içinde ödeme alınmadığından talep otomatik olarak iptal edildi ve tarihler tekrar satışa açıldı. Hâlâ ilgileniyorsanız yeni bir talep oluşturabilir veya bizimle iletişime geçebilirsiniz."
          : "As no payment was received in time, your request was cancelled automatically and the dates were released. If you are still interested, please send a new request or contact us.",
      ];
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
  "admin.reservation_request" | "admin.offer_request" | "admin.contact_message";
export const ADMIN_TEMPLATES: AdminTemplate[] = [
  "admin.reservation_request",
  "admin.offer_request",
  "admin.contact_message",
];

export function renderAdmin(
  template: AdminTemplate,
  data: { title: string; items: [string, string][]; link: string | null },
  brand: Brand,
): Rendered {
  const subjects: Record<AdminTemplate, string> = {
    "admin.reservation_request": "Yeni rezervasyon talebi",
    "admin.offer_request": "Yeni teklif talebi",
    "admin.contact_message": "Yeni iletişim mesajı",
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
