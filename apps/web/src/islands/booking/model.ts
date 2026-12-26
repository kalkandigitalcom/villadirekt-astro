import {
  addDays,
  addMonths,
  calendarDate,
  checkOutOptions,
  compareDates,
  containsNight,
  dateRange,
  isCheckInDay,
  isNightClosed,
  parseCalendarDate,
  startOfMonth,
  type Block,
  type CalendarDate,
  type DateRange,
  type StayCalendar,
  type StayCheck,
  type StayProblem,
} from "@villa/domain";
import type { Availability } from "../../lib/api.ts";

/**
 * Takvim adasının saf mantığı. Kurallar domain'den gelir (`checkOutOptions`, `isCheckInDay`); burada yalnız
 * görünüm durumu üretilir. Fiyat ve kesin karar sunucuda (teklif ve talep uçları).
 */
/**
 * Public takvim: domain takvimi + onay bekleyen talepler. Bekleyen talep takvimi KAPATMAZ (sunucu 0020): kurallara
 * girmez, yalnız sarı gösterilir ve o tarihlere yine talep gönderilebilir.
 */
export interface WebCalendar extends StayCalendar {
  readonly pending: readonly DateRange[];
}

export function toStayCalendar(a: Availability): WebCalendar {
  const range = (r: { checkIn: string; checkOut: string }) =>
    dateRange(calendarDate(r.checkIn), calendarDate(r.checkOut));
  return {
    today: calendarDate(a.today),
    maxNights: a.rules.maxNights,
    minNights: a.rules.minNights,
    orphanRuleEnabled: a.rules.orphanRuleEnabled,
    blocks: a.busy.map((b, i): Block => ({
      id: `busy-${i}`,
      kind: "reservation",
      period: range(b),
    })),
    unpriced: a.unpriced.map(range),
    pending: (a.pending ?? []).map(range),
  };
}

export interface Selection {
  readonly checkIn: CalendarDate | null;
  readonly checkOut: CalendarDate | null;
}

/**
 * Kapalı gecenin nedeni: `booked` dolu (rezervasyon/blok), `unpriced` fiyatı tanımlanmamış (rezervasyona kapalı,
 * dolu DEĞİL). Misafire ve ekran okuyucuya ayrı gösterilir.
 */
export type NightStatus = "booked" | "unpriced" | null;

export function nightStatus(night: CalendarDate, cal: StayCalendar): NightStatus {
  if (!isNightClosed(night, cal)) return null;
  return cal.blocks.some((b) => containsNight(b.period, night)) ? "booked" : "unpriced";
}

const bookedNight = (night: CalendarDate, cal: StayCalendar) =>
  cal.blocks.some((b) => containsNight(b.period, night));

/** Gecenin işareti: dolu (kırmızı) önce, sonra onay bekleyen (sarı); fiyatsız gece işaretsiz sayılır. */
export type NightTone = "booked" | "pending" | null;

export function nightTone(night: CalendarDate, cal: StayCalendar | WebCalendar): NightTone {
  if (bookedNight(night, cal)) return "booked";
  if ("pending" in cal && cal.pending.some((r) => containsNight(r, night))) return "pending";
  return null;
}

/**
 * Günün çapraz bölünmesi: sabah (önceki gece) ile öğleden sonra (bu gece) işareti farklıysa. Dolu–dolu devir yalnız
 * dolu dönem sınırında; fiyatsız gece işaretsiz sayılır.
 */
export function daySplit(day: CalendarDate, cal: StayCalendar | WebCalendar): DayState["split"] {
  const prev = nightTone(addDays(day, -1), cal);
  const cur = nightTone(day, cal);
  if (prev && !cur) return "out";
  if (!prev && cur) return "in";
  if (prev && cur && prev !== cur) return "both";
  if (
    prev === "booked" &&
    cur === "booked" &&
    cal.blocks.some((b) => b.period.end === day) &&
    cal.blocks.some((b) => b.period.start === day)
  )
    return "both";
  return null;
}

/** Kapalı geceye tıklamanın nedeni: dolu → UNAVAILABLE, fiyatsız → UNPRICED. */
function closedProblem(night: CalendarDate, cal: StayCalendar): StayProblem {
  return nightStatus(night, cal) === "booked" ? "UNAVAILABLE" : "UNPRICED";
}

export type DayKind =
  | "past"
  | "closed" // gece dolu veya fiyatsız (giriş yapılamaz; çıkış olabilir)
  | "available"
  | "unavailable" // boş ama kurallar gereği bu adımda seçilemez
  | "check-in"
  | "check-out"
  | "in-range";

export interface DayState {
  readonly date: CalendarDate;
  readonly kind: DayKind;
  readonly selectable: boolean;
  /** Gecenin dolu/fiyatsız olduğu (görsel işaret). */
  readonly closedNight: boolean;
  /** Kapalı gecenin nedeni (dolu ile fiyatsız ayrı gösterilir). */
  readonly night: NightStatus;
  /** Seçilemezse kullanıcıya gösterilecek neden. */
  readonly problem: StayProblem | null;
  /**
   * Çapraz (yarım) gün — konaklama [giriş, çıkış); gün iki yarıdır: sol üst sabah, sağ alt öğleden sonra.
   *  - "out"  : önceki konaklama bu sabah biter, gecesi boş → aynı gün yeni giriş yapılabilir.
   *  - "in"   : gecesi dolu, önceki gecesi boş → konaklama bu gün başlar; bu güne kadar kalıp çıkış yapılabilir.
   *  - "both" : bir konaklama çıkar, diğeri girer (sunucu uç uca dolu dönemleri birleştirdiği için public
   *             takvimde genelde görünmez; veri ayrı gelirse doğru çizilir).
   * Geçmiş günlerde ve sınır olmayan günlerde null.
   */
  readonly split: "out" | "in" | "both" | null;
  /** Bu gece onay bekleyen talep var (dolu değil; seçilebilir, sarı gösterilir). */
  readonly pending: boolean;
  /** Çapraz günde yarıların işareti: sabah (sol üst) ve öğleden sonra (sağ alt). */
  readonly am: NightTone;
  readonly pm: NightTone;
}

function firstProblem(check: StayCheck | undefined): StayProblem | null {
  if (!check || check.ok) return null;
  return check.problems[0] ?? null;
}

/**
 * Bir ayın günleri için durumlar. Giriş seçilmişse (çıkış yoksa) çıkış seçenekleri domain'den bir kez hesaplanır.
 */
export function monthStates(
  month: CalendarDate,
  cal: StayCalendar | WebCalendar,
  sel: Selection,
): DayState[] {
  const options = sel.checkIn && !sel.checkOut ? checkOutOptions(sel.checkIn, cal) : null;
  const out: DayState[] = [];
  const next = addMonths(month, 1);
  for (let day = month; compareDates(day, next) < 0; day = addDays(day, 1)) {
    const night = nightStatus(day, cal);
    const closedNight = night !== null;
    const past = compareDates(day, cal.today) < 0;
    const split = past ? null : daySplit(day, cal);
    let kind: DayKind;
    let selectable: boolean;
    let problem: StayProblem | null = null;
    if (sel.checkIn && day === sel.checkIn) {
      kind = "check-in";
      selectable = true;
    } else if (sel.checkOut && day === sel.checkOut) {
      kind = "check-out";
      selectable = true;
    } else if (
      sel.checkIn &&
      sel.checkOut &&
      compareDates(day, sel.checkIn) > 0 &&
      compareDates(day, sel.checkOut) < 0
    ) {
      kind = "in-range";
      selectable = true;
    } else if (past) {
      kind = "past";
      selectable = false;
      problem = "IN_PAST";
    } else if (options && sel.checkIn && compareDates(day, sel.checkIn) > 0 && options.has(day)) {
      // Çıkış seçimi (giriş ile ilk kapalı gece arası): yalnız kurala uyan çıkış seçilebilir; diğerleri nedeniyle.
      const check = options.get(day);
      kind = check?.ok ? "available" : "unavailable";
      selectable = check?.ok === true;
      problem = firstProblem(check);
    } else if (closedNight) {
      kind = "closed";
      selectable = false;
      problem = closedProblem(day, cal);
    } else if (isCheckInDay(day, cal)) {
      kind = "available";
      selectable = true;
    } else {
      kind = "unavailable";
      selectable = false;
      problem = "MIN_STAY";
    }
    const pm = nightTone(day, cal);
    out.push({
      date: day,
      kind,
      selectable,
      closedNight,
      night,
      problem,
      split,
      pending: !past && pm === "pending",
      am: split ? nightTone(addDays(day, -1), cal) : null,
      pm: split ? pm : null,
    });
  }
  return out;
}

export type SelectResult =
  | { readonly selection: Selection; readonly problem: null }
  | { readonly selection: Selection; readonly problem: StayProblem };

/**
 * Bir güne tıklama/Enter: giriş yoksa giriş; giriş varsa ve gün geçerli çıkışsa çıkış; değilse (öncesi veya yeni
 * giriş olabilecek gün) yeni giriş; seçim tamamsa baştan başlar. Geçersizse nedeni döner, seçim değişmez.
 */
export function selectDay(day: CalendarDate, cal: StayCalendar, sel: Selection): SelectResult {
  const startNew = (): SelectResult =>
    isCheckInDay(day, cal)
      ? { selection: { checkIn: day, checkOut: null }, problem: null }
      : {
          selection: sel,
          problem:
            compareDates(day, cal.today) < 0
              ? "IN_PAST"
              : isNightClosed(day, cal)
                ? closedProblem(day, cal)
                : (firstProblem(checkOutOptions(day, cal).values().next().value) ?? "MIN_STAY"),
        };
  if (!sel.checkIn || sel.checkOut) return startNew();
  if (compareDates(day, sel.checkIn) <= 0) return startNew();
  const options = checkOutOptions(sel.checkIn, cal);
  const check = options.get(day);
  if (check?.ok) return { selection: { checkIn: sel.checkIn, checkOut: day }, problem: null };
  // Çıkış aralığında ama kurala aykırı: seçim korunur, neden gösterilir (sessizce sıfırlanmaz).
  if (check) return { selection: sel, problem: firstProblem(check) ?? "MIN_STAY" };
  // Dolu gecenin ötesi: yeni giriş olabilir.
  return startNew();
}

/** Ay ızgarası: pazartesi başlangıçlı haftalar; ay dışı hücreler null. */
export function monthGrid(month: CalendarDate): (CalendarDate | null)[][] {
  const first = startOfMonth(month);
  const [y, m] = first.split("-").map(Number);
  const weekday = (new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, 1)).getUTCDay() + 6) % 7; // Pzt = 0
  const days: (CalendarDate | null)[] = Array.from({ length: weekday }, () => null);
  for (let d = first; compareDates(d, addMonths(first, 1)) < 0; d = addDays(d, 1)) days.push(d);
  while (days.length % 7 !== 0) days.push(null);
  const weeks: (CalendarDate | null)[][] = [];
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
  return weeks;
}

/** Adresten gelen başlangıç değerleri (aramadan gelindiyse). Geçersiz değer yok sayılır. */
export function initialSelection(checkIn: string | null, checkOut: string | null): Selection {
  const a = checkIn ? parseCalendarDate(checkIn) : null;
  const b = checkOut ? parseCalendarDate(checkOut) : null;
  if (a && b && compareDates(a, b) < 0) return { checkIn: a, checkOut: b };
  return { checkIn: null, checkOut: null };
}

/** Takvimde gün altındaki gecelik fiyatlar ve indirimli gecelerin indirimsiz fiyatı. */
export function nightlyMaps(ranges: Availability["nightly"]) {
  const price = new Map<string, number>();
  const deals = new Map<string, number>();
  for (const r of ranges ?? []) {
    const end = calendarDate(r.checkOut);
    for (let d = calendarDate(r.checkIn); compareDates(d, end) < 0; d = addDays(d, 1)) {
      price.set(d, r.nightlyMinor);
      if (r.baseNightlyMinor) deals.set(d, r.baseNightlyMinor);
    }
  }
  return { price, deals };
}
