/**
 * Sitedeki işlemleri izleme araçlarına bildirir. Araçları çerez bandı yönetir (components/CookieConsent): izin yoksa
 * ya da hiç araç girilmemişse bildirim kimseye gitmez. Kişisel bilgi (ad, e-posta, telefon) hiçbir zaman gönderilmez.
 */
export type TrackName =
  "reservation_request" | "offer_request" | "contact_message" | "whatsapp_click" | "phone_click";
export interface TrackDetail {
  name: TrackName;
  /** TL kuruş (rezervasyon toplamı). */
  value?: number | undefined;
  /** Dinleyen doldurur: en az bir araca iletildi. */
  sent: boolean;
}
export const TRACK_EVENT = "villa:track";

/** Bildirim iletildiyse, sayfa değişmeden isteğin yola çıkması için kısa süre bekler. */
export async function track(name: TrackName, value?: number): Promise<void> {
  const detail: TrackDetail = { name, value, sent: false };
  try {
    window.dispatchEvent(new CustomEvent(TRACK_EVENT, { detail }));
  } catch {
    /* izleme hatası misafirin işlemini durdurmaz */
  }
  if (detail.sent) await new Promise((r) => setTimeout(r, 500));
}
