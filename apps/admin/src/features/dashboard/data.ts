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
  ["reservation.update", "Rezervasyon düzenlendi"],
  ["reservation.delete", "Rezervasyon silindi"],
  ["reservation.expired", "Talebin süresi doldu"],
  ["reservation.expiry_extend", "Talep süresi uzatıldı"],
  ["reservation.payment_confirmed", "Ödeme onaylandı"],
  ["reservation.payment_request", "Ödeme bilgisi gönderildi"],
  ["reservation.payment_link.expire", "Ödeme bağlantısı kapatıldı"],
  ["reservation.payment_link", "Ödeme bağlantısı güncellendi"],
  ["reservation.paid_amount", "Alınan ödeme değiştirildi"],
  ["reservation.ledger.void", "Ödeme kaydı iptal edildi"],
  ["reservation.share_link.revoke", "Rezervasyon bağlantısı iptal edildi"],
  ["reservation.share_link", "Rezervasyon bağlantısı oluşturuldu"],
  ["reservation.identity_view", "Kimlik bilgisi görüntülendi"],
  ["reservation", "Rezervasyon işlemi"],
  ["villa.publish", "Villa yayına alındı"],
  ["villa.unpublish", "Villa yayından kaldırıldı"],
  ["villa.create", "Villa eklendi"],
  ["villa.update", "Villa düzenlendi"],
  ["villa.position", "Villa sırası değişti"],
  ["villa.delete", "Villa çöp kutusuna taşındı"],
  ["villa.restore", "Villa çöp kutusundan geri alındı"],
  ["villa.purge", "Villa kalıcı olarak silindi"],
  ["villa.image.added", "Villaya fotoğraf eklendi"],
  ["villa.image.deleted", "Villa fotoğrafı silindi"],
  ["villa.image.cover", "Villanın kapak fotoğrafı değişti"],
  ["villa.image.reordered", "Villa fotoğraflarının sırası değişti"],
  ["villa.image.rejected", "Villa fotoğrafı kabul edilmedi"],
  ["villa.image", "Villa fotoğrafları güncellendi"],
  ["villa.private_link.revoked", "Villanın özel bağlantısı iptal edildi"],
  ["villa.private_link", "Villaya özel bağlantı oluşturuldu"],
  ["homepage_villas", "Ana sayfa villaları değişti"],
  ["homepage_deals", "Ana sayfa fırsatları değişti"],
  ["price.create", "Fiyat eklendi"],
  ["price.overwrite", "Fiyat değiştirildi"],
  ["price.bulk", "Fiyatlar toplu girildi"],
  ["price.update", "Fiyat düzenlendi"],
  ["price.delete", "Fiyat silindi"],
  ["price.clear", "Tarih aralığının fiyatı silindi"],
  ["discount.create", "İndirim eklendi"],
  ["discount.overwrite", "İndirim değiştirildi"],
  ["discount.delete", "İndirim silindi"],
  ["discount.clear", "Tarih aralığının indirimi silindi"],
  ["calendar.source.sync", "Harici takvim eşitlendi"],
  ["calendar.source.create", "Harici takvim eklendi"],
  ["calendar.source.delete", "Harici takvim silindi"],
  ["calendar.source", "Harici takvim düzenlendi"],
  ["calendar.block.create", "Takvim kapatıldı"],
  ["calendar.block.delete", "Kapalı tarihler açıldı"],
  ["calendar.block", "Kapalı tarihler değiştirildi"],
  ["whatsapp.device.create", "WhatsApp cihazı eklendi"],
  ["whatsapp.device.delete", "WhatsApp cihazı kaldırıldı"],
  ["whatsapp.data.delete", "WhatsApp grupları ve mesajları silindi"],
  ["whatsapp.request.delete", "Yapıştırılan WhatsApp mesajı silindi"],
  ["whatsapp.group.update", "WhatsApp grubunun villası değişti"],
  ["calendar.event.deactivate", "Harici takvimdeki kayıt yok sayıldı"],
  ["calendar.event", "Harici takvimdeki kayıt yeniden açıldı"],
  ["calendar.export.delete", "Dışa verilen takvim bağlantısı kapatıldı"],
  ["calendar.export", "Dışa verilen takvim bağlantısı yenilendi"],
  ["inquiry.offer.delete", "Teklif talebi silindi"],
  ["inquiry.offer", "Teklif talebinin durumu değişti"],
  ["inquiry.message.delete", "Mesaj silindi"],
  ["inquiry.message", "Mesaj güncellendi"],
  ["owner.create", "Mülk sahibi eklendi"],
  ["owner.update", "Mülk sahibi düzenlendi"],
  ["owner.delete", "Mülk sahibi silindi"],
  ["owner.iban_viewed", "Mülk sahibinin IBAN'ı görüntülendi"],
  ["region.create", "Bölge eklendi"],
  ["region.update", "Bölge düzenlendi"],
  ["region.delete", "Bölge silindi"],
  ["region.move", "Bölge taşındı"],
  ["region.reorder", "Bölgelerin sırası değişti"],
  ...crud("villa_type", "Villa tipi", "Villa tiplerinin"),
  ...crud("feature", "Özellik", "Özelliklerin"),
  ...crud("house_rule", "Ev kuralı", "Ev kurallarının"),
  ...crud("price_inclusion", "Fiyata dahil bilgisi", "Fiyata dahillerin"),
  ...crud("distance_place", "Mesafe yeri", "Mesafe yerlerinin"),
  ...crud("page", "Sayfa", "Sayfaların"),
  ...crud("blog.category", "Blog kategorisi", "Blog kategorilerinin"),
  ...crud("blog.post", "Blog yazısı", "Blog yazılarının"),
  ...crud("faq", "Soru", "Soruların"),
  ...crud("menu", "Menü başlığı", "Menünün"),
  ["review.create", "Yorum eklendi"],
  ["review.update", "Yorum düzenlendi"],
  ["review.delete", "Yorum silindi"],
  ["review.approve", "Yorum yayına alındı"],
  ["review.unapprove", "Yorum yayından kaldırıldı"],
  ["review.feature", "Yorum öne çıkarıldı"],
  ["review.unfeature", "Yorum öne çıkanlardan alındı"],
  ["asset.upload", "Görsel yüklendi"],
  ["asset", "Görsel açıklaması değişti"],
  ["settings.images", "Site görselleri değişti"],
  ["settings.locale", "Site dilleri değişti"],
  ["settings.paid_features", "Ücretli özellikler değişti"],
  ["settings.tracking", "İzleme kodları değişti"],
  ["settings", "Ayarlar değişti"],
  ["exchange_rate.manual_removed", "Elle girilen kur kaldırıldı"],
  ["exchange_rate", "Döviz kuru elle girildi"],
  ...crud("payment_method", "Ödeme yöntemi", "Ödeme yöntemlerinin"),
  ...crud("bank_account", "Banka hesabı", "Banka hesaplarının"),
  ...crud("western_union", "Western Union bilgisi", "Western Union bilgilerinin"),
  ["shared_list.create", "Paylaşım listesi oluşturuldu"],
  ["shared_list", "Paylaşım listesi iptal edildi"],
  ["integration.ktb", "Turizm belgesi kontrol edildi"],
  ["integration", "Entegrasyon işlemi"],
  ["job.run_manual", "Otomatik iş elle başlatıldı"],
  ["mail.retry", "E-posta yeniden denendi"],
  ["auth.login.success", "Panele giriş yapıldı"],
  ["auth.login.failed", "Başarısız giriş denemesi"],
  ["auth.logout", "Panelden çıkıldı"],
  ["auth.totp.enabled", "Telefon koduyla koruma kuruldu"],
  ["auth.totp.failed", "Telefon kodu yanlış girildi"],
  ["auth.password.changed", "Şifre değiştirildi"],
  ["auth.password_reset.completed", "Şifre bağlantıyla yenilendi"],
  ["auth.password_reset", "Şifre sıfırlama istendi"],
  ["auth.invite.accepted", "Davet kabul edildi"],
  ["auth.recovery_code.used", "Yedek kodla giriş yapıldı"],
  ["auth.recovery_codes", "Yedek kodlar yenilendi"],
  ["auth.session.reuse_detected", "Şüpheli oturum kapatıldı"],
  ["auth.session.revoked", "Bir cihazdaki oturum kapatıldı"],
  ["auth", "Hesap güvenliği işlemi"],
  ["authz.user_roles.insert", "Kullanıcıya rol verildi"],
  ["authz.user_roles", "Kullanıcının rolü alındı"],
  ["authz.user_permission_overrides.delete", "Kişiye özel izin kaldırıldı"],
  ["authz.user_permission_overrides", "Kişiye özel izin değişti"],
  ["authz.role_permissions.insert", "Role izin eklendi"],
  ["authz.role_permissions", "Rolden izin çıkarıldı"],
  ["authz.roles.insert", "Rol oluşturuldu"],
  ["authz.roles.delete", "Rol silindi"],
  ["authz.roles", "Rol düzenlendi"],
  ["user.insert", "Kullanıcı eklendi"],
  ["user.update", "Kullanıcı bilgisi değişti"],
  ["user.delete", "Kullanıcı silindi"],
  ["user.invite.resent", "Davet bağlantısı yenilendi"],
  ["user.mfa_reset", "Kullanıcının telefon kodu sıfırlandı"],
  ["user.password_reset.sent", "Kullanıcıya şifre bağlantısı gönderildi"],
  ["user.sessions.revoked", "Kullanıcının oturumları kapatıldı"],
  ["user", "Kullanıcı işlemi"],
  ["cli", "Sunucuda bakım işlemi"],
];

/** Aynı kalıptaki kayıtlar: eklendi / düzenlendi / silindi / yayın / sıra / kapak. */
function crud(key: string, name: string, plural: string): [string, string][] {
  return [
    [`${key}.create`, `${name} eklendi`],
    [`${key}.update`, `${name} düzenlendi`],
    [`${key}.delete`, `${name} silindi`],
    [`${key}.publish`, `${name} yayına alındı`],
    [`${key}.unpublish`, `${name} yayından kaldırıldı`],
    [`${key}.reorder`, `${plural} sırası değişti`],
    [`${key}.cover`, `${name} fotoğrafı değişti`],
  ];
}

export type ActivityTone = "ok" | "warn" | "danger" | "info" | "neutral";

export function activity(e: AuditEvent): { label: string; tone: ActivityTone } {
  const label = ACTIONS.find(([p]) => e.action === p || e.action.startsWith(`${p}.`))?.[1];
  const tone: ActivityTone = /failed|reuse_detected|cancelled|delete|purge|void/.test(e.action)
    ? "danger"
    : /expired|rejected|unpublish|unapprove|revoke|clear|identity_view|iban_viewed/.test(e.action)
      ? "warn"
      : /confirmed|publish|approve|create|insert|request|added|upload/.test(e.action)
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
