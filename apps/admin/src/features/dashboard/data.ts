import { addDaysIso } from "../../lib/format.ts";
import type { AuditEvent, Dashboard, StayRow } from "./types.ts";

/*
 * Panelin saf hesapları (test edilebilir). Tüm girdiler mevcut API yanıtlarıdır; burada yeni veri
 * üretilmez, yalnız gösterim için gruplanır/özetlenir.
 */

const MONTHS = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const MONTHS_LONG = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
];
const DAYS = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];

const dayMs = 86_400_000;
const utc = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
export const daysBetween = (a: string, b: string) => Math.round((utc(b) - utc(a)) / dayMs);

/** "Cumartesi, 21 Kasım 2026" — takvim günü, saat dilimi kayması yok. */
export function longDate(iso: string) {
  const d = new Date(utc(iso));
  return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS_LONG[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "21 Kas" */
export function shortDate(iso: string) {
  const d = new Date(utc(iso));
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** İstanbul saatine göre selamlama. */
export function greeting(now: Date = new Date()) {
  const h = Number(
    now.toLocaleString("en-GB", { timeZone: "Europe/Istanbul", hour: "2-digit", hour12: false }),
  );
  if (h >= 5 && h < 12) return "Günaydın";
  if (h >= 12 && h < 18) return "İyi günler";
  return "İyi akşamlar";
}

export const firstName = (full: string | undefined) => full?.trim().split(/\s+/)[0] ?? "";

/** Bugünün özeti tek cümlede (yalnız görülebilen bölümlerden). */
export function daySummary(d: Dashboard): string {
  const parts: string[] = [];
  const r = d.reservations;
  if (r) {
    if (r.arrivalsToday || r.departuresToday)
      parts.push(`bugün ${r.arrivalsToday} giriş ve ${r.departuresToday} çıkış var`);
    else parts.push("bugün planlı giriş veya çıkış yok");
    if (r.pending) parts.push(`${r.pending} rezervasyon talebi onay bekliyor`);
  }
  if (d.inquiries?.pendingOffers) parts.push(`${d.inquiries.pendingOffers} yeni teklif talebi var`);
  if (d.system && (d.system.jobsFailing || d.system.mailFailedPermanently))
    parts.push("sistemde dikkat gerektiren kayıtlar var");
  if (!parts.length) return "Panel hazır. Yetkiniz olan bölümler aşağıda listelenir.";
  const s = parts.join("; ");
  return `${s.charAt(0).toLocaleUpperCase("tr")}${s.slice(1)}.`;
}

export interface Movement {
  kind: "arrival" | "departure";
  date: string;
  stay: StayRow;
}

/** Önümüzdeki `days` gün içindeki onaylı girişler ve çıkışlar, tarihe göre sıralı. */
export function upcomingMovements(rows: StayRow[], today: string, days = 14) {
  const end = addDaysIso(today, days);
  const inWindow = (iso: string) => iso >= today && iso < end;
  const ok = rows.filter((r) => r.status === "confirmed");
  const byDate = (a: Movement, b: Movement) =>
    a.date.localeCompare(b.date) || a.stay.code.localeCompare(b.stay.code);
  return {
    arrivals: ok
      .filter((r) => inWindow(r.checkIn))
      .map((stay): Movement => ({ kind: "arrival", date: stay.checkIn, stay }))
      .sort(byDate),
    departures: ok
      .filter((r) => inWindow(r.checkOut))
      .map((stay): Movement => ({ kind: "departure", date: stay.checkOut, stay }))
      .sort(byDate),
  };
}

/** "Bugün", "Yarın", "3 gün sonra" */
export function relativeDay(iso: string, today: string) {
  const n = daysBetween(today, iso);
  if (n === 0) return "Bugün";
  if (n === 1) return "Yarın";
  return `${n} gün sonra`;
}

/**
 * Önümüzdeki 30 günde dolu gece (onaylı rezervasyonlar) ve yaklaşık doluluk oranı:
 * dolu gece / (yayındaki villa × 30). Sahip blokları ve harici takvimler dahil değildir.
 */
export function occupancy(rows: StayRow[], today: string, publishedVillas: number | null) {
  const days = 30;
  const end = addDaysIso(today, days);
  let nights = 0;
  for (const r of rows) {
    if (r.status !== "confirmed") continue;
    const s = r.checkIn > today ? r.checkIn : today;
    const e = r.checkOut < end ? r.checkOut : end;
    nights += Math.max(0, daysBetween(s, e));
  }
  const capacity = publishedVillas ? publishedVillas * days : 0;
  return {
    nights,
    days,
    capacity,
    rate: capacity ? Math.min(1, nights / capacity) : null,
  };
}

/** Bugünden başlayan her gece için dolu villa sayısı (onaylı rezervasyonlar; aynı villa bir kez sayılır). */
export function nightlyVillas(rows: StayRow[], today: string, days = 30): number[] {
  const sets = Array.from({ length: days }, () => new Set<string>());
  for (const r of rows) {
    if (r.status !== "confirmed") continue;
    const a = Math.max(0, daysBetween(today, r.checkIn));
    const b = Math.min(days, daysBetween(today, r.checkOut));
    for (let i = a; i < b; i++) sets[i]?.add(r.villaId);
  }
  return sets.map((s) => s.size);
}

/** Gece kuleleri: en çok 8 kat; villa daha çoksa bir pencere birden çok villadır. */
export function towers(nightly: number[]) {
  const max = Math.max(0, ...nightly);
  const perWindow = Math.max(1, Math.ceil(max / 8));
  return {
    perWindow,
    floors: Math.max(4, Math.ceil(max / perWindow)),
    lit: nightly.map((n) => Math.ceil(n / perWindow)),
  };
}

/* ── Denetim kaydı → okunur etkinlik ── */
const ACTIONS: [prefix: string, label: string][] = [
  ["reservation.status.confirmed", "Rezervasyon onaylandı"],
  ["reservation.status.cancelled", "Rezervasyon iptal edildi"],
  ["reservation.status.rejected", "Rezervasyon reddedildi"],
  ["reservation.status", "Rezervasyon durumu değişti"],
  ["reservation.request", "Yeni rezervasyon talebi"],
  ["reservation.create", "Rezervasyon oluşturuldu"],
  ["reservation.update", "Rezervasyon güncellendi"],
  ["reservation.expired", "Talebin süresi doldu"],
  ["reservation.expiry_extend", "Talep süresi uzatıldı"],
  ["reservation.payment_confirmed", "Ödeme onaylandı"],
  ["reservation.payment_link", "Ödeme bağlantısı güncellendi"],
  ["reservation.ledger.void", "Ödeme kaydı iptal edildi"],
  ["reservation.share_link", "Paylaşım bağlantısı güncellendi"],
  ["reservation.identity_view", "Kimlik bilgisi görüntülendi"],
  ["reservation", "Rezervasyon işlemi"],
  ["villa.publish", "Villa yayına alındı"],
  ["villa.unpublish", "Villa yayından kaldırıldı"],
  ["villa.create", "Villa oluşturuldu"],
  ["villa.update", "Villa güncellendi"],
  ["villa.position", "Villa sırası değişti"],
  ["villa.delete", "Villa silindi"],
  ["villa.restore", "Villa geri yüklendi"],
  ["villa.image", "Villa görselleri güncellendi"],
  ["villa.private_link", "Villa özel bağlantısı güncellendi"],
  ["price", "Fiyatlar güncellendi"],
  ["discount", "İndirimler güncellendi"],
  ["calendar.source.sync", "Harici takvim eşitlendi"],
  ["calendar.source", "Harici takvim ayarı değişti"],
  ["calendar.block", "Takvim kapatması güncellendi"],
  ["inquiry.offer", "Teklif talebi güncellendi"],
  ["inquiry.message", "Mesaj güncellendi"],
  ["owner", "Mülk sahibi kaydı güncellendi"],
  ["region", "Bölgeler güncellendi"],
  ["page", "Sayfa güncellendi"],
  ["blog", "Blog içeriği güncellendi"],
  ["menu", "Menü güncellendi"],
  ["asset", "Medya dosyası güncellendi"],
  ["settings", "Ayarlar güncellendi"],
  ["exchange_rate", "Döviz kuru güncellendi"],
  ["payment_method", "Ödeme yöntemi güncellendi"],
  ["bank_account", "Banka hesabı güncellendi"],
  ["western_union", "Western Union bilgisi güncellendi"],
  ["shared_list", "Paylaşım listesi güncellendi"],
  ["integration", "Entegrasyon işlemi"],
  ["job.run_manual", "Görev elle çalıştırıldı"],
  ["mail.retry", "E-posta yeniden denendi"],
  ["auth.login.success", "Oturum açıldı"],
  ["auth.login.failed", "Başarısız giriş denemesi"],
  ["auth.logout", "Oturum kapatıldı"],
  ["auth.totp.failed", "Hatalı doğrulama kodu"],
  ["auth.session.reuse_detected", "Oturum yeniden kullanımı engellendi"],
  ["auth", "Hesap güvenliği işlemi"],
  ["user", "Kullanıcı işlemi"],
  ["cli", "Komut satırı işlemi"],
];

export type ActivityTone = "ok" | "warn" | "danger" | "info" | "neutral";

export function activity(e: AuditEvent): { label: string; tone: ActivityTone } {
  const label = ACTIONS.find(([p]) => e.action === p || e.action.startsWith(`${p}.`))?.[1];
  const tone: ActivityTone = /failed|reuse_detected|cancelled|delete|void/.test(e.action)
    ? "danger"
    : /expired|rejected|unpublish|identity_view/.test(e.action)
      ? "warn"
      : /confirmed|publish|create|request/.test(e.action)
        ? "ok"
        : e.action.startsWith("auth.")
          ? "neutral"
          : "info";
  return { label: label ?? e.action, tone };
}

/** "az önce", "5 dk önce", "3 sa önce", "dün", "4 gün önce" */
export function timeAgo(iso: string, now: Date = new Date()) {
  const s = Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 1000));
  if (s < 60) return "az önce";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} dk önce`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} sa önce`;
  const d = Math.round(h / 24);
  return d === 1 ? "dün" : `${d} gün önce`;
}
