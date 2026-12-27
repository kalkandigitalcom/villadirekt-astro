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

const and = joinWith("ve");
const num = (n: number) => String(n).replace(".", ",");
const cap = (s: string) => s.charAt(0).toLocaleUpperCase("tr-TR") + s.slice(1);

const AMENITY: Record<Amenity, string> = {
  doubleJacuzzi: "çift kişilik jakuzi",
  jacuzzi: "jakuzi",
  sauna: "sauna",
  hamam: "hamam",
  gym: "spor salonu",
  cinema: "sinema odası",
  billiards: "bilardo",
  tableTennis: "masa tenisi",
  foosball: "langırt",
  playground: "çocuk oyun alanı",
  bbq: "barbekü",
  garden: "bahçe",
  terrace: "teras",
  balcony: "balkon",
  fireplace: "şömine",
  ac: "klima",
  wifi: "WiFi",
  tv: "televizyon",
  dishwasher: "bulaşık makinesi",
  washer: "çamaşır makinesi",
  appliances: "beyaz eşya",
  linen: "havlu ve çarşaf",
  hairdryer: "saç kurutma makinesi",
  parking: "açık otopark",
  generator: "jeneratör",
};
const INCLUDED: Record<Included, string> = {
  cleaning: "giriş temizliği",
  poolCare: "havuz ve bahçe bakımı",
  internet: "internet",
  water: "su",
  power: "elektrik",
  gas: "tüpgaz",
};
const PLACE: Record<Place, string> = {
  sea: "deniz",
  beach: "plaj",
  center: "şehir merkezi",
  market: "market",
  restaurant: "restoran",
  airportAntalya: "Antalya Havaalanı",
  airportDalaman: "Dalaman Havaalanı",
  bus: "otobüs terminali",
};

/** Bulunma eki: Kaş'ta, Kalkan'da, Üzümlü'de, Hisarönü'nde, Çukurbağ Yarımadası'nda. */
export function locative(name: string): string {
  const lower = name.toLocaleLowerCase("tr-TR");
  const vowels = lower.match(/[aeıioöuü]/g) ?? [];
  const back = /[aıou]/.test(vowels.at(-1) ?? "e");
  // İyelikli birleşik adlar "n" alır.
  const compound = /(yarımadası|önü|burnu|tepesi|mevkii|köyü)$/.test(lower);
  const hard = /[fstkçşhp]$/.test(lower);
  return `${name}'${compound ? "n" : ""}${hard ? "t" : "d"}${back ? "a" : "e"}`;
}

const has = (f: Facts, keys: Amenity[]) =>
  keys.filter((k) => f.amenities.includes(k)).map((k) => AMENITY[k]);
/** "havlu ve çarşaf" listenin sonunda "ve … ve …" yapmasın. */
const list = (items: string[]) =>
  and(items.flatMap((x) => (items.length > 1 && x === AMENITY.linen ? ["havlu", "çarşaf"] : [x])));
const size = (d: Dims) =>
  d.width && d.length
    ? `${num(Math.max(d.width, d.length))} × ${num(Math.min(d.width, d.length))} m`
    : null;

function where(f: Facts): string {
  if (!f.place) return "Türkiye'nin Akdeniz kıyısında";
  if (f.place.center) return `${f.place.leaf} merkezinde`;
  return `${f.place.parent ? `${f.place.parent} ` : ""}${locative(f.place.leaf)}`;
}

export function writeTurkish(f: Facts, pick: Pick): Written {
  const n = f.name;
  const at = where(f);
  const kindOf = f.traits.has("bungalow")
    ? "bungalov"
    : f.traits.has("apartment")
      ? "apart"
      : "villa";
  const suffixed =
    kindOf === "villa" ? "villadır" : kindOf === "apart" ? "aparttır" : "bungalovdur";
  const inside = kindOf === "villa" ? "Villada" : kindOf === "apart" ? "Apartta" : "Bungalovda";
  const g = f.guests;

  const intro = g
    ? pick("intro", [
        `${n}, ${at} bulunan ${g} kişilik bir ${suffixed}.`,
        `${n}, ${at} ${g} kişiye kadar misafir ağırlar.`,
        `${at.charAt(0).toLocaleUpperCase("tr-TR") + at.slice(1)} tatil yapmak isteyenler için ${n}, ${g} kişiye kadar konaklama sunar.`,
        `${n}, ${at} ${g} kişilik kapasitesiyle sizi bekliyor.`,
      ])
    : pick("intro", [`${n}, ${at} yer alır.`, `${n}, ${at} bulunan bir ${suffixed}.`]);
  const parts = [
    f.bedrooms ? `${f.bedrooms} yatak odası` : null,
    f.bathrooms ? `${f.bathrooms} banyo` : null,
  ].filter((x): x is string => x !== null);
  const layout = parts.length
    ? pick("rooms", [
        `${inside} ${and(parts)} bulunur.`,
        `İç mekânda ${and(parts)} yer alır.`,
        `Toplam ${and(parts)} vardır.`,
      ])
    : null;
  const sea = f.traits.has("seaView");
  const nature = f.traits.has("natureView");
  const view =
    sea && nature
      ? pick("view", [
          "Deniz ve doğa manzarası bir aradadır.",
          "Buradan hem denizi hem doğayı seyredebilirsiniz.",
        ])
      : sea
        ? pick("view", [
            "Deniz manzarası en güzel yanlarından biridir.",
            "Tatiliniz boyunca deniz manzarası size eşlik eder.",
            "Buradan denizi seyredebilirsiniz.",
          ])
        : nature
          ? pick("view", [
              "Çevresindeki doğaya bakan bir manzarası vardır.",
              "Doğa manzarası tatilinize eşlik eder.",
            ])
          : null;
  const privacy = f.traits.has("conservative")
    ? pick("privacy", [
        "Mahremiyetine önem veren misafirler için uygun bir seçenektir.",
        "Muhafazakâr villalarımız arasında yer alır.",
        "Rahatsız edilmeden tatil yapmak isteyenlere göredir.",
      ])
    : null;
  const luxury = f.traits.has("luxury")
    ? pick("luxury", ["Lüks villalarımız arasındadır.", "Lüks villa kategorimizde yer alır."])
    : null;
  const honeymoon =
    f.traits.has("honeymoon") && (!g || g <= 4)
      ? pick("honeymoon", [
          "Balayı için de güzel bir tercihtir.",
          "Balayı çiftleri için de uygundur.",
          "Baş başa bir tatil isteyen çiftlere de uygundur.",
        ])
      : null;
  const family = f.traits.has("bigFamily")
    ? pick("family", [
        "Kalabalık aileler de rahatça konaklayabilir.",
        "Geniş aileler için de yeterli alan vardır.",
      ])
    : null;

  const { main, indoor, child } = f.pools;
  const poolLine = main
    ? (() => {
        const detail = [size(main), main.depth ? `${num(main.depth)} m derinliğinde` : null].filter(
          (x): x is string => x !== null,
        );
        const d = size(main) ? [`${size(main)} ölçülerinde`, ...detail.slice(1)] : detail;
        return d.length
          ? pick("pool", [
              `Dış alanın merkezinde ${and(d)} özel havuz vardır.`,
              `Serinlemek için ${and(d)} özel havuzunuz bulunur.`,
              `Özel havuz ${and(d)}dir.`.replace(/(ölçülerinde|derinliğinde)dir/, "$1dir"),
            ])
          : pick("pool", [
              "Dış alanın merkezinde özel havuz vardır.",
              "Serinlemek için özel havuzunuz bulunur.",
            ]);
      })()
    : null;
  const sheltered =
    f.sheltered && (main || indoor)
      ? pick("sheltered", [
          "Havuz alanı korunaklıdır, dışarıdan görünmeden yüzebilirsiniz.",
          "Korunaklı havuz alanında baş başa kalırsınız.",
          "Havuz çevresi meraklı bakışlardan korunur.",
        ])
      : null;
  const indoorSize = indoor && size(indoor);
  const indoorName = `${f.heatedIndoor ? "ısıtmalı " : ""}kapalı havuz${indoorSize ? ` (${indoorSize})` : ""}`;
  const indoorLine = indoor
    ? main
      ? `Ayrıca ${indoorName} da vardır.`
      : `${inside} ${indoorName} vardır.`
    : null;
  const childLine = child
    ? pick("child", [
        "Çocuklar için ayrı bir havuz bulunur.",
        "Minikler için çocuk havuzu da vardır.",
      ])
    : null;
  const outside = has(f, ["garden", "terrace", "balcony", "bbq", "playground", "parking"]);
  const outsideLine = outside.length
    ? pick("outside", [
        `Dış alanda ${list(outside)} da bulunur.`,
        `Dışarıda ayrıca ${list(outside)} vardır.`,
      ]).replace(/([eiöü][^aeıioöuü\s]*) da bulunur/, "$1 de bulunur")
    : null;

  const bedsIn = (b: { double: number; single: number }) =>
    b.double === 1 && b.single === 1
      ? "çift ve tek kişilik yatak"
      : [
          b.double && `${b.double > 1 ? `${b.double} ` : ""}çift kişilik yatak`,
          b.single && `${b.single > 1 ? `${b.single} ` : ""}tek kişilik yatak`,
        ]
          .filter(Boolean)
          .join(" ve ");
  const beds = (f.beds ?? []).map((b) => `${b.count} odada ${bedsIn(b)}`);
  const bedLine = beds.length ? `Yatak odalarının düzeni: ${beds.join(", ")}.` : null;
  const ensuite = f.ensuite ? `${f.ensuite} yatak odasının kendi banyosu vardır.` : null;
  const wellness = has(f, ["jacuzzi", "doubleJacuzzi", "sauna", "hamam", "gym"]);
  const wellnessLine = wellness.length
    ? pick("wellness", [
        `Dinlenmek için ${list(wellness)} kullanımınıza açıktır.`,
        `Günün yorgunluğunu atmak için ${list(wellness)} vardır.`,
      ])
    : null;
  const fun = has(f, ["cinema", "billiards", "tableTennis", "foosball"]);
  const funLine = fun.length
    ? pick("fun", [
        `Eğlence için ${list(fun)} bulunur.`,
        `Akşamları keyifli geçirmek için ${list(fun)} vardır.`,
      ])
    : null;
  const comfort = [
    ...has(f, ["wifi", "ac", "fireplace", "tv", "dishwasher", "washer", "appliances", "linen"]),
    ...has(f, ["hairdryer", "generator"]),
  ];
  const comfortLine = comfort.length
    ? pick("comfort", [`${inside} ${list(comfort)} vardır.`, `Donanımda ${list(comfort)} bulunur.`])
    : null;

  const extras = f.extras.map((e) => nameIn(e, "tr")).filter(Boolean);
  const extrasLine = extras.length ? `Diğer olanaklar: ${extras.join(", ")}.` : null;

  const notes = placeNotes(f, "tr", pick);
  const distances = f.distances.length
    ? `Mesafeler: ${f.distances
        .map((d) => `${d.key ? PLACE[d.key] : nameIn(d.name, "tr")} ${num(d.value)} ${d.unit}`)
        .join(", ")}.`
    : null;
  const included = f.included.map((i) => INCLUDED[i]);
  const kids =
    f.rules.has("babies") && f.rules.has("children")
      ? "Bebekler ve çocuklar için uygundur."
      : f.rules.has("babies")
        ? "Bebekler için uygundur."
        : f.rules.has("children")
          ? "2 yaş ve üzeri çocuklar için uygundur."
          : null;
  const nots = [
    f.rules.has("noSmoking") ? "İç mekânda sigara içilmez." : null,
    f.rules.has("noPets") ? "Evcil hayvan kabul edilmez." : null,
    f.rules.has("noParties") ? "Parti düzenlenemez." : null,
  ];
  const times =
    f.checkIn && f.checkOut
      ? `Giriş saati ${f.checkIn}, çıkış saati ${f.checkOut}.`
      : f.checkIn
        ? `Giriş saati ${f.checkIn}.`
        : f.checkOut
          ? `Çıkış saati ${f.checkOut}.`
          : null;

  const sections: Section[] = [
    { heading: null, text: say(intro, layout, view, privacy, luxury, honeymoon, family) },
    {
      heading: main || indoor || child ? "Havuz ve dış alan" : "Dış alan",
      text: say(poolLine, sheltered, indoorLine, childLine, outsideLine),
    },
    {
      heading: "Odalar ve donanım",
      text: say(bedLine, ensuite, wellnessLine, funLine, comfortLine, extrasLine),
    },
    { heading: "Konum ve çevre", text: say(...notes, distances) },
    {
      heading: "Bilmeniz gerekenler",
      text: say(
        included.length ? `Fiyata ${list(included)} dahildir.` : null,
        kids,
        f.traits.has("petsWelcome") ? "Evcil hayvan kabul edilir." : null,
        ...nots,
        times,
      ),
    },
  ].filter((s) => s.text);

  const spot = f.place ? f.place.leaf : "";
  const wide = f.place?.parent ? `${f.place.parent} ${spot}` : spot;
  const kind = kindOf === "villa" ? "Kiralık Villa" : `Kiralık ${cap(kindOf)}`;
  const pool = main || indoor ? "Havuzlu " : "";
  const seoTitle = fit(60, [
    ...(g ? [`${n}: ${wide} ${g} Kişilik ${pool}${kind}`] : []),
    ...(g ? [`${n}: ${spot} ${g} Kişilik ${pool}${kind}`] : []),
    `${n}: ${wide} ${pool}${kind}`,
    `${n}: ${spot} ${kind}`,
    `${n}: ${kind}`,
    n,
  ]).replace(/\s+/g, " ");
  const facts = [
    f.bedrooms ? `${f.bedrooms} yatak odası` : null,
    main || indoor ? (f.sheltered ? "korunaklı özel havuz" : "özel havuz") : null,
    sea ? "deniz manzarası" : null,
    f.amenities.some((a) => a === "jacuzzi" || a === "doubleJacuzzi") ? "jakuzi" : null,
    f.pools.child ? "çocuk havuzu" : null,
    f.amenities.includes("sauna") ? "sauna" : null,
  ].filter((x): x is string => x !== null);
  const lead = `${cap(at)}${g ? ` ${g} kişilik` : ""} ${kind.toLocaleLowerCase("tr-TR")}`;
  const end = ` ${n} için hemen teklif alın.`;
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
