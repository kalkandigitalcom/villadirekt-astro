import { searchKey } from "./search.ts";

/**
 * OCR sonuçlarını birleştirme. Aynı fotoğraf farklı ayarlarla birkaç kez okunur; burada okumalar konuma göre
 * eşleştirilir ve her sayı oylanır. Okumaların çoğunluğu aynı sayıda anlaşmıyorsa yerine "?" yazılır: OCR yanlış
 * rakamı da emin göstererek verir, sessizce yanlış fiyat girmektense kullanıcıya bırakılır.
 */
export interface OcrWord {
  text: string;
  /** 0–100 */
  conf: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Satırın eğimi (dy/dx) ve genişliği: fotoğrafın eğikliği bundan bulunur. */
  slope: number;
  lw: number;
}

interface Atom {
  pass: number;
  num: boolean;
  text: string;
  conf: number;
  x: number;
  w: number;
  y: number;
  h: number;
}
interface Slot {
  num: boolean;
  text: string;
  x0: number;
  x1: number;
  y: number;
  h: number;
  money: boolean;
  /** Kaç okumada görüldü. */
  seen: number;
}

const MONTHS = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
];
/** Fiyat listesinde geçen kelimeler: bir iki harfi yanlış okunan kelime buna düzeltilir (sayılar asla). */
const WORDS = [
  "Aralığı", // "Tarih Aralığı" başlığı Aralık ayı sanılmasın
  ...MONTHS,
  "Haftalık",
  "Gecelik",
  "Fiyat",
  "Fiyatlar",
  "Minimum",
  "gece",
  "temizlik",
  "ücreti",
  "Depozito",
  "Komisyon",
  "kiralama",
  "süresi",
];

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next.push(
        Math.min(
          (row[j] ?? 0) + 1,
          (next[j - 1] ?? 0) + 1,
          (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
        ),
      );
    row = next;
  }
  return row[b.length] ?? 0;
}
export function repairWord(word: string): string {
  const key = searchKey(word);
  if (key.length < 4) return word;
  let best: { word: string; d: number } | null = null;
  for (const w of WORDS) {
    const d = distance(key, searchKey(w));
    if (!best || d < best.d) best = { word: w, d };
  }
  return best && best.d <= (key.length >= 6 ? 2 : 1) ? best.word : word;
}

const median = (list: number[]) => {
  const s = [...list].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
};

/** Kelimeyi sayı ve harf parçalarına ayırır ("1-14" → 1, 14; "28.000TL" → 28.000, TL). */
function atomsOf(words: OcrWord[], pass: number, slope: number): Atom[] {
  return words.flatMap((w) => {
    const len = Math.max(1, w.text.length);
    const unit = (w.x1 - w.x0) / len;
    const parts = w.text.matchAll(/%?\d+(?:[.,]\d+)*%?|[\p{L}₺€$£]+/gu);
    return [...parts].map((m) => {
      const width = m[0].length * unit;
      const x = w.x0 + m.index * unit + width / 2;
      const y = (w.y0 + w.y1) / 2 - slope * x;
      return {
        pass,
        num: /\d/.test(m[0]),
        text: m[0],
        conf: w.conf,
        x,
        w: width,
        y,
        h: w.y1 - w.y0,
      };
    });
  });
}

const digits = (t: string) => t.replace(/\D/g, "");

export function assembleOcr(passes: OcrWord[][]): string {
  const wide = passes.flat().filter((w) => w.lw > 400 && w.conf > 40);
  const slope = median(wide.map((w) => w.slope));
  const atoms = passes.flatMap((p, i) => atomsOf(p, i, slope));
  if (!atoms.length) return "";
  const size = median(atoms.filter((a) => a.conf > 60).map((a) => a.h)) || 40;

  // 1) Aynı yerdeki okumaları eşleştir
  const groups: { num: boolean; x: number; w: number; y: number; h: number; atoms: Atom[] }[] = [];
  for (const a of [...atoms].sort((p, q) => q.conf - p.conf)) {
    if (a.h > size * 3 || a.h < size * 0.25) continue;
    const g = groups.find(
      (g) =>
        g.num === a.num &&
        Math.abs(g.y - a.y) < size * 0.55 &&
        Math.abs(g.x - a.x) < Math.max(size * 0.4, Math.max(g.w, a.w) * 0.45) &&
        !g.atoms.some((o) => o.pass === a.pass && Math.abs(o.x - a.x) > size * 0.8),
    );
    if (g) g.atoms.push(a);
    else groups.push({ num: a.num, x: a.x, w: a.w, y: a.y, h: a.h, atoms: [a] });
  }

  // 2) Oyla
  const need = Math.max(2, Math.ceil(passes.length / 2));
  const slots = groups.flatMap((g): Slot[] => {
    const votes = new Map<string, { passes: Set<number>; conf: number; text: string }>();
    for (const a of g.atoms) {
      const key = g.num ? digits(a.text) + (a.text.includes("%") ? "%" : "") : searchKey(a.text);
      const v = votes.get(key) ?? { passes: new Set(), conf: 0, text: a.text };
      v.passes.add(a.pass);
      if (a.conf > v.conf) Object.assign(v, { conf: a.conf, text: a.text });
      votes.set(key, v);
    }
    const ranked = [...votes.values()].sort(
      (p, q) => q.passes.size - p.passes.size || q.conf - p.conf,
    );
    const top = ranked[0];
    const seen = new Set(g.atoms.map((a) => a.pass)).size;
    if (!top || seen < 2) return [];
    const at = { x0: g.x - g.w / 2, x1: g.x + g.w / 2, y: g.y, h: g.h, seen };
    if (!g.num) {
      const text = repairWord(top.text);
      // Çizim ve lekelerden çıkan sahte kelimeler yazıya karışmasın
      const known = WORDS.includes(text) || /^(?:tl|try|eur|euro|usd|[₺€$£])$/i.test(text);
      if (!known && (text.length < 3 || seen < need || top.conf < 60)) return [];
      return [{ ...at, num: false, text, money: false }];
    }
    const second = ranked[1]?.passes.size ?? 0;
    const agreed = top.passes.size >= need && second * 2 <= top.passes.size && top.conf >= 60;
    // "15.06" gibi günlü tarih tutar değildir.
    const big = digits(top.text).length >= 3 && !/^\d{1,2}\.\d{1,2}(?:\.\d{2,4})?$/.test(top.text);
    return [{ ...at, num: true, money: big, text: agreed ? top.text : big ? "?000" : "?" }];
  });

  // 3) Satırlara diz
  slots.sort((a, b) => a.y - b.y);
  const rows: Slot[][] = [];
  for (const s of slots) {
    const row = rows.at(-1);
    if (row && Math.abs(median(row.map((r) => r.y)) - s.y) < size * 0.6) row.push(s);
    else rows.push([s]);
  }

  // 4) Tablonun sağındaki notlar fiyat satırına karışmasın
  const main: string[] = [];
  const notes: string[] = [];
  const isMonth = (x: Slot | undefined) => Boolean(x && !x.num && MONTHS.includes(x.text));
  const day = (x: Slot | undefined) =>
    x && /^\d{1,2}$/.test(x.text) && Number(x.text) >= 1 && Number(x.text) <= 31 ? x.text : "?";
  /**
   * Fiyat satırı her zaman aynı düzende yazılır: "15 - 30 Nisan | 24.500 TL". Düşen gün "?" olur; yoksa
   * "1 - 31 Ağustos" yerine tek gün (31 Ağustos) girilirdi.
   */
  const priceRow = (row: Slot[], price: number): string => {
    const left = row.slice(0, price);
    const months = left.filter(isMonth);
    const daysBefore = (m: Slot, from: number) =>
      left.filter((x) => x.num && x.x0 < m.x0 && x.x0 > from).slice(-2);
    const [a, b] = [months[0], months.at(-1)];
    if (!a || !b) return textOf(row);
    const range =
      a === b
        ? (() => {
            const d = daysBefore(a, -Infinity);
            return `${day(d.at(-2))} - ${day(d.at(-1))} ${a.text}`;
          })()
        : `${day(daysBefore(a, -Infinity).at(-1))} ${a.text} - ${day(daysBefore(b, a.x0).at(-1))} ${b.text}`;
    return `${range} | ${textOf(row.slice(price))}`;
  };
  const textOf = (row: Slot[]) =>
    row
      // Aynı yere iki kelime okunmuşsa çok görüleni kalır
      .filter((x) => !row.some((o) => o !== x && !x.num && !o.num && overlap(o, x) && beats(o, x)))
      .map((x) => x.text)
      .join(" ");
  const overlap = (a: Slot, b: Slot) =>
    Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > Math.min(a.x1 - a.x0, b.x1 - b.x0) * 0.4;
  const beats = (a: Slot, b: Slot) =>
    a.seen > b.seen || (a.seen === b.seen && (a.x1 - a.x0 > b.x1 - b.x0 || a.x0 < b.x0));
  /** Başlıktaki okunamayan yıl atılır: panel yılı zaten sorar. */
  const plain = (row: Slot[]) => {
    const heading = row.some((x) => /^(?:Haftalık|Gecelik|Fiyat|Fiyatlar)$/.test(x.text));
    const kept = heading ? row.filter((x) => !(x.num && x.text.includes("?"))) : row;
    return kept.some((x) => x.num || WORDS.includes(x.text)) ? textOf(kept) : "";
  };
  for (const row of rows) {
    row.sort((a, b) => a.x0 - b.x0);
    const price = row.findIndex((s, i) => s.money && row.slice(0, i).some(isMonth));
    let cut = row.length;
    if (price >= 0)
      for (let i = price + 1; i < row.length; i++) {
        const gap = (row[i]?.x0 ?? 0) - (row[i - 1]?.x1 ?? 0);
        if (gap > size * 1.6) {
          cut = i;
          break;
        }
      }
    main.push(price >= 0 ? priceRow(row.slice(0, cut), price) : plain(row));
    if (cut < row.length) notes.push(plain(row.slice(cut)));
  }
  return [...main, ...notes].filter(Boolean).join("\n");
}
