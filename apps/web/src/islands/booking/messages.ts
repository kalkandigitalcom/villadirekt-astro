import type { StayProblem } from "@villa/domain";
import { fill, type t } from "../../lib/i18n.ts";

/** Seçilemeyen güne tıklanınca gösterilen neden. */
export function problemMessage(
  problem: StayProblem,
  L: ReturnType<typeof t>,
  minNights: number,
  maxNights: number,
): string {
  switch (problem) {
    case "MIN_STAY":
      return fill(L.minNightsHint, { n: minNights });
    case "ORPHAN_GAP_BEFORE":
    case "ORPHAN_GAP_AFTER":
      return L.orphanHint;
    case "UNPRICED":
      return L.noPriceHint;
    case "TOO_LONG":
      return fill(L.tooLongHint, { n: maxNights });
    default:
      return L.bookedHint;
  }
}
