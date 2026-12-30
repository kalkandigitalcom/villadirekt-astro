import { formatDateTime, type Tone } from "../lib/format.ts";

export interface Offer {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  startDate: string | null;
  endDate: string | null;
  adults: number;
  children: number;
  travelGroup: string | null;
  budgetMin: number | null;
  budgetMax: number | null;
  budgetCurrency: string;
  regionTokens: string[];
  villaTypeTokens: string[];
  featureTokens: string[];
  note: string | null;
  /** Faz 8.5: formun gönderildiği site dili; öncesindeki kayıtlarda null. */
  locale?: string | null;
  /** Faz 8.5: KVKK aydınlatma metninin okunduğu an; öncesindeki kayıtlarda null. */
  privacyAcknowledgedAt?: string | null;
  status: "pending" | "contacted" | "closed";
  createdAt: string;
}
export interface Message {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  message: string;
  sourcePage: string | null;
  locale?: string | null;
  privacyAcknowledgedAt?: string | null;
  isRead: boolean;
  archivedAt: string | null;
  createdAt: string;
}

export const OFFER_STATUS: Record<Offer["status"], { label: string; tone: Tone }> = {
  pending: { label: "Bekliyor", tone: "warning" },
  contacted: { label: "İletişime geçildi", tone: "info" },
  closed: { label: "Kapandı", tone: "neutral" },
};

const LOCALE_LABEL: Record<string, string> = { tr: "Türkçe", en: "İngilizce", de: "Almanca" };
/** Form dili (misafire giden otomatik mail bu dilde). */
export const formLocale = (l: string | null | undefined) =>
  l ? (LOCALE_LABEL[l] ?? l.toUpperCase()) : "—";
/** KVKK aydınlatma onayı: Faz 8.5 öncesi kayıtlarda onay kaydı tutulmuyordu. */
export const privacyAck = (at: string | null | undefined) =>
  at ? `Onaylandı (${formatDateTime(at)})` : "Kayıt yok (eski form)";

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toLocaleUpperCase("tr"))
    .join("");
