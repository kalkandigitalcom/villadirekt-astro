import { KNOWN, type Facts, type Names, type TextLocale } from "./facts.ts";
import { PLACE_NOTES } from "./places.ts";

/** Seçici: aynı villa ve deneme hep aynı yazıyı verir; başka villa veya deneme başka cümleler getirir. */
export type Pick = <T>(slot: string, options: readonly [T, ...T[]]) => T;

export function picker(villaId: string, variant: number): Pick {
  return (slot, options) => {
    let h = 2166136261;
    for (const ch of `${villaId}:${slot}`) h = Math.imul(h ^ (ch.codePointAt(0) ?? 0), 16777619);
    // Deneme numarası kaydırmadır: "başka türlü" denince her cümle bir sonraki seçeneğine geçer.
    const i = ((h >>> 0) + variant) % options.length;
    return options[i] ?? options[0];
  };
}

export interface Section {
  heading: string | null;
  text: string;
}
export interface Written {
  sections: Section[];
  short: string;
  seoTitle: string;
  seoDescription: string;
}

export const joinWith = (word: string) => (items: string[]) =>
  items.length < 2
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} ${word} ${items.at(-1) ?? ""}`;

export const say = (...parts: (string | false | null | undefined)[]) =>
  parts.filter(Boolean).join(" ");

export const nameIn = (n: Names, locale: TextLocale) => n[locale] ?? n["tr"] ?? "";

/** Arama sonucunda kesilmeyecek ilk (en dolu) seçenek. */
export const fit = (max: number, options: string[]) =>
  options.find((o) => o.length <= max) ?? options.at(-1) ?? "";

/** Köyün notu ve ardından bilinen en yakın yerin notu; ondan yukarısı (ör. Kalkan villasında Kaş) yazılmaz. */
export function placeNotes(f: Facts, locale: TextLocale, pick: Pick): string[] {
  const keys = f.place?.keys ?? [];
  const known = keys.findIndex((k) => KNOWN.has(k));
  const near = known < 0 ? keys : keys.slice(0, known + 1);
  const out: string[] = [];
  near.forEach((key, i) => {
    if (out.length >= 2) return;
    const above = keys.slice(i + 1).find((k) => PLACE_NOTES[`${key}@${k}`]);
    const note = (above ? PLACE_NOTES[`${key}@${above}`] : undefined) ?? PLACE_NOTES[key];
    if (note) out.push(pick(`place:${key}`, note[locale]));
  });
  return out;
}
