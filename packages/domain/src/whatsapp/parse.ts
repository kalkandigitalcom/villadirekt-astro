import {
  addDays,
  addMonths,
  compareDates,
  daysBetween,
  parseCalendarDate,
  type CalendarDate,
} from "../calendar/calendar-date.ts";

/**
 * WHATSAPP GRUP MESAJI → TAKVİM ÖNERİSİ
 *
 * Villa gruplarında yazılan "5-10 Temmuz kapatalım" gibi kısa Türkçe mesajları kurallarla okur (yapay zeka yok).
 * Tahmin yürütmez: emin olunmayan her mesaj `unclear` döner ve kullanıcıya sorulur.
 *
 * Aralıkta ikinci gün ÇIKIŞ günüdür: "5-10 Temmuz" = 5, 6, 7, 8, 9 Temmuz geceleri.
 */
export type WhatsappKind = "close" | "open" | "option" | "unclear" | "ignore";

export interface WhatsappRange {
  /** İlk dolu gece. */
  start: CalendarDate;
  /** Çıkış günü (hariç). */
  end: CalendarDate;
  /** Tarih açıkça yazılmış mı; değilse kullanıcı ayrıca kontrol etmeli. */
  sure: boolean;
}
export interface WhatsappReading {
  kind: WhatsappKind;
  ranges: WhatsappRange[];
}

const MAX_RANGES = 8;
/** Bundan uzun aralık büyük ihtimalle yanlış okumadır. */
const LONG_STAY = 62;

const MONTHS: [RegExp, number][] = [
  [/^oca/, 1],
  [/^sub/, 2],
  [/^mar/, 3],
  [/^nis/, 4],
  [/^may/, 5],
  [/^haz/, 6],
  [/^tem/, 7],
  [/^ag/, 8],
  [/^eyl/, 9],
  [/^ek/, 10],
  [/^kas/, 11],
  [/^ar/, 12],
];
const monthNo = (name: string) => MONTHS.find(([re]) => re.test(name))?.[1] ?? 0;

/** Küçük harf, Türkçe harfler sadeleşmiş, tire ve kesme tek biçim. */
function normalize(text: string): string {
  return text
    .toLocaleLowerCase("tr")
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[‐‑‒–—−~]/g, "-")
    .replace(/[’‘`´]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

// Tam ay adları ek alabilir ("temmuzdan", "temmuz'a"); kısaltmalar yalın olmalı. "ara" ve "kas" kısaltması
// sayılmaz: "ara" (telefon et) ve "Kaş" ile karışır.
const MONTH =
  "(ocak|subat|mart|nisan|mayis|haziran|temm?uz|agustos|eylul|ekim|kasim|aralik)(?:'?(?:dan|den|tan|ten|da|de|ta|te|ayi|nin|in|un|a|e|i|u))?(?![a-z])";
const MONTH_SHORT = "(oca|sub|mar|nis|may|haz|tem|agu|ags|eyl|eki)\\.?(?![a-z])";
const M = `(?:${MONTH}|${MONTH_SHORT})`;
const D = "(?<![\\d.,/])(\\d{1,2})(?:'[a-z]{1,5})?";
const D2 = "(\\d{1,2})(?:'[a-z]{1,5})?";
const Y = "(?: ?(20\\d{2})(?!\\d))?";
const SEP = " ?(?:(?:-|\\/|ile|ila|ve|dan|den|giris(?:li)?|cikis(?:li)?|arasi|kadar|,|>) ?)+";
const NUM = "(\\d{1,2})[./](\\d{1,2})(?:[./](20\\d{2}|\\d{2}))?(?![\\d])";

interface Found {
  at: number;
  to: number;
  range: WhatsappRange | null;
}

function make(y: number, m: number, d: number): CalendarDate | null {
  return parseCalendarDate(`${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
}
const year = (raw: string | undefined) =>
  raw ? (raw.length === 2 ? 2000 + Number(raw) : Number(raw)) : null;

/** Yıl yazılmamışsa mesaj gününden sonraki en yakın tarih. */
function resolve(
  today: CalendarDate,
  from: { d: number; m: number; y: number | null },
  to: { d: number; m: number; y: number | null },
): WhatsappRange | null {
  const wrap = to.m < from.m || (to.m === from.m && to.d < from.d);
  const build = (y: number) => {
    const start = make(y, from.m, from.d);
    const end = make(to.y && from.y ? to.y : wrap ? y + 1 : y, to.m, to.d);
    return start && end && compareDates(start, end) < 0 ? { start, end } : null;
  };
  const given = from.y ?? (to.y ? (wrap ? to.y - 1 : to.y) : null);
  const thisYear = Number(today.slice(0, 4));
  let r = build(given ?? thisYear);
  if (!r) return null;
  if (given === null && wrap) {
    // "28 Aralık - 3 Ocak" ocak başında yazıldıysa geçen aralıkta başlamış olabilir.
    const prev = build(thisYear - 1);
    if (prev && compareDates(prev.end, today) > 0) r = prev;
  }
  if (given === null && compareDates(r.end, today) <= 0) r = build(thisYear + 1);
  if (!r) return null;
  return { ...r, sure: daysBetween(r.start, r.end) <= LONG_STAY };
}

function findRanges(t: string, today: CalendarDate): { ranges: WhatsappRange[]; bad: boolean } {
  const found: Found[] = [];
  const taken = (at: number, to: number) => found.some((f) => at < f.to && to > f.at);
  const scan = (source: string, read: (g: (string | undefined)[]) => WhatsappRange | null) => {
    for (const m of t.matchAll(new RegExp(source, "g"))) {
      const at = m.index;
      const to = at + m[0].length;
      if (!taken(at, to)) found.push({ at, to, range: read(m.slice(1)) });
    }
  };
  const mon = (a: string | undefined, b: string | undefined) => monthNo(a ?? b ?? "");

  // 28 temmuz 2027 - 3 agustos 2027 / 5 temmuzdan 10 temmuza / 5 temmuz giris 10 temmuz cikis
  scan(`${D} ?${M}${Y}(?:${SEP}| )${D2} ?${M}${Y}`, ([d1, a1, b1, y1, d2, a2, b2, y2]) =>
    resolve(
      today,
      { d: Number(d1), m: mon(a1, b1), y: year(y1) },
      { d: Number(d2), m: mon(a2, b2), y: year(y2) },
    ),
  );
  // 05.07 - 10.07.2027
  scan(`(?<![\\d.,/])${NUM}${SEP}${NUM}`, ([d1, m1, y1, d2, m2, y2]) =>
    resolve(
      today,
      { d: Number(d1), m: Number(m1), y: year(y1) },
      { d: Number(d2), m: Number(m2), y: year(y2) },
    ),
  );
  // 5-10 temmuz 2027
  scan(`${D}${SEP}${D2} ?${M}${Y}`, ([d1, d2, a, b, y]) => {
    const m = mon(a, b);
    // "28-3 agustos": ilk gün önceki aydandır.
    const prev = Number(d1) > Number(d2);
    return resolve(
      today,
      { d: Number(d1), m: prev ? (m === 1 ? 12 : m - 1) : m, y: prev ? null : year(y) },
      { d: Number(d2), m, y: year(y) },
    );
  });
  // 05-10.07.2027
  scan(`${D} ?- ?${NUM}`, ([d1, d2, m, y]) =>
    resolve(
      today,
      { d: Number(d1), m: Number(m), y: year(y) },
      { d: Number(d2), m: Number(m), y: year(y) },
    ),
  );
  // 5 temmuz 7 gece
  const nights = (start: CalendarDate | null, n: number, sure: boolean): WhatsappRange | null => {
    if (!start || n < 1 || n > LONG_STAY) return null;
    return { start, end: addDays(start, n), sure };
  };
  const single = (d: number, m: number, y: number | null) => {
    const thisYear = Number(today.slice(0, 4));
    const s = make(y ?? thisYear, m, d);
    return s && y === null && compareDates(s, today) < 0 ? make(thisYear + 1, m, d) : s;
  };
  scan(
    `${D} ?${M}${Y}(?: ?(?:giris(?:li)?|dan|den|itibaren|,|-) ?| )(\\d{1,2}) gece`,
    ([d, a, b, y, n]) => nights(single(Number(d), mon(a, b), year(y)), Number(n), true),
  );
  // temmuz ayı komple
  scan(
    `${MONTH}${Y} ?(?:ayi(?:ni|nin)? ?)?(?:komple|tamami(?:ni)?|tamamen|full|boyunca)`,
    ([a, y]) => {
      const start = single(1, monthNo(a ?? ""), year(y)) ?? null;
      if (!start) return null;
      const now = single(1, monthNo(a ?? ""), Number(today.slice(0, 4)));
      // İçinde bulunulan ay: bugünden ay sonuna.
      if (!y && now && now.slice(0, 7) === today.slice(0, 7))
        return { start: today, end: addMonths(now, 1), sure: true };
      return { start, end: addMonths(start, 1), sure: true };
    },
  );
  // Tek gün: bir gece sayılır ama emin olunmaz.
  scan(`${D} ?${M}${Y}`, ([d, a, b, y]) => nights(single(Number(d), mon(a, b), year(y)), 1, false));
  scan(`(?<![\\d.,/])${NUM}`, ([d, m, y]) =>
    Number(m) >= 1 && Number(m) <= 12 && Number(d) <= 31 && Number(d) >= 1
      ? nights(single(Number(d), Number(m), year(y)), 1, false)
      : null,
  );

  found.sort((a, b) => a.at - b.at);
  const ranges: WhatsappRange[] = [];
  let bad = false;
  for (const f of found) {
    if (!f.range) {
      bad = true;
      continue;
    }
    // "5, 6, 7 temmuz": önündeki gün okunmadıysa emin olunmaz.
    const listed = /\d(?:'[a-z]+)? ?(?:,|ve|-|\/) ?$/.test(t.slice(0, f.at));
    const range = listed ? { ...f.range, sure: false } : f.range;
    if (compareDates(range.end, today) <= 0) bad = true;
    else if (!ranges.some((r) => r.start === range.start && r.end === range.end))
      ranges.push(range);
  }
  return { ranges: ranges.slice(0, MAX_RANGES), bad };
}

const NEGATIVE = /kapatma(?:y|sin|\b)|kapanmasin|acma(?:y|sin)|iptal (?:degil|olmadi|etme)/;
const OPEN =
  /\biptal|\bac(?:al|in\b|iniz|ar |abil|ilsin|ilabil|ildi|tik|iyor)|\bbosal|bosa cik|musait oldu|acildi|(?:tarihi?|takvimi?) ac\b/;
const OPTION = /opsiyon|\bopsi|option/;
const CLOSE =
  /kapat|kapay|\bkapali|kapand|kapansin|\bdolu(?! mu)|\bdoldu(?! mu)|satild|satti|\bsatis|rezerve(?! mi)|rezervasyon (?:al|yap|gel|var|onay)|blok|konfirm|\bonaylandi/;
const QUESTION =
  /\?|musait mi|bos mu|dolu mu|doldu mu|acik mi|uygun mu|var mi|olur mu|ne kadar|\bkac\b|fiyat|\bsoru/;

/** `today`: mesajın yazıldığı gün (yıl yazılmamışsa buna göre bulunur). */
export function readWhatsappMessage(text: string, today: CalendarDate): WhatsappReading {
  const t = normalize(text);
  const { ranges, bad } = findRanges(t, today);
  const has = { open: OPEN.test(t), option: OPTION.test(t), close: CLOSE.test(t) };
  const unclear: WhatsappReading = { kind: "unclear", ranges };
  const any = has.open || has.option || has.close;
  if (NEGATIVE.test(t)) return unclear;
  if (!any) {
    // Yalnız tarih yazılmışsa ne istendiği belli değildir; soru ve sohbet geçilir.
    if (QUESTION.test(t) || (!ranges.length && !bad)) return { kind: "ignore", ranges: [] };
    return unclear;
  }
  if (!ranges.length || bad || (has.open && has.close)) {
    // "dolu", "kapali" gibi bir söz tarihsiz geçebilir; gün yoksa sohbet sayılır.
    if (!ranges.length && !bad && !/\d/.test(t)) return { kind: "ignore", ranges: [] };
    return unclear;
  }
  if (has.open) return { kind: "open", ranges };
  if (has.option) return { kind: "option", ranges };
  return { kind: "close", ranges };
}

export interface PastedMessage {
  sender: string | null;
  text: string;
}

/**
 * WhatsApp'tan kopyalanan metni mesajlara böler. Birden çok mesaj kopyalanınca her birinin başında
 * `[01.01.2027 12:30] Ahmet:` bulunur; yoksa metnin tamamı tek mesajdır.
 */
export function splitPastedMessages(raw: string): PastedMessage[] {
  const clean = raw.replace(/[\u200e\u200f]/g, "").replace(/\r/g, "");
  const head = /^\[[^\]\n]{4,30}\] ?([^:\n]{1,80}): ?/gm;
  const marks = [...clean.matchAll(head)];
  if (!marks.length) return clean.trim() ? [{ sender: null, text: clean.trim() }] : [];
  return marks
    .map((m, i) => ({
      sender: m[1]?.trim() ?? null,
      text: clean.slice(m.index + m[0].length, marks[i + 1]?.index ?? clean.length).trim(),
    }))
    .filter((x) => x.text);
}
