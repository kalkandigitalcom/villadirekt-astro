import type { Amenity, Dims, Facts, Included, Place } from "./facts.ts";
import {
  fit,
  joinWith,
  nameIn,
  placeNotes,
  say,
  type Pick,
  type Section,
  type Written,
} from "./text.ts";

const and = joinWith("und");
const WORDS = "null ein zwei drei vier fünf sechs sieben acht neun zehn elf zwölf".split(" ");
/** "drei Schlafzimmer" / "ein Schlafzimmer" (Nominativ und Akkusativ sind hier gleich). */
const rooms = (n: number, noun: string) => `${WORDS[n] ?? n} ${noun}`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const num = (n: number) => String(n).replace(".", ",");
const people = (n: number) => (n === 1 ? "eine Person" : `${n} Personen`);

const AMENITY: Record<Amenity, string> = {
  doubleJacuzzi: "ein Whirlpool für zwei",
  jacuzzi: "ein Whirlpool",
  sauna: "eine Sauna",
  hamam: "ein türkisches Bad",
  gym: "ein Fitnessraum",
  cinema: "ein Kinoraum",
  billiards: "ein Billardtisch",
  tableTennis: "eine Tischtennisplatte",
  foosball: "ein Tischkicker",
  playground: "ein Spielbereich für Kinder",
  bbq: "ein Grillplatz",
  garden: "ein Garten",
  terrace: "eine Terrasse",
  balcony: "ein Balkon",
  fireplace: "ein Kamin",
  ac: "eine Klimaanlage",
  wifi: "WLAN",
  tv: "ein Fernseher",
  dishwasher: "eine Spülmaschine",
  washer: "eine Waschmaschine",
  appliances: "Haushaltsgeräte",
  linen: "Bettwäsche und Handtücher",
  hairdryer: "ein Haartrockner",
  parking: "ein Außenparkplatz",
  generator: "ein Stromgenerator",
};
const INCLUDED: Record<Included, string> = {
  cleaning: "die Reinigung vor der Ankunft",
  poolCare: "die Pool- und Gartenpflege",
  internet: "das Internet",
  water: "Wasser",
  power: "Strom",
  gas: "Gas",
};
const PLACE: Record<Place, string> = {
  sea: "Meer",
  beach: "Strand",
  center: "Zentrum",
  market: "Supermarkt",
  restaurant: "Restaurant",
  airportAntalya: "Flughafen Antalya",
  airportDalaman: "Flughafen Dalaman",
  bus: "Busbahnhof",
};

const has = (f: Facts, keys: Amenity[]) =>
  keys.filter((k) => f.amenities.includes(k)).map((k) => AMENITY[k]);
/** Zwei Dinge oder ein Plural → Verb im Plural. */
const verb = (items: string[], one: string, many: string) =>
  items.length > 1 || /^(Bettwäsche|Haushaltsgeräte)/.test(items[0] ?? "") ? many : one;

const size = (d: Dims) =>
  d.width && d.length
    ? `${num(Math.max(d.width, d.length))} × ${num(Math.min(d.width, d.length))} m`
    : null;

function where(f: Facts): string {
  if (!f.place) return "an der türkischen Mittelmeerküste";
  if (f.place.center) return `im Zentrum von ${f.place.leaf}`;
  if (/yarımadası$/i.test(f.place.leaf))
    return `auf der Halbinsel ${f.place.leaf.replace(/\s*yarımadası$/i, "")}`;
  return `in ${f.place.leaf}${f.place.parent ? ` bei ${f.place.parent}` : ""}`;
}

export function writeGerman(f: Facts, pick: Pick): Written {
  const n = f.name;
  const at = where(f);
  const house = f.traits.has("bungalow")
    ? { a: "ein Bungalow", the: "Der Bungalow" }
    : f.traits.has("apartment")
      ? { a: "eine Ferienwohnung", the: "Die Ferienwohnung" }
      : { a: "ein Ferienhaus", the: "Das Haus" };
  const g = f.guests;

  const intro = g
    ? pick("intro", [
        `${n} liegt ${at} und bietet Platz für bis zu ${people(g)}.`,
        `${n} ist ${house.a} ${at} für bis zu ${people(g)}.`,
        `Für bis zu ${people(g)} ist ${n} ${at} ein schönes Zuhause auf Zeit.`,
        `Urlaub ${at}: ${n} bietet Platz für bis zu ${people(g)}.`,
      ])
    : pick("intro", [`${n} liegt ${at}.`, `${n} ist ${house.a} ${at}.`]);

  const parts = [
    f.bedrooms ? rooms(f.bedrooms, "Schlafzimmer") : null,
    f.bathrooms ? rooms(f.bathrooms, "Badezimmer") : null,
  ].filter((x): x is string => x !== null);
  const layout = parts.length
    ? pick("rooms", [
        `${house.the} verfügt über ${and(parts)}.`,
        `Innen erwarten Sie ${and(parts)}.`,
        `${cap(and(parts))} ${(f.bedrooms ?? 0) + (f.bathrooms ?? 0) > 1 ? "stehen" : "steht"} Ihnen zur Verfügung.`,
      ])
    : null;

  const sea = f.traits.has("seaView");
  const nature = f.traits.has("natureView");
  const view =
    sea && nature
      ? pick("view", [
          "Der Blick reicht über die Landschaft bis zum Meer.",
          "Meer und Natur haben Sie hier gleichzeitig im Blick.",
        ])
      : sea
        ? pick("view", [
            "Ein Höhepunkt ist der Blick aufs Meer.",
            "Der Blick aufs Meer begleitet Sie durch den Urlaub.",
            "Von hier aus schauen Sie aufs Meer.",
          ])
        : nature
          ? pick("view", [
              "Rundherum blicken Sie ins Grüne.",
              "Der Blick geht hinaus in die umliegende Natur.",
            ])
          : null;
  const privacy = f.traits.has("conservative")
    ? pick("privacy", [
        "Wer viel Wert auf Privatsphäre legt, ist hier richtig.",
        `${house.the} gehört zu den Unterkünften, bei denen Privatsphäre im Vordergrund steht.`,
        "Besonders geeignet ist die Unterkunft für Gäste, die ungestört bleiben möchten.",
      ])
    : null;
  const luxury = f.traits.has("luxury")
    ? pick("luxury", [
        "Die Unterkunft gehört zu unserer gehobenen Kategorie.",
        "Bei uns zählt die Unterkunft zu den Luxusvillen.",
      ])
    : null;
  const honeymoon =
    f.traits.has("honeymoon") && (!g || g <= 4)
      ? pick("honeymoon", [
          "Auch für die Flitterwochen ist sie eine schöne Wahl.",
          "Paare verbringen hier gern ihre Flitterwochen.",
          "Für eine Auszeit zu zweit eignet sie sich ebenfalls sehr gut.",
        ])
          .replace("ist sie", `ist ${n}`)
          .replace("eignet sie sich", `eignet sich ${n}`)
      : null;
  const family = f.traits.has("bigFamily")
    ? pick("family", [
        "Auch große Familien finden hier genug Platz.",
        "Für den Urlaub mit der ganzen Familie ist genug Raum da.",
      ])
    : null;

  const { main, indoor, child } = f.pools;
  const poolLine = main
    ? (() => {
        const s = size(main);
        const d = main.depth ? `bis zu ${num(main.depth)} m tief` : null;
        const detail = s && d ? `${s} groß und ${d}` : s ? `${s} groß` : d;
        return detail
          ? pick("pool", [
              `Mittelpunkt des Außenbereichs ist der eigene Pool, ${detail}.`,
              `Zum Abkühlen steht Ihnen ein eigener Pool zur Verfügung, ${detail}.`,
              `Der eigene Pool ist ${detail}.`,
            ])
          : pick("pool", [
              "Mittelpunkt des Außenbereichs ist der eigene Pool.",
              "Zum Abkühlen steht Ihnen ein eigener Pool zur Verfügung.",
            ]);
      })()
    : null;
  const sheltered =
    f.sheltered && (main || indoor)
      ? pick("sheltered", [
          "Der Poolbereich ist vor Blicken geschützt, hier baden Sie ungestört.",
          "Dank des Sichtschutzes am Pool bleiben Sie ganz unter sich.",
          "Am Pool sind Sie vor neugierigen Blicken geschützt.",
        ])
      : null;
  const indoorLine = indoor
    ? say(
        f.heatedIndoor
          ? "Dazu kommt ein beheizter Innenpool"
          : main
            ? "Dazu kommt ein Innenpool"
            : "Im Haus gibt es einen Innenpool",
      ) + `${size(indoor) ? ` (${size(indoor)})` : ""}.`
    : null;
  const childLine = child
    ? pick("child", [
        "Für die Kleinen gibt es ein eigenes Kinderbecken.",
        "Kinder haben ein eigenes Becken.",
      ])
    : null;
  const outside = has(f, ["garden", "terrace", "balcony", "bbq", "playground", "parking"]);
  const outsideLine = outside.length
    ? pick("outside", [
        `Draußen ${verb(outside, "gehört", "gehören")} außerdem ${and(outside)} dazu.`,
        `Zum Außenbereich ${verb(outside, "gehört", "gehören")} auch ${and(outside)}.`,
      ])
    : null;

  const bedsIn = (b: { double: number; single: number }) => {
    if (b.double === 1 && b.single === 1) return "Doppel- und Einzelbett";
    const part = (n: number, one: string) =>
      n === 0 ? null : n === 1 ? one : `${WORDS[n] ?? n} ${one}en`;
    return [part(b.double, "Doppelbett"), part(b.single, "Einzelbett")]
      .filter(Boolean)
      .join(" und ");
  };
  const beds = (f.beds ?? []).map(
    (b) => `${b.count === 1 ? "eines" : (WORDS[b.count] ?? b.count)} mit ${bedsIn(b)}`,
  );
  const bedLine = beds.length ? `Die Aufteilung der Schlafzimmer: ${and(beds)}.` : null;
  const ensuite = f.ensuite
    ? f.ensuite === 1
      ? "Ein Schlafzimmer hat ein eigenes Bad."
      : `${cap(WORDS[f.ensuite] ?? String(f.ensuite))} Schlafzimmer haben ein eigenes Bad.`
    : null;
  const wellness = has(f, ["jacuzzi", "doubleJacuzzi", "sauna", "hamam", "gym"]);
  const wellnessLine = wellness.length
    ? pick("wellness", [
        `Zum Entspannen ${verb(wellness, "steht", "stehen")} ${and(wellness)} bereit.`,
        `Für Erholung im Haus ${verb(wellness, "sorgt", "sorgen")} ${and(wellness)}.`,
      ])
    : null;
  const fun = has(f, ["cinema", "billiards", "tableTennis", "foosball"]);
  const funLine = fun.length
    ? pick("fun", [
        `Für Unterhaltung ${verb(fun, "sorgt", "sorgen")} ${and(fun)}.`,
        `Für gemütliche Abende ${verb(fun, "wartet", "warten")} ${and(fun)}.`,
      ])
    : null;
  const comfort = [
    ...has(f, ["wifi", "ac", "fireplace", "tv", "dishwasher", "washer", "appliances", "linen"]),
    ...has(f, ["hairdryer", "generator"]),
  ];
  const comfortLine = comfort.length
    ? pick("comfort", [
        `Zur Ausstattung ${verb(comfort, "gehört", "gehören")} ${and(comfort)}.`,
        `Vorhanden ${verb(comfort, "ist", "sind")} außerdem ${and(comfort)}.`,
      ])
    : null;

  const extras = f.extras.map((e) => nameIn(e, "de")).filter(Boolean);
  const extrasLine = extras.length ? `Weitere Ausstattung: ${extras.join(", ")}.` : null;

  const notes = placeNotes(f, "de", pick);
  const distances = f.distances.length
    ? `Entfernungen: ${f.distances
        .map((d) => `${d.key ? PLACE[d.key] : nameIn(d.name, "de")} ${num(d.value)} ${d.unit}`)
        .join(", ")}.`
    : null;

  const included = f.included.map((i) => INCLUDED[i]);
  const kids =
    f.rules.has("babies") && f.rules.has("children")
      ? "Babys und Kinder sind willkommen."
      : f.rules.has("babies")
        ? "Babys sind willkommen."
        : f.rules.has("children")
          ? "Kinder ab 2 Jahren sind willkommen."
          : null;
  const nots = [
    f.rules.has("noSmoking") ? "das Rauchen in den Innenräumen" : null,
    f.rules.has("noPets") ? "das Mitbringen von Haustieren" : null,
    f.rules.has("noParties") ? "das Feiern von Partys" : null,
  ].filter((x): x is string => x !== null);
  const times =
    f.checkIn && f.checkOut
      ? `Der Check-in ist ab ${f.checkIn} Uhr möglich, der Check-out bis ${f.checkOut} Uhr.`
      : f.checkIn
        ? `Der Check-in ist ab ${f.checkIn} Uhr möglich.`
        : f.checkOut
          ? `Der Check-out ist bis ${f.checkOut} Uhr.`
          : null;

  const sections: Section[] = [
    { heading: null, text: say(intro, layout, view, privacy, luxury, honeymoon, family) },
    {
      heading: main || indoor || child ? "Pool und Außenbereich" : "Außenbereich",
      text: say(poolLine, sheltered, indoorLine, childLine, outsideLine),
    },
    {
      heading: "Wohnen und Ausstattung",
      text: say(bedLine, ensuite, wellnessLine, funLine, comfortLine, extrasLine),
    },
    { heading: "Lage und Umgebung", text: say(...notes, distances) },
    {
      heading: "Gut zu wissen",
      text: say(
        included.length
          ? `Im Preis enthalten ${included.length > 1 ? "sind" : "ist"} ${and(included)}.`
          : null,
        kids,
        f.traits.has("petsWelcome") ? "Haustiere sind erlaubt." : null,
        nots.length ? `Nicht gestattet ${nots.length > 1 ? "sind" : "ist"} ${and(nots)}.` : null,
        times,
      ),
    },
  ].filter((s) => s.text);

  const spot = f.place ? f.place.leaf : "der Türkei";
  const wide = f.place?.parent ? `${spot}, ${f.place.parent}` : spot;
  const kind = f.traits.has("bungalow")
    ? "Bungalow"
    : f.traits.has("apartment")
      ? "Ferienwohnung"
      : "Ferienvilla";
  const pool = main || indoor ? " mit Pool" : "";
  const seoTitle = fit(60, [
    ...(g ? [`${n} in ${wide}: ${kind}${pool} für ${people(g)}`] : []),
    ...(g ? [`${n} in ${spot}: ${kind}${pool} für ${people(g)}`] : []),
    `${n} in ${wide}: ${kind}${pool}`,
    `${n} in ${spot}: ${kind}${pool}`,
    `${n} in ${spot}`,
    n,
  ]);
  const bed = f.bedrooms ? `${f.bedrooms} Schlafzimmer` : null;
  const perks = [
    main || indoor ? (f.sheltered ? "sichtgeschützter Pool" : "eigener Pool") : null,
    sea ? "Meerblick" : null,
    f.amenities.some((a) => a === "jacuzzi" || a === "doubleJacuzzi") ? "Whirlpool" : null,
    f.pools.child ? "Kinderbecken" : null,
    f.amenities.includes("sauna") ? "Sauna" : null,
  ].filter((x): x is string => x !== null);
  const lead = `${kind} ${at}${g ? ` für bis zu ${people(g)}` : ""}`;
  const end = ` ${n} jetzt online anfragen.`;
  const facts = [bed, ...perks].filter((x): x is string => x !== null);
  const seoDescription = fit(
    155,
    [...facts.keys(), facts.length].reverse().flatMap((k) => {
      const line = k ? `${lead}: ${facts.slice(0, k).join(", ")}.` : `${lead}.`;
      return [line + end, line];
    }),
  );
  return {
    sections,
    short: say(intro, layout, poolLine, sheltered, view ?? privacy, notes.at(0)),
    seoTitle,
    seoDescription,
  };
}
