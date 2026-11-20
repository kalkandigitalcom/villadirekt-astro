import { parseCalendarDate } from "@villa/domain";
import type { BusyRange } from "./types.ts";

/**
 * Kiraligim dolu aralık matematiği (saf). Bir değişiklik [start, end) aralığının TAM hâlidir: aralıktaki
 * yerel doluluk silinir, `busy_dates` yazılır; aralık dışı korunur (kırpılarak). İki kez uygulamak sonucu
 * değiştirmez (idempotent). Çakışan ve uç uca aralıklar birleştirilir.
 */
const valid = (v: unknown): v is string => typeof v === "string" && parseCalendarDate(v) !== null;

export function normalizeRanges(ranges: readonly BusyRange[]): BusyRange[] {
  const xs = ranges
    .filter((r) => valid(r.start_date) && valid(r.end_date) && r.end_date > r.start_date)
    .map((r) => ({ start_date: r.start_date, end_date: r.end_date }))
    .sort((a, b) =>
      a.start_date < b.start_date
        ? -1
        : a.start_date > b.start_date
          ? 1
          : a.end_date < b.end_date
            ? -1
            : 1,
    );
  const out: BusyRange[] = [];
  for (const r of xs) {
    const last = out.at(-1);
    if (last && r.start_date <= last.end_date) {
      if (r.end_date > last.end_date) last.end_date = r.end_date;
    } else out.push(r);
  }
  return out;
}

export function applyChange(
  current: readonly BusyRange[],
  change: { start_date: string; end_date: string; busy_dates: readonly BusyRange[] },
): BusyRange[] {
  if (!valid(change.start_date) || !valid(change.end_date) || change.end_date <= change.start_date)
    throw new Error("invalid_change_range");
  const cs = change.start_date;
  const ce = change.end_date;
  const kept: BusyRange[] = [];
  for (const r of normalizeRanges(current)) {
    if (r.end_date <= cs || r.start_date >= ce) {
      kept.push(r);
      continue;
    }
    if (r.start_date < cs) kept.push({ start_date: r.start_date, end_date: cs });
    if (r.end_date > ce) kept.push({ start_date: ce, end_date: r.end_date });
  }
  const inside = normalizeRanges(change.busy_dates)
    .map((r) => ({
      start_date: r.start_date > cs ? r.start_date : cs,
      end_date: r.end_date < ce ? r.end_date : ce,
    }))
    .filter((r) => r.end_date > r.start_date);
  return normalizeRanges([...kept, ...inside]);
}

export const externalUidFor = (r: BusyRange) => `kiraligim:${r.start_date}:${r.end_date}`;
