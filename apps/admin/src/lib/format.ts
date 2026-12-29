/** Görüntüleme biçimleri. Tutarlar kuruştan (tam sayı), tarihler takvim günü olarak — saat dilimi kayması yok. */
export function formatMoney(minor: number | null | undefined, currency = "TRY"): string {
  if (minor === null || minor === undefined) return "—";
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor);
  const major = String(Math.trunc(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const cents = String(abs % 100).padStart(2, "0");
  const symbol = { TRY: "₺", EUR: "€", USD: "$", GBP: "£" }[currency] ?? currency;
  return `${sign}${symbol}${major},${cents}`;
}

/** Kuruş → "1234.56" (form alanı/API için). */
/** Büyük gösterimlerde kuruşsuz tutar: ₺3.900 (kuruş varsa yazılır). */
export const formatMoneyShort = (minor: number | null | undefined, currency = "TRY") =>
  formatMoney(minor, currency).replace(/,00(?=\D*$)/, "");

export const minorToAmount = (minor: number | null | undefined) =>
  minor === null || minor === undefined
    ? ""
    : `${Math.trunc(minor / 100)}.${String(Math.abs(minor) % 100).padStart(2, "0")}`;

/** Kullanıcı girişi ("1.234,56" / "1234.56" / "1234") → API tutar metni; geçersizse null. */
export function parseAmount(input: string): string | null {
  let s = input.trim().replace(/\s|₺|TL/gi, "");
  if (!s) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  // Virgülsüz binlik yazım ("10.000", "1.250.000"): üç haneli gruplar → nokta ondalık değil, binlik ayırıcı.
  // Önceden geçerli olan hiçbir değerin anlamı değişmez (eski kural yalnız 1–2 ondalık haneyi kabul ediyordu).
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  return /^\d{1,10}(\.\d{1,2})?$/.test(s) ? s : null;
}

/** Tutar metni → kuruş. */
export function amountToMinor(amount: string): number {
  const [major = "0", frac = ""] = amount.split(".");
  return Number(major) * 100 + Number(frac.padEnd(2, "0").slice(0, 2));
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}.${m}.${y}`;
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  return d.toLocaleString("tr-TR", {
    timeZone: "Europe/Istanbul",
    dateStyle: "short",
    timeStyle: "short",
  });
}

export const RESERVATION_STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: "Bekliyor", tone: "warning" },
  confirmed: { label: "Onaylı", tone: "success" },
  rejected: { label: "Reddedildi", tone: "neutral" },
  cancelled: { label: "İptal", tone: "danger" },
};

export const PAYMENT_STATE: Record<string, { label: string; tone: Tone }> = {
  unpaid: { label: "Ödenmedi", tone: "danger" },
  partial: { label: "Kısmi ödendi", tone: "warning" },
  paid: { label: "Tamamı ödendi", tone: "success" },
};

export const PAYMENT_METHOD: Record<string, string> = {
  credit_card: "Kredi kartı",
  bank_transfer: "Havale / EFT",
  western_union: "Western Union",
  paypal: "PayPal",
  cash: "Nakit",
};

export type Tone = "success" | "warning" | "danger" | "neutral" | "info";

export const todayIso = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Istanbul" });
export const addDaysIso = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** "5 dakika", "3 saat", "2 gün" */
export function waited(from: string, now = Date.now()): string {
  const ms = Math.max(0, now - Date.parse(from));
  if (ms < 3_600_000) return `${Math.max(1, Math.round(ms / 60_000))} dakika`;
  if (ms < 86_400_000) return `${Math.floor(ms / 3_600_000)} saat`;
  return `${Math.floor(ms / 86_400_000)} gün`;
}
