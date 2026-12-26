import { sitePath } from "@villa/domain";
import { localeTag } from "./i18n.ts";

/**
 * Kısa süreli tarihler sayfasının adresleri: `/de/kurzaufenthalte` ve `/de/kurzaufenthalte/mai/3` (ay + gece).
 * Ay adı sayfanın dilindedir; başka dildeki ad veya eski sitenin "2027-05" biçimi de tanınır (doğru adrese gider).
 */
const MONTHS: Record<string, readonly string[]> = {
  tr: "ocak subat mart nisan mayis haziran temmuz agustos eylul ekim kasim aralik".split(" "),
  en: "january february march april may june july august september october november december".split(
    " ",
  ),
  de: "januar februar maerz april mai juni juli august september oktober november dezember".split(
    " ",
  ),
};
export const SHORT_STAY_NIGHTS = [2, 3, 4, 5, 6] as const;

/** Ay parçası → 1–12; tanınmıyorsa null. */
export function parseMonth(slug: string | undefined): number | null {
  const iso = /^\d{4}-(0[1-9]|1[0-2])$/.exec(slug ?? "");
  if (iso) return Number(iso[1]);
  for (const names of Object.values(MONTHS)) {
    const at = names.indexOf(slug ?? "");
    if (at >= 0) return at + 1;
  }
  return null;
}

export function parseNights(raw: string | undefined): number | null {
  return SHORT_STAY_NIGHTS.find((n) => String(n) === raw) ?? null;
}

export function shortStaysPath(locale: string, month?: number, nights?: number): string {
  const base = sitePath(locale, "short_stays");
  const slug = month ? (MONTHS[locale] ?? MONTHS["en"])?.[month - 1] : undefined;
  return slug && nights ? `${base}/${slug}/${nights}` : base;
}

/** "2027-05-01" → 5. */
export const monthNumber = (iso: string) => Number(iso.slice(5, 7));

export function monthName(iso: string, locale: string, withYear = false): string {
  const text = new Intl.DateTimeFormat(localeTag(locale), {
    month: "long",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));
  return text.charAt(0).toLocaleUpperCase(localeTag(locale)) + text.slice(1);
}
