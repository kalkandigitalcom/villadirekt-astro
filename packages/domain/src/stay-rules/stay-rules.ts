import { addDays, type CalendarDate } from "../calendar/calendar-date.ts";
import { nightCount, overlaps, type DateRange } from "../calendar/date-range.ts";
import { occupiedNights, type Block, mergeBlocks } from "../availability/blocks.ts";

/** Minimum konaklama kuralı yalnız 2 ve üzeri değerlerde anlamlıdır. */
function effectiveMinimum(minNights: number | null | undefined): number {
  return typeof minNights === "number" && Number.isFinite(minNights) && minNights >= 2
    ? Math.floor(minNights)
    : 0;
}

export interface StayRuleInput {
  readonly stay: DateRange;
  /** Takvimi kapatan bloklar (düzenlenen kaydın kendi bloğu çıkarılmış olmalı). */
  readonly blocks: readonly Block[];
  readonly minNights: number | null | undefined;
  /** Bugün (iş saat dilimi). Geçmiş satılamaz; bugün sol kapalı sınırdır. */
  readonly today: CalendarDate;
  /** Orphan-gap kuralı açık mı (site ayarı). */
  readonly orphanRuleEnabled: boolean;
}

export type StayRuleViolation = "MIN_STAY" | "ORPHAN_GAP_BEFORE" | "ORPHAN_GAP_AFTER";

export interface StayRuleResult {
  readonly ok: boolean;
  readonly violations: readonly StayRuleViolation[];
  /** Uygulanan minimum (0 = kural yok). */
  readonly minNights: number;
  /** Seçim iki dolu dönem arasındaki boşluğu tam dolduruyor ve minimum esnetildi. */
  readonly gapFill: boolean;
  readonly gapBefore: number;
  readonly gapAfter: number;
}

/**
 * Konaklama kuralları:
 *
 * 1) MİNİMUM KONAKLAMA: gece sayısı ≥ villanın minimumu.
 *    İSTİSNA (boşluk doldurma): seçim, bir bloğun çıkışında (veya bugün)
 *    başlayıp bir sonraki bloğun girişinde bitiyorsa — yani boşluğu TAM
 *    dolduruyorsa — minimumdan kısa olsa da geçerlidir.
 *
 * 2) ORPHAN-GAP (ayarla açılır): seçim, önünde veya arkasında
 *    0 < boşluk < minimum gece bırakamaz (kimsenin kiralayamayacağı boşluk).
 *    Önündeki boşluk bugüne kadar sayılır; arkadaki boşluğun sınırı yoktur.
 *
 * Bu fonksiyon doluluğu KONTROL ETMEZ; çakışma ayrı denetlenir.
 */
export function evaluateStayRules(input: StayRuleInput): StayRuleResult {
  const { stay, blocks, today } = input;
  const minNights = effectiveMinimum(input.minNights);
  const nights = nightCount(stay);
  const violations: StayRuleViolation[] = [];

  const gapFill = minNights > 0 && nights < minNights && isExactGapFill(stay, blocks, today);
  if (minNights > 0 && nights < minNights && !gapFill) violations.push("MIN_STAY");

  let gapBefore = 0;
  let gapAfter = 0;
  if (input.orphanRuleEnabled && minNights > 0) {
    const occupied = occupiedNights(blocks);
    for (
      let c = addDays(stay.start, -1);
      gapBefore < minNights && c >= today && !occupied.has(c);
      c = addDays(c, -1)
    ) {
      gapBefore += 1;
    }
    for (let c = stay.end; gapAfter < minNights && !occupied.has(c); c = addDays(c, 1)) {
      gapAfter += 1;
    }
    if (gapBefore > 0 && gapBefore < minNights) violations.push("ORPHAN_GAP_BEFORE");
    if (gapAfter > 0 && gapAfter < minNights) violations.push("ORPHAN_GAP_AFTER");
  }

  return { ok: violations.length === 0, violations, minNights, gapFill, gapBefore, gapAfter };
}

function isExactGapFill(stay: DateRange, blocks: readonly Block[], today: CalendarDate): boolean {
  if (blocks.some((b) => overlaps(b.period, stay))) return false;
  const islands = mergeBlocks(blocks);
  const startsAtBoundary = stay.start === today || islands.some((i) => i.end === stay.start);
  const endsAtBoundary = islands.some((i) => i.start === stay.end);
  return startsAtBoundary && endsAtBoundary;
}
