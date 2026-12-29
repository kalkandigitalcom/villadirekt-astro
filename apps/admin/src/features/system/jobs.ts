type Doc = Record<string, unknown>;
export interface JobRow {
  name: string;
  description: string;
  schedule: string;
  lastRun: {
    status: string;
    started_at: string;
    finished_at: string | null;
    error: string | null;
    summary: unknown;
  } | null;
}
const n = (s: Doc, k: string) => (typeof s[k] === "number" ? s[k] : 0);
const len = (s: Doc, k: string) => (Array.isArray(s[k]) ? s[k].length : 0);

interface JobInfo {
  title: string;
  what: string;
  /** Türkiye saatiyle (sunucudaki zamanlama UTC'dir). */
  when: string;
  /** Bu kadar saattir çalışmadıysa zamanlama bozulmuştur. */
  maxAge: number;
  result: (s: Doc) => string;
}
const INFO: Record<string, JobInfo> = {
  "ical-sync": {
    title: "Harici takvimler",
    what: "Airbnb, Booking gibi sitelerdeki doluluğu alır.",
    when: "2 saatte bir",
    maxAge: 6,
    result: (s) =>
      n(s, "sources") === 0
        ? "Eklenmiş harici takvim yok."
        : len(s, "failed")
          ? `${n(s, "succeeded")} takvim alındı, ${len(s, "failed")} takvim alınamadı.`
          : `${n(s, "succeeded")} takvim alındı.`,
  },
  "tcmb-rates": {
    title: "Döviz kurları",
    what: "Merkez Bankası'ndan günün kurlarını alır.",
    when: "Her gün 09.15 ve 16.15",
    maxAge: 30,
    result: (s) =>
      len(s, "changed") ? `${len(s, "changed")} kur güncellendi.` : "Kurlar zaten günceldi.",
  },
  "short-gaps": {
    title: "Kısa süreli tarihler",
    what: "Rezervasyonlar arasında kalan kısa boşlukları bulur, sitede gösterir.",
    when: "2 saatte bir",
    maxAge: 6,
    result: (s) => `${n(s, "villas")} villada ${n(s, "gaps")} boşluk bulundu.`,
  },
  "ktb-license-check": {
    title: "Turizm belgeleri",
    what: "Villaların belgelerini bakanlık kaydından kontrol eder.",
    when: "Her pazartesi 05.30",
    maxAge: 24 * 8,
    result: (s) => `${n(s, "processed")} villa kontrol edildi.`,
  },
  "mail-send": {
    title: "E-posta gönderimi",
    what: "Sıradaki e-postaları gönderir.",
    when: "5 dakikada bir",
    maxAge: 2,
    result: (s) =>
      n(s, "failedPermanently")
        ? `${n(s, "sent")} e-posta gitti, ${n(s, "failedPermanently")} gönderilemedi.`
        : n(s, "sent")
          ? `${n(s, "sent")} e-posta gitti.`
          : "Gönderilecek e-posta yoktu.",
  },
  cleanup: {
    title: "Eski kayıt temizliği",
    what: "Saklama süresi dolan oturum, e-posta ve kullanılmayan görselleri siler.",
    when: "Her gün 04.40",
    maxAge: 30,
    result: (s) => {
      const sum = Object.entries(s).reduce(
        (t, [k, v]) => t + (typeof v === "number" && k !== "storagePending" ? v : 0),
        0,
      );
      return sum ? `${sum} eski kayıt silindi.` : "Silinecek eski kayıt yoktu.";
    },
  },
};
export const jobInfo = (j: JobRow): Omit<JobInfo, "result"> =>
  INFO[j.name] ?? { title: j.description, what: "", when: "", maxAge: Infinity };

/** Hata kodunun ne anlama geldiği ve yapılacak iş. */
export function jobError(code: string | null): string {
  const c = (code ?? "").toLowerCase();
  if (c.startsWith("tcmb_deviation"))
    return "Yeni kur eskisinden çok farklı geldi, güvenlik için değiştirilmedi. Doğruysa Ayarlar'dan elle girin.";
  if (/timeout|timed/.test(c))
    return "Karşı taraf zamanında yanıt vermedi. Genelde kendiliğinden düzelir.";
  if (/network|econn|enotfound|dns|fetch/.test(c))
    return "Karşı tarafa ulaşılamadı. Genelde kendiliğinden düzelir.";
  if (/^http_/.test(c)) return "Karşı taraf isteği geri çevirdi.";
  return "Beklenmeyen bir hata oldu. Yeniden çalıştırın, sürerse destek isteyin.";
}

export type JobState = "ok" | "failed" | "late" | "never" | "running";
export function jobState(j: JobRow, now = Date.now()): JobState {
  const r = j.lastRun;
  if (!r) return "never";
  const age = (now - Date.parse(r.started_at)) / 3_600_000;
  if (r.status === "failed") return "failed";
  if (r.status === "running" && age < 1) return "running";
  return age > jobInfo(j).maxAge ? "late" : "ok";
}
export function jobResult(j: JobRow): string | null {
  const s = j.lastRun?.summary;
  const info = INFO[j.name];
  return info && s && typeof s === "object" ? info.result(s as Doc) : null;
}

const TEMPLATE: Record<string, string> = {
  "auth.invite": "Panel daveti",
  "auth.password_reset": "Şifre sıfırlama",
  "auth.password_reset_super_admin_denied": "Şifre sıfırlama uyarısı",
  "auth.password_changed": "Şifre değişti bilgisi",
  "auth.mfa_reset": "Telefon kodu sıfırlandı bilgisi",
  "guest.contact_received": "Mesajınızı aldık bilgisi",
  "guest.offer_received": "Teklif talebi alındı",
  "reservation.received": "Rezervasyon talebi alındı",
  "reservation.payment_link": "Ödeme bağlantısı",
  "reservation.confirmed": "Rezervasyon onayı",
  "reservation.payment_received": "Ödeme alındı",
  "reservation.bank_details": "Havale bilgileri",
  "reservation.western_union_details": "Western Union bilgileri",
  "reservation.paypal_details": "PayPal bilgileri",
  "reservation.cancelled": "Rezervasyon iptali",
};
export const mailName = (t: string) =>
  TEMPLATE[t] ?? (t.startsWith("admin.") ? "Size gelen bildirim" : "E-posta");

export function mailError(code: string | null): string {
  const c = code ?? "";
  if (/^http_(401|403)$/.test(c)) return "Gönderici hesabı reddetti (anahtar veya alan adı onayı).";
  if (/^http_4/.test(c) && c !== "http_429") return "Adres geçersiz veya kabul edilmedi.";
  if (/^http_|429/.test(c)) return "Gönderici o an yoğundu.";
  if (/timeout|network/i.test(c)) return "Göndericiye ulaşılamadı.";
  if (/payload|render/.test(c)) return "E-postanın içeriği hazırlanamadı.";
  return "Gönderilemedi.";
}
