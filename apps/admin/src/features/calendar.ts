import { monthGrid } from "../lib/dates.ts";
import { addDaysIso } from "../lib/format.ts";

/* Takvim ekranının saf hesapları (T5.4): ay ızgarası, gece sınıflandırması, ay özeti. */

export interface CalBlock {
  id: string;
  kind: "reservation" | "owner" | "external";
  checkIn: string;
  checkOut: string;
  firstNight: string;
  lastNight: string;
  nights: number;
  reservationId?: string;
  code?: string;
  status?: string;
  guestName?: string;
  note?: string | null;
  source?: string | null;
  sourceName?: string | null;
  summary?: string | null;
  externalEventId?: string;
}

export type NightKind = "confirmed" | "pending" | "owner" | "external" | "free";

// Ay ızgarası ve ay kaydırma ortak tarih sisteminden (lib/dates.ts); davranış birebir aynı.
export { monthGrid, shiftMonth } from "../lib/dates.ts";

/** O geceyi kapatan bloklar (giriş ≤ gün < çıkış). */
export const blocksOn = (blocks: CalBlock[], day: string) =>
  blocks.filter((b) => b.checkIn <= day && day < b.checkOut);

/**
 * Günün çapraz bölünmesi (yalnız sınır günleri). Konaklama [giriş, çıkış): bir gün iki yarıdır —
 *   sol üst  = sabah: önceki gecenin konaklaması o sabah biter (çıkış),
 *   sağ alt  = öğleden sonra: o gecenin konaklaması o gün başlar (giriş).
 * `out` o gün çıkan, `in` o gün giren blok. İkisi de varsa gerçek devir günüdür (iki yarı da dolu).
 * Gece kesintisiz aynı blokla sürüyorsa veya gün hiç sınır değilse bölünme yok (null).
 */
export interface DaySplit {
  out: CalBlock | null;
  in: CalBlock | null;
  /** Sol üst (sabah) ve sağ alt (öğleden sonra) yarının sınıfı. */
  tl: NightKind;
  br: NightKind;
}

export function daySplit(blocks: CalBlock[], day: string): DaySplit | null {
  const prev = addDaysIso(day, -1);
  const outs = blocks.filter((b) => b.checkOut === day);
  const ins = blocks.filter((b) => b.checkIn === day);
  if (!outs.length && !ins.length) return null;
  // Gece o gün başlamayan başka bir blokla dolu ise sabah çıkışı gün ortasını boşaltmaz (bölünme yok).
  const nightCarried = blocks.some((b) => b.checkIn < day && day < b.checkOut);
  // Önceki gece o gün bitmeyen başka bir blokla dolu ise öğleden sonra girişi yeni bir sınır değildir.
  const prevCarried = blocks.some(
    (b) => b.checkIn <= prev && prev < b.checkOut && b.checkOut !== day,
  );
  const out = nightCarried ? null : (outs[0] ?? null);
  const inn = prevCarried ? null : (ins[0] ?? null);
  if (!out && !inn) return null;
  return {
    out,
    in: inn,
    tl: out ? blockKind(out) : "free",
    br: inn ? blockKind(inn) : "free",
  };
}

export function blockKind(b: CalBlock): NightKind {
  if (b.kind === "reservation") return b.status === "pending" ? "pending" : "confirmed";
  return b.kind;
}

/** Gecenin tek sınıfı (öncelik: rezervasyon > yönetici blokajı > harici > müsait). */
export function nightKind(blocks: CalBlock[], day: string): NightKind {
  const on = blocksOn(blocks, day);
  // Onay bekleyen talep takvimi kapatmaz (0020): kapatan bir kayıtla çakışırsa o gösterilir.
  const order: NightKind[] = ["confirmed", "owner", "external", "pending"];
  for (const k of order) if (on.some((b) => blockKind(b) === k)) return k;
  return "free";
}

/** Ay içindeki gecelerin dağılımı ve doluluk oranı (yalnız o ayın günleri). */
export function monthStats(blocks: CalBlock[], month: string) {
  const days = monthGrid(month).filter((d) => d.startsWith(month));
  const count: Record<NightKind, number> = {
    confirmed: 0,
    pending: 0,
    owner: 0,
    external: 0,
    free: 0,
  };
  for (const d of days) count[nightKind(blocks, d)]++;
  // Doluluk oranı yalnız kapatan geceler: onay bekleyen talep tarihi kapatmaz.
  const busy = days.length - count.free - count.pending;
  return { days: days.length, count, busy, rate: days.length ? busy / days.length : 0 };
}

/** Çubuk görünümü: bloğun bu hücrede başlayıp bittiği (hafta satırı sınırında da kesilir). */
export function segment(b: CalBlock, day: string, col: number) {
  const start = day === b.checkIn || col === 0;
  const end = addDaysIso(day, 1) === b.checkOut || col === 6;
  return { start, end };
}

/** iCal adresinden yalnız alan adı (adresteki gizli anahtarlar gösterilmez). */
export function icalHost(url: string | null) {
  if (!url) return null;
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}
