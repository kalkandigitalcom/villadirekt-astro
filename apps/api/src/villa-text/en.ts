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

const and = joinWith("and");
const WORDS = "no one two three four five six seven eight nine ten eleven twelve".split(" ");
const count = (n: number, noun: string) => `${WORDS[n] ?? n} ${noun}${n === 1 ? "" : "s"}`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const people = (n: number) => (n === 1 ? "one guest" : `${n} guests`);

const AMENITY: Record<Amenity, string> = {
  doubleJacuzzi: "a jacuzzi for two",
  jacuzzi: "a jacuzzi",
  sauna: "a sauna",
  hamam: "a Turkish bath",
  gym: "a fitness room",
  cinema: "a cinema room",
  billiards: "a pool table",
  tableTennis: "table tennis",
  foosball: "table football",
  playground: "a children's play area",
  bbq: "a barbecue",
  garden: "a garden",
  terrace: "a terrace",
  balcony: "a balcony",
  fireplace: "a fireplace",
  ac: "air conditioning",
  wifi: "Wi-Fi",
  tv: "a TV",
  dishwasher: "a dishwasher",
  washer: "a washing machine",
  appliances: "household appliances",
  linen: "bed linen and towels",
  hairdryer: "a hair dryer",
  parking: "outdoor parking",
  generator: "a generator",
};
const INCLUDED: Record<Included, string> = {
  cleaning: "cleaning before arrival",
  poolCare: "pool and garden care",
  internet: "internet",
  water: "water",
  power: "electricity",
  gas: "gas",
};
const PLACE: Record<Place, string> = {
  sea: "sea",
  beach: "beach",
  center: "town centre",
  market: "supermarket",
  restaurant: "restaurant",
  airportAntalya: "Antalya Airport",
  airportDalaman: "Dalaman Airport",
  bus: "bus station",
};
const has = (f: Facts, keys: Amenity[]) =>
  keys.filter((k) => f.amenities.includes(k)).map((k) => AMENITY[k]);
const size = (d: Dims) =>
  d.width && d.length ? `${Math.max(d.width, d.length)} × ${Math.min(d.width, d.length)} m` : null;

function where(f: Facts): string {
  if (!f.place) return "on Turkey's Mediterranean coast";
  if (f.place.center) return `in the centre of ${f.place.leaf}`;
  if (/yarımadası$/i.test(f.place.leaf))
    return `on the ${f.place.leaf.replace(/\s*yarımadası$/i, "")} peninsula`;
  return `in ${f.place.leaf}${f.place.parent ? `, near ${f.place.parent}` : ""}`;
}

export function writeEnglish(f: Facts, pick: Pick): Written {
  const n = f.name;
  const at = where(f);
  /** "near Kalkan" araya girince virgülle kapanır: "in Kızıltaş, near Kalkan, for up to…" */
  const atComma = f.place?.parent ? `${at},` : at;
  const kindOf = f.traits.has("bungalow")
    ? "bungalow"
    : f.traits.has("apartment")
      ? "holiday apartment"
      : "holiday villa";
  const short =
    kindOf === "holiday villa" ? "villa" : kindOf === "bungalow" ? "bungalow" : "apartment";
  const g = f.guests;

  const intro = g
    ? pick("intro", [
        `${n} is a ${kindOf} ${atComma} with space for up to ${people(g)}.`,
        `Set ${atComma} ${n} sleeps up to ${people(g)}.`,
        `${n} welcomes up to ${people(g)} ${at}.`,
        `Looking for a place ${at}? ${n} has room for up to ${people(g)}.`,
      ])
    : pick("intro", [`${n} is a ${kindOf} ${at}.`, `${n} is located ${at}.`]);
  const parts = [
    f.bedrooms ? count(f.bedrooms, "bedroom") : null,
    f.bathrooms ? count(f.bathrooms, "bathroom") : null,
  ].filter((x): x is string => x !== null);
  const layout = parts.length
    ? pick("rooms", [
        `The ${short} has ${and(parts)}.`,
        `Inside you will find ${and(parts)}.`,
        `It offers ${and(parts)}.`,
      ])
    : null;
  const sea = f.traits.has("seaView");
  const nature = f.traits.has("natureView");
  const view =
    sea && nature
      ? pick("view", [
          "The view stretches across the countryside to the sea.",
          "You can see both the sea and the surrounding nature from here.",
        ])
      : sea
        ? pick("view", [
            "The sea view is one of its highlights.",
            "You look out to the sea from here.",
            "A view of the sea comes with your stay.",
          ])
        : nature
          ? pick("view", [
              "It looks out over the surrounding nature.",
              "Views of the surrounding countryside come with it.",
            ])
          : null;
  const privacy = f.traits.has("conservative")
    ? pick("privacy", [
        "It is a good choice for guests who value their privacy.",
        `The ${short} is one of our properties chosen with privacy in mind.`,
        "Guests who prefer to keep to themselves will feel at ease here.",
      ])
    : null;
  const luxury = f.traits.has("luxury")
    ? pick("luxury", [
        "It is part of our luxury collection.",
        "We list it among our luxury villas.",
      ])
    : null;
  const honeymoon =
    f.traits.has("honeymoon") && (!g || g <= 4)
      ? pick("honeymoon", [
          "It also makes a lovely choice for a honeymoon.",
          "Couples can enjoy their honeymoon here.",
          "It suits a break for two just as well.",
        ])
      : null;
  const family = f.traits.has("bigFamily")
    ? pick("family", [
        "Larger families will have plenty of space too.",
        "There is enough room for the whole family.",
      ])
    : null;

  const { main, indoor, child } = f.pools;
  const poolLine = main
    ? (() => {
        const s = size(main);
        const detail = [s, main.depth ? `up to ${main.depth} m deep` : null]
          .filter(Boolean)
          .join(", ");
        const tail = detail ? ` (${detail})` : "";
        return pick("pool", [
          `The private pool${tail} is the heart of the outdoor area.`,
          `You have a private pool${tail} all to yourselves.`,
          `Cool off in the private pool${tail}.`,
        ]);
      })()
    : null;
  const sheltered =
    f.sheltered && (main || indoor)
      ? pick("sheltered", [
          "The pool area is screened from view, so you can swim undisturbed.",
          "Screening around the pool keeps it out of sight.",
          "Around the pool you are sheltered from prying eyes.",
        ])
      : null;
  const indoorLine = indoor
    ? `${main ? "There is also" : "There is"} ${f.heatedIndoor ? "a heated" : "an"} indoor pool${size(indoor) ? ` (${size(indoor)})` : ""}.`
    : null;
  const childLine = child
    ? pick("child", [
        "Little ones have a children's pool of their own.",
        "There is a separate children's pool as well.",
      ])
    : null;
  const outside = has(f, ["garden", "terrace", "balcony", "bbq", "playground", "parking"]);
  const outsideLine = outside.length
    ? pick("outside", [
        `Outside you will also find ${and(outside)}.`,
        `The outdoor area comes with ${and(outside)}.`,
      ])
    : null;

  const bedsIn = (b: { double: number; single: number }) => {
    if (b.double === 1 && b.single === 1) return "a double and a single bed";
    const part = (n: number, kind: string) =>
      n === 0 ? null : n === 1 ? `a ${kind} bed` : `${WORDS[n] ?? n} ${kind} beds`;
    return [part(b.double, "double"), part(b.single, "single")].filter(Boolean).join(" and ");
  };
  const beds = (f.beds ?? []).map((b) => `${WORDS[b.count] ?? b.count} with ${bedsIn(b)}`);
  const bedLine = beds.length ? `The bedrooms are arranged as follows: ${and(beds)}.` : null;
  const ensuite = f.ensuite
    ? `${cap(count(f.ensuite, "bedroom"))} ${f.ensuite === 1 ? "has an en-suite bathroom" : "have en-suite bathrooms"}.`
    : null;
  const wellness = has(f, ["jacuzzi", "doubleJacuzzi", "sauna", "hamam", "gym"]);
  const wellnessLine = wellness.length
    ? pick("wellness", [
        `To unwind, you have ${and(wellness)}.`,
        `Time to relax: there is ${and(wellness)}.`,
      ])
    : null;
  const fun = has(f, ["cinema", "billiards", "tableTennis", "foosball"]);
  const funLine = fun.length
    ? pick("fun", [
        `For entertainment there is ${and(fun)}.`,
        `Evenings are easy to fill with ${and(fun)}.`,
      ])
    : null;
  const comfort = [
    ...has(f, ["wifi", "ac", "fireplace", "tv", "dishwasher", "washer", "appliances", "linen"]),
    ...has(f, ["hairdryer", "generator"]),
  ];
  const comfortLine = comfort.length
    ? pick("comfort", [
        `The ${short} is equipped with ${and(comfort)}.`,
        `You will also have ${and(comfort)}.`,
      ])
    : null;

  const extras = f.extras.map((e) => nameIn(e, "en")).filter(Boolean);
  const extrasLine = extras.length ? `Also available: ${extras.join(", ")}.` : null;

  const notes = placeNotes(f, "en", pick);
  const distances = f.distances.length
    ? `Distances: ${f.distances
        .map((d) => `${d.key ? PLACE[d.key] : nameIn(d.name, "en")} ${d.value} ${d.unit}`)
        .join(", ")}.`
    : null;
  const included = f.included.map((i) => INCLUDED[i]);
  const kids =
    f.rules.has("babies") && f.rules.has("children")
      ? "Babies and children are welcome."
      : f.rules.has("babies")
        ? "Babies are welcome."
        : f.rules.has("children")
          ? "Children aged 2 and over are welcome."
          : null;
  const nots = [
    f.rules.has("noSmoking") ? "smoking indoors" : null,
    f.rules.has("noPets") ? "pets" : null,
    f.rules.has("noParties") ? "parties" : null,
  ].filter((x): x is string => x !== null);
  const times =
    f.checkIn && f.checkOut
      ? `Check-in is from ${f.checkIn}, check-out by ${f.checkOut}.`
      : f.checkIn
        ? `Check-in is from ${f.checkIn}.`
        : f.checkOut
          ? `Check-out is by ${f.checkOut}.`
          : null;

  const sections: Section[] = [
    { heading: null, text: say(intro, layout, view, privacy, luxury, honeymoon, family) },
    {
      heading: main || indoor || child ? "Pool and outdoor area" : "Outdoor area",
      text: say(poolLine, sheltered, indoorLine, childLine, outsideLine),
    },
    {
      heading: "Living space and amenities",
      text: say(bedLine, ensuite, wellnessLine, funLine, comfortLine, extrasLine),
    },
    { heading: "Location and surroundings", text: say(...notes, distances) },
    {
      heading: "Good to know",
      text: say(
        included.length ? `The price includes ${and(included)}.` : null,
        kids,
        f.traits.has("petsWelcome") ? "Pets are welcome." : null,
        nots.length ? `Not permitted: ${nots.join(", ")}.` : null,
        times,
      ),
    },
  ].filter((s) => s.text);

  const spot = f.place ? f.place.leaf : "Turkey";
  const wide = f.place?.parent ? `${spot}, ${f.place.parent}` : spot;
  const kind = cap(kindOf);
  const pool = main || indoor ? " with pool" : "";
  const seoTitle = fit(60, [
    ...(g ? [`${n} in ${wide}: ${kind}${pool} for ${g}`] : []),
    ...(g ? [`${n} in ${spot}: ${kind}${pool} for ${g}`] : []),
    `${n} in ${wide}: ${kind}${pool}`,
    `${n} in ${spot}: ${kind}${pool}`,
    `${n} in ${spot}`,
    n,
  ]);
  const facts = [
    f.bedrooms ? `${f.bedrooms} bedroom${f.bedrooms === 1 ? "" : "s"}` : null,
    main || indoor ? (f.sheltered ? "secluded private pool" : "private pool") : null,
    sea ? "sea view" : null,
    f.amenities.some((a) => a === "jacuzzi" || a === "doubleJacuzzi") ? "jacuzzi" : null,
    f.pools.child ? "children's pool" : null,
    f.amenities.includes("sauna") ? "sauna" : null,
  ].filter((x): x is string => x !== null);
  const lead = `${kind} ${g ? atComma : at}${g ? ` for up to ${people(g)}` : ""}`;
  const end = ` Enquire about ${n} online.`;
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
