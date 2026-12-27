import { normalizeSearchText } from "@villa/domain";

/**
 * VİLLA YAZISININ MALZEMESİ. Yazı yalnız buradaki bilgilerden kurulur; panelde olmayan bir şey yazıya giremez.
 * Katalog adları panelden değişebildiği için kayıtlar kimliğiyle değil, Türkçe adından tanınır. Tanınmayan
 * özellik kaybolmaz: `extras` içinde kendi adıyla geçer.
 */
export type TextLocale = "de" | "tr" | "en";
export const TEXT_LOCALES: readonly TextLocale[] = ["de", "tr", "en"];

/** Sıra önemlidir: ilk eşleşen kazanır (ör. "çift jakuzi" → jakuziden önce). */
const AMENITIES = {
  doubleJacuzzi: /cift jakuzi/,
  jacuzzi: /jakuzi|whirlpool|jacuzzi/,
  sauna: /sauna/,
  hamam: /hamam|turkisches bad|turkish bath/,
  gym: /spor salonu|fitness/,
  cinema: /sinema/,
  billiards: /bilardo/,
  tableTennis: /masa tenisi|ping ?pong/,
  foosball: /langirt/,
  playground: /oyun alani|oyun parki/,
  bbq: /barbeku|mangal/,
  garden: /bahce/,
  terrace: /teras|veranda/,
  balcony: /balkon/,
  fireplace: /somine/,
  ac: /klima/,
  wifi: /wi ?fi|internet|kablosuz/,
  tv: /televizyon|\btv\b/,
  dishwasher: /bulasik mak/,
  washer: /camasir mak/,
  appliances: /beyaz esya/,
  linen: /havlu|carsaf/,
  hairdryer: /sac kurutma/,
  parking: /otopark/,
  generator: /jenerator/,
} as const;
export type Amenity = keyof typeof AMENITIES;

const TRAITS = {
  conservative: /muhafazakar|korunakli/,
  seaView: /deniz manzara/,
  natureView: /doga manzara/,
  honeymoon: /balayi/,
  luxury: /luks/,
  bigFamily: /genis aile|kalabalik aile/,
  bungalow: /bungalov/,
  apartment: /\bapart/,
  petsWelcome: /evcil hayvan izinli|evcil hayvan kabul edilir/,
} as const;
export type Trait = keyof typeof TRAITS;

const RULES = {
  noSmoking: /sigara icilmez/,
  noPets: /evcil hayvan (kabul edilmi|kabul edilmez|yasak)/,
  noParties: /parti/,
  babies: /bebek/,
  children: /cocuklara uygun/,
} as const;
export type Rule = keyof typeof RULES;

const INCLUDED = {
  cleaning: /temizli/,
  poolCare: /havuz.*bakim|bahce.*bakim/,
  internet: /internet|wi ?fi/,
  water: /\bsu\b/,
  power: /elektrik/,
  gas: /gaz/,
} as const;
export type Included = keyof typeof INCLUDED;

const PLACES = {
  sea: /^deniz/,
  beach: /plaj/,
  center: /merkez/,
  market: /market/,
  restaurant: /restoran|restaurant/,
  airportAntalya: /havaalani.*antalya|antalya.*havaalani/,
  airportDalaman: /havaalani.*dalaman|dalaman.*havaalani/,
  bus: /otobus|terminal/,
} as const;
export type Place = keyof typeof PLACES;

export type Names = Partial<Record<string, string>>;
export interface Dims {
  width: number | null;
  length: number | null;
  depth: number | null;
}

/** Panelden gelen ham bilgi (kimlikler adlara çözülmüş). */
export interface VillaTextInput {
  villaId: string;
  title: string;
  guests: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  /** Kökten yaprağa bölge adları (Türkçe). */
  region: string[];
  types: Names[];
  features: Names[];
  rules: Names[];
  inclusions: Names[];
  bedroomLayout: { double: number; single: number; count: number }[] | null;
  bathroomLayout: { bath: "ensuite" | "shared"; count: number }[] | null;
  pools: {
    kind: "main" | "indoor" | "child";
    widthM: number | null;
    lengthM: number | null;
    depthM: number | null;
    sheltered: boolean;
  }[];
  distances: { place: Names; value: number; unit: "km" | "m" }[];
  checkInTime: string | null;
  checkOutTime: string | null;
}

export interface Facts {
  id: string;
  name: string;
  guests: number | null;
  bedrooms: number | null;
  bathrooms: number | null;
  place: { leaf: string; parent: string | null; center: boolean; keys: string[] } | null;
  traits: Set<Trait>;
  amenities: Amenity[];
  extras: Names[];
  sheltered: boolean;
  pools: { main?: Dims; indoor?: Dims; child?: Dims };
  heatedIndoor: boolean;
  /** Aynı düzendeki odalar bir arada: odadaki çift/tek yatak sayısı ve oda sayısı. */
  beds: { double: number; single: number; count: number }[] | null;
  ensuite: number;
  rules: Set<Rule>;
  included: Included[];
  distances: { key: Place | null; name: Names; value: number; unit: "km" | "m" }[];
  checkIn: string | null;
  checkOut: string | null;
}

const trName = (n: Names) => n["tr"] ?? n["de"] ?? n["en"] ?? "";
function match<K extends string>(table: Record<K, RegExp>, name: string): K | null {
  const text = normalizeSearchText(name);
  for (const key of Object.keys(table) as K[]) if (table[key].test(text)) return key;
  return null;
}

/** Eski sistemden kalan "&amp;#039;" gibi (birkaç kat) kaçışları çözer. */
export function decodeEntities(raw: string): string {
  let text = raw;
  for (let i = 0; i < 6 && /&(#\d+|#x[\da-f]+|amp|quot|apos|lt|gt|nbsp);/i.test(text); i++)
    text = text
      .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
      .replace(/&#x([\da-f]+);/gi, (_, n: string) =>
        String.fromCodePoint(Math.min(parseInt(n, 16), 0x10ffff)),
      )
      .replace(/&nbsp;/gi, " ")
      .replace(/&quot;/gi, '"')
      .replace(/&apos;/gi, "'")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&amp;/gi, "&");
  return text;
}

/** "VİLLA GOLD MOON" → "Villa Gold Moon", "Villa kay" → "Villa Kay"; karışık yazılmış ada dokunulmaz. */
export function displayName(raw: string): string {
  const title = decodeEntities(raw).replace(/\s+/g, " ").trim();
  const shouting = title.length > 4 && title === title.toLocaleUpperCase("tr-TR");
  return title
    .split(" ")
    .map((w) => {
      if (shouting && /\p{L}{2}/u.test(w)) {
        // Yabancı adlarda "I" noktalı olmalı (MOONLIGHT → Moonlight); "İ" zaten doğru iner.
        const lower = /[ÇĞŞÖÜ]/.test(w)
          ? w.toLocaleLowerCase("tr-TR")
          : w.replace(/İ/g, "i").toLowerCase();
        return (
          lower.charAt(0).toLocaleUpperCase(lower.startsWith("i") ? "en" : "tr-TR") + lower.slice(1)
        );
      }
      return /^\p{Ll}/u.test(w) ? w.charAt(0).toLocaleUpperCase("tr-TR") + w.slice(1) : w;
    })
    .join(" ");
}

/** Tek başına tanınan yerler; bunların yanına "Kaş yakınında" gibi bir üst bölge yazılmaz. */
export const KNOWN = new Set([
  "kas",
  "kalkan",
  "patara",
  "fethiye",
  "oludeniz",
  "gocek",
  "bodrum",
  "dalaman",
  "demre",
]);

function placeOf(region: string[]): Facts["place"] {
  const names = region.map((r) => decodeEntities(r).trim()).filter(Boolean);
  if (!names.length) return null;
  const center = names.length > 1 && normalizeSearchText(names.at(-1)) === "merkez";
  if (center) names.pop();
  const leaf = names.at(-1) ?? "";
  const parent = names.at(-2) ?? null;
  const known = KNOWN.has(normalizeSearchText(leaf));
  // İl adı (kök) "Antalya yakınında" diye yazılmaz.
  return {
    leaf,
    parent: known || names.length < 3 ? null : parent,
    center,
    keys: names.map((n) => normalizeSearchText(n)).reverse(),
  };
}

const sane = (n: number | null, max: number) => (n !== null && n > 0 && n <= max ? n : null);
const positive = (n: number | null) => (n !== null && n > 0 ? n : null);

export function factsOf(input: VillaTextInput): Facts {
  const amenities = new Set<Amenity>();
  const traits = new Set<Trait>();
  const extras: Names[] = [];
  const pools: Facts["pools"] = {};
  let sheltered = input.pools.some((p) => p.sheltered);
  let heatedIndoor = false;
  const dims = (p: VillaTextInput["pools"][number] | undefined): Dims => ({
    width: sane(p?.widthM ?? null, 60),
    length: sane(p?.lengthM ?? null, 60),
    depth: sane(p?.depthM ?? null, 5),
  });
  for (const kind of ["main", "indoor", "child"] as const) {
    const pool = input.pools.find((p) => p.kind === kind);
    if (pool) pools[kind] = dims(pool);
  }
  /** Havuzla ilgili tip ve özellikler ayrı bir özellik değil, havuzun bilgisidir. */
  const poolFact = (name: string): boolean => {
    const text = normalizeSearchText(name);
    if (/kapali havuz/.test(text)) {
      pools.indoor ??= dims(undefined);
      if (/isitma/.test(text)) heatedIndoor = true;
      return true;
    }
    if (/cocuk havuz/.test(text)) {
      pools.child ??= dims(undefined);
      return true;
    }
    if (/korunakli havuz/.test(text)) {
      sheltered = true;
      return true;
    }
    return false;
  };
  for (const t of input.types) {
    const name = trName(t);
    if (poolFact(name)) continue;
    if (/oyun alan/.test(normalizeSearchText(name))) amenities.add("playground");
    const trait = match(TRAITS, name);
    if (trait) traits.add(trait);
  }
  for (const f of input.features) {
    const name = trName(f);
    if (poolFact(name)) continue;
    const text = normalizeSearchText(name);
    // Konum ve manzara özellik listesinde değil, ilgili cümlede geçer.
    if (/deniz manzara/.test(text)) traits.add("seaView");
    else if (/doga manzara/.test(text)) traits.add("natureView");
    else if (/merkezi konum/.test(text)) continue;
    else {
      const key = match(AMENITIES, name);
      if (key) amenities.add(key);
      else if (name) extras.push(f);
    }
  }
  if (amenities.has("doubleJacuzzi")) amenities.delete("jacuzzi");
  const rules = new Set<Rule>();
  for (const r of input.rules) {
    const key = match(RULES, trName(r));
    if (key) rules.add(key);
  }
  if (rules.has("noPets")) traits.delete("petsWelcome");
  const included = [...new Set(input.inclusions.flatMap((i) => match(INCLUDED, trName(i)) ?? []))];
  const beds: NonNullable<Facts["beds"]> = [];
  for (const b of input.bedroomLayout ?? []) {
    const same = beds.find((x) => x.double === b.double && x.single === b.single);
    if (same) same.count += b.count;
    else beds.push({ ...b });
  }
  const rooms = beds.reduce((n, b) => n + b.count, 0);
  return {
    id: input.villaId,
    name: displayName(input.title),
    guests: positive(input.guests),
    bedrooms: positive(input.bedrooms),
    bathrooms: positive(input.bathrooms),
    place: placeOf(input.region),
    traits,
    amenities: (Object.keys(AMENITIES) as Amenity[]).filter((a) => amenities.has(a)),
    extras,
    sheltered,
    pools,
    heatedIndoor,
    // Oda kartları toplam oda sayısını aşıyorsa güvenilmez, yazılmaz.
    beds: rooms && (!input.bedrooms || rooms <= input.bedrooms) ? beds : null,
    ensuite: (input.bathroomLayout ?? [])
      .filter((b) => b.bath === "ensuite")
      .reduce((n, b) => n + b.count, 0),
    rules,
    included,
    distances: input.distances
      .filter((d) => d.value > 0)
      .map((d) => ({ ...d, key: match(PLACES, trName(d.place)), name: d.place })),
    checkIn: input.checkInTime,
    checkOut: input.checkOutTime,
  };
}

/** Yazıyı zenginleştirecek eksikler (panelde gösterilir). */
export function missingOf(f: Facts): string[] {
  return [
    f.place ? null : "Bölge",
    f.guests ? null : "Kişi sayısı",
    f.bedrooms ? null : "Yatak odası sayısı",
    Object.keys(f.pools).length ? null : "Havuz bilgisi (Odalar ve havuz adımı)",
    f.amenities.length ? null : "Özellikler (WiFi, barbekü, bahçe, jakuzi…)",
    f.beds ? null : "Yatak odası düzeni (Odalar ve havuz adımı)",
    f.distances.length ? null : "Mesafeler (deniz, market, havaalanı…)",
    f.checkIn || f.checkOut ? null : "Giriş ve çıkış saati (Kurallar adımı)",
  ].filter((x): x is string => x !== null);
}

const HINTS: { label: string; pattern: RegExp; known: (f: Facts) => boolean }[] = [
  {
    label: "Jakuzi",
    pattern: /jakuzi|jacuzzi|whirlpool/,
    known: (f) => f.amenities.includes("jacuzzi") || f.amenities.includes("doubleJacuzzi"),
  },
  { label: "Sauna", pattern: /sauna/, known: (f) => f.amenities.includes("sauna") },
  { label: "Hamam", pattern: /hamam/, known: (f) => f.amenities.includes("hamam") },
  {
    label: "Korunaklı havuz",
    pattern: /korunakli|nicht einsehbar|disaridan gorunmeyen|disaridan gorunmez/,
    known: (f) => f.sheltered,
  },
  {
    label: "Deniz manzarası",
    pattern: /deniz manzara|deniz ve doga manzara|meerblick|sea view/,
    known: (f) => f.traits.has("seaView"),
  },
  {
    label: "Doğa manzarası",
    pattern: /doga manzara/,
    known: (f) => f.traits.has("natureView"),
  },
  {
    label: "Kapalı havuz",
    pattern: /kapali havuz|innenpool|indoor pool/,
    known: (f) => Boolean(f.pools.indoor),
  },
  {
    label: "Çocuk havuzu",
    pattern: /cocuk havuz|kinderpool|kinderbecken/,
    known: (f) => Boolean(f.pools.child),
  },
  {
    label: "Bahçe",
    pattern: /bahce|garten\b/,
    known: (f) => f.amenities.includes("garden"),
  },
  {
    label: "Barbekü",
    pattern: /barbeku|mangal|\bgrill/,
    known: (f) => f.amenities.includes("bbq"),
  },
  {
    label: "Teras",
    pattern: /teras/,
    known: (f) => f.amenities.includes("terrace"),
  },
  {
    label: "Şömine",
    pattern: /somine|kamin/,
    known: (f) => f.amenities.includes("fireplace"),
  },
];

/** Eski yazıda geçen ama panelde işaretli olmayan bilgiler: işaretlenmezse yeni yazıda kaybolur. */
export function hintsOf(f: Facts, oldTexts: string[]): string[] {
  const text = normalizeSearchText(
    oldTexts.map((t) => decodeEntities(t).replace(/<[^>]+>/g, " ")).join(" "),
  );
  return HINTS.filter((h) => h.pattern.test(text) && !h.known(f)).map((h) => h.label);
}
