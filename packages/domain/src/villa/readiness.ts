import { addDays, type CalendarDate } from "../calendar/calendar-date.ts";
import { unpricedRanges } from "../pricing/periods.ts";
import type { PriceRule } from "../pricing/rules.ts";

/**
 * YAYIN KONTROLÜ: villa yayına alınmadan önce eksikler.
 * `blocking` varsa yayına alınamaz; `warnings` gösterilir ama engellemez.
 * Eksik bilgiyle yayına alınmış villa (adı olmayan dil, fiyatsız takvim, kapaksız sayfa)
 * eski sistemde mümkündü.
 */
export type ReadinessCode =
  | "MISSING_DEFAULT_TRANSLATION"
  | "MISSING_REGION"
  | "INACTIVE_REGION"
  | "MISSING_CAPACITY"
  | "NO_IMAGES"
  | "NO_COVER"
  | "NO_FUTURE_PRICES"
  | "MISSING_TRANSLATION"
  | "PRICE_GAPS"
  | "IMAGES_PROCESSING"
  | "MISSING_OWNER";

export interface ReadinessIssue {
  readonly code: ReadinessCode;
  readonly detail?: string;
}

export interface ReadinessInput {
  readonly today: CalendarDate;
  readonly defaultLocale: string;
  readonly enabledLocales: readonly string[];
  readonly translatedLocales: readonly string[];
  readonly regionId: string | null;
  readonly regionEffectivelyActive: boolean;
  readonly maxGuests: number | null;
  readonly readyImages: number;
  readonly pendingImages: number;
  readonly hasCover: boolean;
  readonly prices: readonly PriceRule[];
  readonly ownerId: string | null;
}

/** Yayın kontrolünde fiyat boşluğu aranan ufuk. */
export const READINESS_PRICE_HORIZON_DAYS = 365;

export function villaReadiness(input: ReadinessInput): {
  blocking: ReadinessIssue[];
  warnings: ReadinessIssue[];
} {
  const blocking: ReadinessIssue[] = [];
  const warnings: ReadinessIssue[] = [];

  if (!input.translatedLocales.includes(input.defaultLocale))
    blocking.push({ code: "MISSING_DEFAULT_TRANSLATION", detail: input.defaultLocale });
  if (!input.regionId) blocking.push({ code: "MISSING_REGION" });
  else if (!input.regionEffectivelyActive) warnings.push({ code: "INACTIVE_REGION" });
  if (!input.maxGuests) blocking.push({ code: "MISSING_CAPACITY" });
  if (input.readyImages === 0) blocking.push({ code: "NO_IMAGES" });
  else if (!input.hasCover) blocking.push({ code: "NO_COVER" });

  const horizon = { start: input.today, end: addDays(input.today, READINESS_PRICE_HORIZON_DAYS) };
  const gaps = unpricedRanges(horizon, input.prices);
  const [first] = gaps;
  const fullyUnpriced =
    gaps.length === 1 && first?.start === horizon.start && first.end === horizon.end;
  if (fullyUnpriced) blocking.push({ code: "NO_FUTURE_PRICES" });
  else if (gaps.length > 0)
    warnings.push({
      code: "PRICE_GAPS",
      detail: gaps.map((g) => `${g.start}/${g.end}`).join(","),
    });

  for (const locale of input.enabledLocales)
    if (locale !== input.defaultLocale && !input.translatedLocales.includes(locale))
      warnings.push({ code: "MISSING_TRANSLATION", detail: locale });
  if (input.pendingImages > 0) warnings.push({ code: "IMAGES_PROCESSING" });
  if (!input.ownerId) warnings.push({ code: "MISSING_OWNER" });

  return { blocking, warnings };
}
