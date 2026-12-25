import { writeGerman } from "./de.ts";
import { writeEnglish } from "./en.ts";
import {
  factsOf,
  hintsOf,
  missingOf,
  type Facts,
  type TextLocale,
  type VillaTextInput,
} from "./facts.ts";
import { picker, type Pick, type Section, type Written } from "./text.ts";
import { writeTurkish } from "./tr.ts";

/**
 * VİLLA AÇIKLAMASI YAZARI. Yapay zekâ değildir: panelde kayıtlı bilgilerden, elden geçmiş cümlelerle üç dilde yazı
 * kurar. Dış servis, anahtar ve ağ yoktur; bilinmeyen bir şey yazmaz. Aynı villa ve deneme hep aynı sonucu verir.
 */
const WRITERS: Record<TextLocale, (f: Facts, pick: Pick) => Written> = {
  de: writeGerman,
  tr: writeTurkish,
  en: writeEnglish,
};

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const toHtml = (sections: Section[]) =>
  sections
    .map(
      (s) => `${s.heading ? `<h3>${escapeHtml(s.heading)}</h3>` : ""}<p>${escapeHtml(s.text)}</p>`,
    )
    .join("");

export interface VillaText {
  locale: TextLocale;
  title: string;
  sections: Section[];
  html: string;
  seoTitle: string;
  seoDescription: string;
}

export function writeVillaTexts(
  input: VillaTextInput,
  options: {
    locales: TextLocale[];
    length: "short" | "long";
    variant: number;
    oldTexts?: string[];
  },
): { texts: VillaText[]; missing: string[]; hints: string[] } {
  const facts = factsOf(input);
  const texts = options.locales.map((locale) => {
    const w = WRITERS[locale](facts, picker(facts.id, options.variant));
    const sections = options.length === "short" ? [{ heading: null, text: w.short }] : w.sections;
    return {
      locale,
      title: facts.name,
      sections,
      html: toHtml(sections),
      seoTitle: w.seoTitle,
      seoDescription: w.seoDescription,
    };
  });
  return { texts, missing: missingOf(facts), hints: hintsOf(facts, options.oldTexts ?? []) };
}
