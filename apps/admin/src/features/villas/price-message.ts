import { addDaysIso, isIsoDate } from "../../lib/dates.ts";
import { amountToMinor, parseAmount } from "../../lib/format.ts";

/**
 * Mal sahibinin yazdığı mesajdan (WhatsApp, tablo, düz metin) fiyat dönemlerini ve kiralama şartlarını okur.
 * Sabit kurallarla çalışır: tahmin etmez, okuyamadığı satırı `unread` ile geri verir. Hiçbir şey kaydetmez;
 * ekran sonucu önce kullanıcıya gösterir.
 */
export type Currency = "TRY" | "EUR" | "USD" | "GBP";
export interface Money {
  minor: number;
  currency: Currency;
}
export interface MessagePeriod {
  firstNight: string;
  /** Son gece (dahil). */
  lastNight: string;
  nights: number;
  nightlyMinor: number;
  currency: Currency;
  /** Mesajda haftalık yazılmışsa o tutar; gecelik bunun 7'ye bölünmüş hali. */
  weeklyMinor: number | null;
}
export interface MessageTerms {
  minimumStayNights?: number;
  cleaningFee?: Money;
  /** Bu geceden itibaren temizlik ücretsiz. */
  cleaningWaivedFromNights?: number;
  deposit?: Money;
  poolHeatingFee?: Money;
  commissionPercent?: number;
  prepaymentPercent?: number;
}
export interface MessageResult {
  periods: MessagePeriod[];
  terms: MessageTerms;
  /** Mesajda yıl yazmıyordu; `year` varsayıldı. */
  yearGuessed: boolean;
  year: number;
  /** Bilgi: kullanıcının kontrol etmesi gereken yorumlar. */
  notes: string[];
  /** Kaydı engelleyen çelişkiler. */
  errors: string[];
  /** Okunamayan satırlar (mesajdaki haliyle). */
  unread: string[];
}

const DAY = 86_400_000;
const MONTHS = [
  "ocak",
  "subat",
  "mart",
  "nisan",
  "mayis",
  "haziran",
  "temmuz",
  "agustos",
  "eylul",
  "ekim",
  "kasim",
  "aralik",
];
const SHORT = ["oca", "sub", "mar", "nis", "may", "haz", "tem", "agu", "eyl", "eki", "kas", "ara"];
// Tam ad ek alabilir ("nisandan", "mayıs'a"); kısaltma yalnız tek başına ("ara" ≠ "arası", "tem" ≠ "temizlik").
const MON = `(?:(?:${MONTHS.join("|")})(?:'?[a-z]{1,5})?|(?:${SHORT.join("|")})\\b\\.?)`;
const D = "(\\d{1,2})(?!\\d)";
const Y = "(?:\\s*(20\\d\\d)(?!\\d))?";
const SEP = "\\s*(?:-|/|ile|ila|ve|to)?\\s*";
const NUM = "(\\d{1,2})[./](\\d{1,2})(?:[./](20\\d\\d|\\d\\d))?(?![\\d.])";

type DayRef = [month: number, day: number, year?: number | undefined];
type Range = { from: DayRef; to: DayRef };
const monthOf = (s: string) => {
  const full = MONTHS.findIndex((m) => s.startsWith(m));
  return (full >= 0 ? full : SHORT.findIndex((m) => s.startsWith(m))) + 1;
};
const n = (s: string | undefined) => (s === undefined ? undefined : Number(s));
const yearOf = (s: string | undefined) =>
  s === undefined ? undefined : s.length === 2 ? 2000 + Number(s) : Number(s);

/** Sıra önemli: en ayrıntılı kalıp önce denenir. */
const PATTERNS: { re: string; read: (m: string[]) => Range }[] = [
  {
    // 15.04.2027 - 30.04.2027
    re: `${NUM}${SEP}${NUM}`,
    read: ([, d1, m1, y1, d2, m2, y2]) => ({
      from: [Number(m1), Number(d1), yearOf(y1)],
      to: [Number(m2), Number(d2), yearOf(y2)],
    }),
  },
  {
    // 15 Nisan (2027) - 30 Nisan (2027)
    re: `${D}\\s*(${MON})${Y}${SEP}${D}\\s*(${MON})${Y}`,
    read: ([, d1, a, y1, d2, b, y2]) => ({
      from: [monthOf(a ?? ""), Number(d1), n(y1)],
      to: [monthOf(b ?? ""), Number(d2), n(y2)],
    }),
  },
  {
    // 15 - 30 Nisan
    re: `${D}${SEP}${D}\\s*(${MON})${Y}`,
    read: ([, d1, d2, a, y]) => ({
      from: [monthOf(a ?? ""), Number(d1), n(y)],
      to: [monthOf(a ?? ""), Number(d2), n(y)],
    }),
  },
  {
    // Nisan 15 - 30
    re: `(${MON})\\s*${D}\\s*(?:-|/|ile|ila)\\s*${D}`,
    read: ([, a, d1, d2]) => ({
      from: [monthOf(a ?? ""), Number(d1)],
      to: [monthOf(a ?? ""), Number(d2)],
    }),
  },
  {
    // Temmuz - Ağustos (aylar bütün)
    re: `(${MON})\\s*(?:-|/|ve|ile|ila)\\s*(${MON})${Y}`,
    read: ([, a, b, y]) => ({
      from: [monthOf(a ?? ""), 1, n(y)],
      to: [monthOf(b ?? ""), 31, n(y)],
    }),
  },
  {
    // 31 Aralık (tek gece)
    re: `${D}\\s*(${MON})${Y}`,
    read: ([, d, a, y]) => ({
      from: [monthOf(a ?? ""), Number(d), n(y)],
      to: [monthOf(a ?? ""), Number(d), n(y)],
    }),
  },
  {
    // Temmuz (bütün ay)
    re: `(${MON})${Y}`,
    read: ([, a, y]) => ({
      from: [monthOf(a ?? ""), 1, n(y)],
      to: [monthOf(a ?? ""), 31, n(y)],
    }),
  },
];
const COMPILED = PATTERNS.map((p) => ({ ...p, rx: new RegExp(`(?<![\\d.a-z])${p.re}`, "g") }));

interface Found {
  start: number;
  end: number;
  range: Range;
}
/** Satırdaki tarih aralıkları (en soldaki, eşitse en ayrıntılı kalıp). */
function findRanges(line: string): Found[] {
  const out: Found[] = [];
  let at = 0;
  for (;;) {
    let best: Found | null = null;
    for (const { rx, read } of COMPILED) {
      rx.lastIndex = at;
      const m = rx.exec(line);
      if (m && (!best || m.index < best.start))
        best = { start: m.index, end: m.index + m[0].length, range: read([...m]) };
    }
    if (!best) return out;
    out.push(best);
    at = best.end;
  }
}

const CURRENCY: [RegExp, Currency][] = [
  [/₺|\btl\b|\btry\b|\blira/, "TRY"],
  [/€|\beuro?\b|\bavro\b/, "EUR"],
  [/\$|\busd\b|\bdolar/, "USD"],
  [/£|\bgbp\b|\bsterlin/, "GBP"],
];
const currencyOf = (s: string): Currency | null => CURRENCY.find(([re]) => re.test(s))?.[1] ?? null;
const UNIT =
  "₺|€|\\$|£|tl\\b|try\\b|lira\\w*|euro\\w*|eur\\b|avro|usd\\b|dolar\\w*|gbp\\b|sterlin\\w*";

interface Amount {
  minor: number;
  currency: Currency | null;
  /** Para birimi veya "bin" yazılmış: kesin tutar. */
  sure: boolean;
}
/** Metindeki tutarlar: "3.500 TL", "₺3500", "5 bin", "4,5 bin", "10k", "8.500,00". */
function findAmounts(text: string): Amount[] {
  const out: Amount[] = [];
  const rx = new RegExp(
    `(₺|€|\\$|£)?\\s*(?<![\\d%.,])(\\d+(?:[.,]\\d+)*)\\s*(bin\\b|k\\b)?\\s*(${UNIT})?(?!\\s*%)`,
    "g",
  );
  for (const m of text.matchAll(rx)) {
    const raw = m[2] ?? "";
    let minor: number;
    if (m[3]) minor = Math.round(Number(raw.replace(",", ".")) * 100_000);
    else {
      const amount = parseAmount(/^\d{1,3}(,\d{3})+$/.test(raw) ? raw.replaceAll(",", "") : raw);
      minor = amount ? amountToMinor(amount) : NaN;
    }
    const sure = Boolean(m[1] ?? m[3] ?? m[4]);
    // Birimsiz küçük sayı tutar değildir (gece, kişi, oda sayısı).
    if (!Number.isFinite(minor) || minor <= 0 || (!sure && minor < 10_000)) continue;
    out.push({ minor, currency: currencyOf(`${m[1] ?? ""} ${m[4] ?? ""}`), sure });
  }
  return out;
}

type Unit = "night" | "week";
/** Tutarın neyin fiyatı olduğu, yazılış sırasıyla ("gecelik … haftalık …"). */
const unitsOf = (s: string): Unit[] =>
  [
    ...s.matchAll(
      /\b7\s*(?:gece|gun)[a-z']*|\bhaft(?!a ?(?:sonu|ici))[a-z']*|\b(?:gecel|gunlu)[a-z']*/g,
    ),
  ].map((m) => (/^(?:7|haft)/.test(m[0]) ? "week" : "night"));
/** Panelde karşılığı olmayan fiyatlar: gecelik sanılıp yanlış girilmesin. */
const UNSUPPORTED = /\bayli[kg]|\bhafta ?(?:sonu|ici)|\bsezonluk|\byilli[kg]/;

/** Haftalık → gecelik: 7'ye bölünür, küsurat tam liraya yukarı yuvarlanır. */
export const nightlyFromWeekly = (minor: number) => Math.ceil(minor / 700) * 100;

const fold = (s: string) =>
  s
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
const clean = (s: string) =>
  fold(
    s
      .replace(/\p{Extended_Pictographic}/gu, " ")
      .replace(/\u200d|\ufe0f|\u20e3|\u200e|\u200f|\u2060/g, " ")
      .replace(/[*_~`|•·►▪]/g, " ")
      .replace(/[’‘´]/g, "'")
      .replace(/[‐‑‒–—―−]/g, "-"),
  )
    .replace(/-{2,}/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** WhatsApp'tan kopyalanan mesajın başındaki saat ve isim ("[21:36, 24.12.2026] Ahmet:") ve telefon numaraları. */
const strip = (line: string) =>
  line
    .replace(/^\s*\[[^\]]*\d{1,2}[:.]\d{2}[^\]]*\]\s*(?:[^:]{1,40}:)?/, " ")
    .replace(/(?<!\d)(?:\+?90|0)?[\s-]?\(?5\d{2}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}(?!\d)/g, " ");

const TERM = {
  cleaning: /temizlik/,
  deposit: /depozito|depozit|hasar/,
  commission: /komisyon/,
  prepayment: /on ?odeme|kapora/,
  pool: /havuz.{0,12}isit|isitma/,
  minimum: /\bmin[a-z]*\b|\ben az\b/,
};
const NIGHTS = /(\d{1,3})\s*(?:gece|gun)/;

/** Şart satırı; bir şey okunduysa true. */
function readTerm(line: string, t: MessageTerms, fallback: Currency): boolean {
  // Aya özel şart ("temmuzda en az 7 gece") ya da birden çok gece sayısı villanın tek alanına sığmaz.
  if (findRanges(line).length) return false;
  if (new Set([...line.matchAll(/(\d{1,3})\s*gece/g)].map((m) => m[1])).size > 1) return false;
  const amounts = findAmounts(line.replace(/\d+\s*(?:gece|gun)[a-z']*/g, " "));
  const first = amounts.find((a) => a.sure) ?? amounts[0];
  const money = first ? { minor: first.minor, currency: first.currency ?? fallback } : null;
  const pct = /(?:%|yuzde)\s*(\d{1,2}(?:[.,]\d+)?)|(\d{1,2}(?:[.,]\d+)?)\s*%/.exec(line);
  const percent = pct ? Number((pct[1] ?? pct[2] ?? "").replace(",", ".")) : null;
  const nights = n(NIGHTS.exec(line)?.[1]);
  if (TERM.cleaning.test(line)) {
    if (!money) return false;
    t.cleaningFee = money;
    // "7 gece altı temizlik ücreti 4.000" ve "7 gece ve üzeri ücretsiz" aynı anlama gelir: 7'den itibaren yok.
    if (nights && /alti|altinda|asagi|kisa|\baz\b|ucretsiz|alinmaz|uzeri|ustu/.test(line))
      t.cleaningWaivedFromNights = nights;
    return true;
  }
  if (TERM.commission.test(line)) {
    const plain = percent ?? n(/komisyon\D*(\d{1,2})(?![\d.,])/.exec(line)?.[1]);
    if (plain === null || plain === undefined || plain > 100) return false;
    t.commissionPercent = plain;
    return true;
  }
  if (TERM.prepayment.test(line)) {
    if (percent === null || percent > 100) return false;
    t.prepaymentPercent = percent;
    return true;
  }
  if (TERM.pool.test(line)) {
    // Alan gecelik ücrettir: haftalık/aylık yazılan tutar yanlış girilmesin.
    if (!money || /hafta|aylik/.test(line)) return false;
    t.poolHeatingFee = money;
    return true;
  }
  if (TERM.deposit.test(line)) {
    if (!money) return false;
    t.deposit = money;
    return true;
  }
  if (nights && (TERM.minimum.test(line) || /kiralan|konaklama/.test(line))) {
    t.minimumStayNights = nights;
    return true;
  }
  return false;
}
const UNDER_NIGHTS = /\d+\s*gece[a-z']*\s+(?:alti|asagi|ve uzeri|uzeri|ustu)/;
/** Defterde iki satıra bölünmüş not: "Minimum kiralama / süresi: 3 gece", "7 gece altı … / temizlik ücreti: 4.000". */
function joinWrapped(lines: string[]): string[] {
  const out: string[] = [];
  for (const line of lines) {
    const prev = clean(out.at(-1) ?? "");
    const cur = clean(line);
    const keyword = Object.values(TERM).some((re) => re.test(prev));
    const valueNext = /[\d?]/.test(cur) && !termCount(cur) && !findRanges(cur).length;
    const underNights = UNDER_NIGHTS.test(prev);
    if (
      (keyword && !/[\d?]/.test(prev) && valueNext && !UNDER_NIGHTS.test(cur)) ||
      (underNights && !keyword && TERM.cleaning.test(cur) && !/\d\s*gece/.test(cur))
    )
      out[out.length - 1] = `${out.at(-1) ?? ""} ${line}`;
    else out.push(line);
  }
  return out;
}
const termCount = (line: string) => Object.values(TERM).filter((re) => re.test(line)).length;

const iso = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const toIdx = (s: string) => Math.round(Date.parse(`${s}T00:00:00Z`) / DAY);
const show = (s: string) => `${Number(s.slice(8))}.${s.slice(5, 7)}.${s.slice(0, 4)}`;

type Priced = Amount & { unit: Unit | null };
interface Row {
  first: string;
  last: string;
  minor: number;
  currency: Currency | null;
  /** null: satırda yazmıyor, mesajın genelinden alınır. */
  unit: Unit | null;
}

export function parsePriceMessage(
  text: string,
  options: { today: string; currency?: Currency; year?: number | undefined },
): MessageResult {
  const lines = joinWrapped(text.split(/\r?\n/).map(strip));
  const terms: MessageTerms = {};
  const notes: string[] = [];
  const errors: string[] = [];
  const unread: string[] = [];
  const fallback = currencyOf(clean(text)) ?? options.currency ?? "TRY";

  const written = /(?<!\d)20[2-9]\d(?!\d)/.exec(
    lines.join("\n").replace(/\d{1,3}([.,]\d{3})+/g, " "),
  )?.[0];
  const thisYear = Number(options.today.slice(0, 4));
  let year = written ? Number(written) : (options.year ?? 0);
  const resolve = (part: Range["from"], fallbackYear: number): string | null => {
    const [m, d, y = fallbackYear] = part;
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    return iso(y, m, Math.min(d, lastDay(y, m)));
  };

  const rows: Row[] = [];
  let general: Unit[] = []; // "Haftalık fiyatlarımız" gibi başlıklar
  let open: { range: Range; raw: string }[] = []; // tarihi yazılmış, tutarı sonraki satırda beklenen
  let month: number | null = null; // "Haziran" başlığı altındaki "1-15 6.500" satırları için
  let lastMonth = 0;

  /** Metindeki gecelik tutar; yalnız haftalık yazılmışsa o. İkisi birden varsa gecelik esas alınır. */
  const priceIn = (source: string, raw: string): Priced | null => {
    const amounts = findAmounts(
      source.replace(/\d+\s*(?:gece|gun)[a-z']*/g, " ").replace(/^\s*20\d\d(?![\d.,])/, " "),
    );
    const own = unitsOf(source);
    const units = own.length ? own : general;
    if (amounts.length > 1 && units.length === amounts.length) {
      const at = Math.max(0, units.indexOf("night"));
      const amount = amounts[at];
      return amount ? { ...amount, unit: units[at] ?? null } : null;
    }
    // "6.500 TL, haftalık 40.000 TL": iki tutardan yalnız biri adlandırılmış; küçüğü geceliktir.
    if (amounts.length === 2 && own.length === 1) {
      const [low] = [...amounts].sort((a, b) => a.minor - b.minor);
      return low ? { ...low, unit: "night" } : null;
    }
    const amount = amounts.find((a) => a.sure) ?? amounts[0];
    if (!amount) return null;
    if (amounts.length > 1) notes.push(`“${raw}”: birden fazla tutar var, ilki alındı.`);
    return { ...amount, unit: own[0] ?? null };
  };

  const place = (range: Range, raw: string, amount: Priced) => {
    const m = range.from[0];
    if (!year) {
      // Yıl hiç yazmıyor: ilk dönemin bitmediği en yakın yıl.
      const end = resolve(range.to, thisYear);
      year = end && end >= options.today ? thisYear : thisYear + 1;
    }
    // Aralık'tan sonra Ocak geliyorsa yeni yıla geçilmiştir.
    if (!range.from[2] && lastMonth - m >= 6) year += 1;
    const first = resolve(range.from, year);
    const fromYear = first ? Number(first.slice(0, 4)) : year;
    let last = resolve(range.to, range.to[2] ?? fromYear);
    if (first && last && last < first && range.from[0] > range.to[0])
      last = resolve([range.to[0], range.to[1]], fromYear + 1);
    if (!first || !last || last < first) {
      unread.push(raw);
      return;
    }
    if (range.to[1] !== Number(last.slice(8)) && !(range.from[1] === 1 && range.to[1] === 31))
      notes.push(`“${raw}”: ay ${Number(last.slice(8))} çektiği için son gün ona göre alındı.`);
    lastMonth = m;
    rows.push({ first, last, minor: amount.minor, currency: amount.currency, unit: amount.unit });
  };

  for (const rawLine of lines) {
    const raw = rawLine.replace(/[*|]/g, " ").replace(/\s+/g, " ").trim();
    const line = clean(rawLine);
    if (!/[a-z\d]/.test(line)) continue;
    // Fotoğraf okuyucusu emin olamadığı rakama ? koyar: o satır girilmez, kullanıcı düzeltir.
    if (/[\d.,]\?|\?[.,]?\d|\?\s*-|-\s*\?/.test(line)) {
      unread.push([...open.map((o) => o.raw), raw].filter(Boolean).join(" "));
      open = [];
      continue;
    }

    let found = findRanges(line);
    const priced = found.length > 0 && TERM.minimum.test(line) && termCount(line) === 1;
    if (termCount(line) > 0 && !(priced && findAmounts(line).some((a) => a.sure))) {
      // Tek satırda birden çok şart: "depozito 5 bin, temizlik 4.000"
      const parts =
        termCount(line) > 1
          ? line.split(/;|,(?!\d)|\.\s|\s\/\s|\s-\s|\sve\s(?!uzeri|ustu)/)
          : [line];
      let ok = 0;
      for (const part of parts) if (readTerm(part, terms, fallback)) ok += 1;
      if (ok < Math.min(termCount(line), parts.length) && !readTerm(line, terms, fallback))
        unread.push(raw);
      else if (ok < parts.filter((p) => termCount(p) > 0).length) unread.push(raw);
      continue;
    }

    if (termCount(line) > 0)
      notes.push(`“${raw}”: fiyat alındı; yalnız bu döneme özel minimum gece girilemez.`);
    // Ay başlığı altındaki satır: "1-15 6.500"
    const bare = /^(\d{1,2})\s*-\s*(\d{1,2})(?![\d.])/.exec(line);
    if (!found.length && month && bare)
      found = [
        {
          start: 0,
          end: bare[0].length,
          range: { from: [month, Number(bare[1])], to: [month, Number(bare[2])] },
        },
      ];

    if (!found.length) {
      const amount = open.length
        ? priceIn(line.replace(/(?<!\d)20[2-9]\d(?!\d)/g, " "), raw)
        : null;
      if (amount) {
        if (UNSUPPORTED.test(line)) unread.push(...open.map((o) => `${o.raw} ${raw}`.trim()));
        else for (const o of open) place(o.range, o.raw, amount);
        open = [];
        month = null;
        continue;
      }
      // Yalnız gerçek fiyat başlığı: "7 gece altı kabul edilmez" gibi bir not bütün fiyatları haftalık yapmasın.
      const units = unitsOf(line.replace(/\b7\s*(?:gece|gun)(?!lik)[a-z']*/g, " "));
      const heading =
        /fiyat|ucret|tarih|donem|\btl\b/.test(line) || line.split(" ").length <= 2 ? units : [];
      if (heading.length && !findAmounts(line.replace(/20[2-9]\d/g, " ")).length) {
        general = heading;
        // Başlık fiyatlardan sonra yazılmışsa ("fiyatlar haftalıktır") öncekiler için de geçerlidir.
        if (heading.length === 1) for (const row of rows) row.unit ??= heading[0] ?? null;
      }
      const y = /^\D*(20[2-9]\d)\D*$/.exec(line)?.[1];
      if (y) {
        // "2027" ya da "Dönem 2027 Gecelik" başlığı: altındaki dönemlerin yılı
        year = Number(y);
        lastMonth = 0;
      } else if (heading.length && !/\d/.test(line.replace(/\b7\b/, " "))) continue;
      else if (readTerm(line, terms, fallback)) continue;
      else if (/\d/.test(line)) unread.push(raw);
      continue;
    }

    // Satırdaki her aralık kendinden sonraki tutarı alır; tutar başa yazılmışsa ("6.500 TL 1-15 Haziran") onu.
    if (UNSUPPORTED.test(line)) {
      unread.push(...open.flatMap((o) => (o.raw ? [o.raw] : [])), raw);
      open = [];
      continue;
    }
    const between = (i: number) => line.slice(found[i]?.end, found[i + 1]?.start ?? line.length);
    const before = line.slice(0, found[0]?.start);
    const lead = unitsOf(before);
    let waiting: Range[] = [];
    found.forEach((f, i) => {
      waiting.push(f.range);
      const amount = priceIn(between(i), raw);
      if (!amount) return;
      // "Haftalık 1-15 Haziran 28.950": birim tarihten önce yazılmış
      const priced = { ...amount, unit: amount.unit ?? lead[0] ?? null };
      for (const range of waiting) place(range, raw, priced);
      waiting = [];
    });
    const head = waiting.length === found.length ? priceIn(before, raw) : null;
    if (head) {
      const priced = { ...head, unit: head.unit ?? unitsOf(line)[0] ?? null };
      for (const range of waiting) place(range, raw, priced);
      waiting = [];
    }
    for (const o of open) unread.push(o.raw);
    open = [];
    if (waiting.length) {
      const only = found.length === 1 ? found[0] : undefined;
      const wholeMonth =
        only && new RegExp(`^\\W*${MON}(?:\\s*ayi)?\\s*(?:20\\d\\d)?\\W*$`).test(line);
      month = wholeMonth ? only.range.from[0] : month;
      if (only?.range.from[2]) year = only.range.from[2];
      open = waiting.map((range) => ({ range, raw: wholeMonth ? "" : raw }));
    }
  }
  for (const o of open) if (o.raw) unread.push(o.raw);

  // Dönemler uç uca aynı günü paylaşıyorsa ("1–15", "15–30") yazılan son gün çıkış günüdür.
  const byDate = [...rows].sort((a, b) => a.first.localeCompare(b.first));
  let shared = 0;
  for (const r of byDate)
    if (r.last > r.first && byDate.some((o) => o !== r && o.first === r.last && o.last > r.last)) {
      r.last = addDaysIso(r.last, -1);
      shared += 1;
    }
  if (shared)
    notes.push(
      "Dönemler aynı günde bitip başlıyor: o gün çıkış günü sayıldı, gecesi sonraki dönemin fiyatından.",
    );

  // Uzun dönemin içine yazılan kısa dönem (bayram, yılbaşı) o gecelerde geçerli olur.
  const byNight = new Map<number, Row>();
  const span = (r: Row) => toIdx(r.last) - toIdx(r.first);
  let nested = 0;
  for (const [i, r] of rows.entries())
    for (const o of rows.slice(i + 1)) {
      if (r.first > o.last || o.first > r.last) continue;
      const inside =
        (r.first >= o.first && r.last <= o.last) || (o.first >= r.first && o.last <= r.last);
      if (inside && span(r) !== span(o)) nested += 1;
      else
        errors.push(
          `Dönemler çakışıyor: ${show(r.first)} – ${show(r.last)} ile ${show(o.first)} – ${show(o.last)}.`,
        );
    }
  if (nested)
    notes.push(
      "İç içe yazılan dönemlerde kısa olan (ör. bayram) kendi gecelerinde geçerli sayıldı.",
    );
  for (const r of [...rows].sort((a, b) => span(b) - span(a)))
    for (let d = toIdx(r.first); d <= toIdx(r.last); d++) byNight.set(d, r);

  const periods: MessagePeriod[] = [];
  let prevRow: Row | null = null;
  let prevDay = 0;
  for (const [day, row] of [...byNight].sort((a, b) => a[0] - b[0])) {
    const date = new Date(day * DAY).toISOString().slice(0, 10);
    const cur = periods.at(-1);
    const weekly = (row.unit ?? general[0]) === "week";
    if (cur && prevRow === row && prevDay === day - 1) {
      cur.lastNight = date;
      cur.nights += 1;
    } else
      periods.push({
        firstNight: date,
        lastNight: date,
        nights: 1,
        nightlyMinor: weekly ? nightlyFromWeekly(row.minor) : row.minor,
        currency: row.currency ?? fallback,
        weeklyMinor: weekly ? row.minor : null,
      });
    prevRow = row;
    prevDay = day;
  }

  const gaps = periods.slice(1).flatMap((p, i) => {
    const before = periods[i];
    if (!before) return [];
    const from = addDaysIso(before.lastNight, 1);
    const to = addDaysIso(p.firstNight, -1);
    return from <= to ? [from === to ? show(from) : `${show(from)} – ${show(to)}`] : [];
  });
  if (gaps.length) notes.push(`Mesajda fiyatı olmayan ara geceler: ${gaps.join(", ")}.`);
  const past = periods.filter((p) => p.lastNight < options.today).length;
  if (past) notes.push(`${past} dönem geçmişte kalıyor. Yılı kontrol edin.`);

  return {
    periods: periods.filter((p) => isIsoDate(p.firstNight)),
    terms,
    yearGuessed: !written && rows.length > 0,
    year: periods[0] ? Number(periods[0].firstNight.slice(0, 4)) : year || thisYear,
    notes: [...new Set(notes)],
    errors,
    unread: [...new Set(unread)],
  };
}
