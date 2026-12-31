import type { DistanceSuggestion } from "@villa/contracts";
import type { HttpClient } from "../integrations/http.ts";
import { PLACES_DATA } from "./places-data.ts";

/**
 * MESAFE ÖNERİSİ: villanın iğnesinden katalogdaki yerlere YOLDAN mesafe. Hiçbir şey kaydetmez.
 *
 * 1) Yer adı ("Market", "Havaalanı (Dalaman)") bir türe çevrilir; tanınmayan ad atlanır.
 * 2) Türün adayları: sabit noktalar (havalimanı, yakın çevrenin merkezleri) ya da hazır yer listesindeki
 *    (places-data.ts) en yakın kayıtlar. Kuş uçuşu en yakın birkaç aday alınır.
 * 3) Yol mesafesi tek tablo sorgusuyla hesaplanır (OSRM); her yer için yoldan en yakın aday kazanır.
 *
 * Veri © OpenStreetMap katkıda bulunanlar (ODbL). Yol servisi ücretsizdir ve yalnız panelden, düğmeye
 * basınca çağrılır; dışarıya yalnız koordinat gider.
 */
export const ROUTING_URL = "https://routing.openstreetmap.de/routed-car/table/v1/driving/";

export interface Point {
  lat: number;
  lng: number;
}
interface Spot extends Point {
  name: string | null;
}
const AIRPORTS: (Spot & { key: string })[] = [
  { key: "dalaman", name: "Dalaman Havalimanı", lat: 36.7131, lng: 28.7925 },
  { key: "antalya", name: "Antalya Havalimanı", lat: 36.8987, lng: 30.8005 },
  { key: "bodrum", name: "Milas-Bodrum Havalimanı", lat: 37.2506, lng: 27.6643 },
];
/** Bölgenin tatil merkezleri: haritada kasaba merkezi işareti çarşının dışında kalabildiği için elle sabitlendi. */
const CENTRES: Spot[] = [
  { name: "Kalkan merkez", lat: 36.2655, lng: 29.4137 },
  { name: "Kaş merkez", lat: 36.2003, lng: 29.6378 },
  { name: "Fethiye merkez", lat: 36.6217, lng: 29.1164 },
];

interface Kind {
  words: string[];
  types: string[];
  /** Aramada bakılan en uzak nokta (metre, kuş uçuşu). */
  radius: number;
}
const kind = (words: string[], types: string[], radius: number): Kind => ({
  words,
  types,
  radius,
});
/** Sıra önemli: ilk uyan kazanır ("halk plajı" → plaj, "otobüs durağı" terminalden ayrı). */
const KINDS: Kind[] = [
  kind(["plaj", "sahil", "deniz", "kumsal", "beach"], ["beach"], 25_000),
  kind(["bakkal"], ["convenience", "supermarket"], 10_000),
  kind(["market"], ["supermarket", "convenience"], 10_000),
  kind(["firin", "pastane"], ["bakery"], 10_000),
  kind(["restoran", "restaurant", "lokanta"], ["restaurant"], 10_000),
  kind(["kafe", "cafe"], ["cafe"], 10_000),
  kind(["otogar", "terminal"], ["bus_station"], 30_000),
  kind(["durak", "duragi", "toplu tasima"], ["bus_stop"], 10_000),
  kind(["hastane"], ["hospital"], 30_000),
  kind(["saglik ocagi", "aile sagligi"], ["clinic", "doctors"], 20_000),
  kind(["eczane"], ["pharmacy"], 20_000),
  kind(["benzin", "akaryakit"], ["fuel"], 20_000),
  kind(["taksi"], ["taxi"], 15_000),
  kind(["marina"], ["marina"], 30_000),
  kind(["pazar"], ["marketplace"], 20_000),
];

/** "Şehir Merkezi" → "sehir merkezi" */
const plain = (s: string) =>
  s
    .toLocaleLowerCase("tr")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ı/g, "i")
    .replace(/\s+/g, " ")
    .trim();

/** Tatil merkezleri ve haritadaki diğer ilçeler. */
function centres(): Spot[] {
  const own = new Set(CENTRES.map((x) => x.name));
  const towns = allPlaces()
    .filter((x) => (x.type === "town" || x.type === "city") && x.name)
    .map((x) => ({ ...x, name: `${x.name} merkez` }));
  return [...CENTRES, ...towns.filter((x) => !own.has(x.name))];
}

export type Plan =
  { type: "fixed"; spots: Spot[]; within: number } | { type: "nearby"; kind: Kind };
export function planFor(title: string): Plan | null {
  const t = plain(title);
  if (/hava\s?(alani|limani)/.test(t)) {
    const named = AIRPORTS.filter((a) => t.includes(a.key));
    // Adı yazmayan "Havaalanı": en yakını. Tanımadığımız bir havalimanı yazıyorsa tahmin edilmez.
    if (!named.length && !/^(en yakin )?hava\s?(alani|limani)\S*( uzaklik| mesafe(si)?)?$/.test(t))
      return null;
    return { type: "fixed", spots: named.length ? named : AIRPORTS, within: 400_000 };
  }
  // "Alışveriş merkezi", "sağlık merkezi" gibi adlar yerleşim merkezi değildir.
  const centre = /^(?:(.*?)\s)?merkez[ie]?$/.exec(t);
  if (centre || t === "carsi") {
    const which = centre?.[1] ?? "";
    if (["", "sehir", "ilce"].includes(which))
      return { type: "fixed", spots: centres(), within: 40_000 };
    const named = centres().filter((x) => plain(x.name ?? "").startsWith(which));
    return named.length ? { type: "fixed", spots: named, within: 100_000 } : null;
  }
  const words = t.replace(/\(.*?\)/g, "");
  const found = KINDS.find((k) => k.words.some((w) => words.includes(w)));
  return found ? { type: "nearby", kind: found } : null;
}

const R = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;
export function airMeters(a: Point, b: Point): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** 640 m → 650 m; 1.840 m → 1,8 km; 111.099 m → 111 km */
export function roundDistance(meters: number): { value: number; unit: "km" | "m" } {
  const m = Math.max(50, Math.round(meters / 50) * 50);
  if (m < 1000) return { value: m, unit: "m" };
  const km = meters / 1000;
  return { value: km < 10 ? Math.round(km * 10) / 10 : Math.round(km), unit: "km" };
}

const coord = (n: number) => n.toFixed(6);

type Place = Spot & { type: string };
let places: Place[] | undefined;
/** Hazır yer listesi; ilk kullanımda ayrıştırılır. */
export function allPlaces(): Place[] {
  places ??= PLACES_DATA.split("\n").map((line) => {
    const [type = "", lat, lng, name] = line.split("\t");
    return { type, lat: Number(lat), lng: Number(lng), name: name || null };
  });
  return places;
}

/** Villadan noktalara yol (metre). Yola bağlanamayan nokta null. */
async function roadMeters(http: HttpClient, at: Point, to: Point[]): Promise<(number | null)[]> {
  const points = [at, ...to].map((p) => `${coord(p.lng)},${coord(p.lat)}`).join(";");
  const res = await http(`${ROUTING_URL}${points}?sources=0&annotations=distance`, {
    headers: { accept: "application/json" },
    timeoutMs: 20_000,
  });
  if (res.status !== 200) throw new Error(`routing_${res.status}`);
  const json = JSON.parse(res.text()) as {
    code?: string;
    distances?: (number | null)[][];
    destinations?: { distance?: number }[];
  };
  const row = json.distances?.[0];
  if (json.code !== "Ok" || row?.length !== to.length + 1) throw new Error("routing_invalid");
  // Servis iki ucu da en yakın yola taşır: aradaki kısa yürüme payı eklenir.
  const snap = (i: number) => json.destinations?.[i]?.distance ?? 0;
  return to.map((_, i) => {
    const d = row[i + 1];
    // İğnesi ya da kendisi yoldan 1 km'den uzaksa sonuç güvenilmez.
    if (typeof d !== "number" || snap(0) > 1000 || snap(i + 1) > 1000) return null;
    return d + snap(0) + snap(i + 1);
  });
}

/** Yol için sorulan aday sayısı. Uzun plaj birçok nokta olduğundan plajda daha fazla. */
const PER_PLACE = 8;

export async function suggestDistances(
  http: HttpClient,
  at: Point,
  places: { id: string; title: string }[],
): Promise<DistanceSuggestion> {
  const plans = places.map((p) => ({ ...p, plan: planFor(p.title) }));
  const candidates = plans.flatMap((p) => {
    const { plan } = p;
    if (!plan) return [];
    const spots: Spot[] =
      plan.type === "fixed"
        ? plan.spots
        : allPlaces().filter((x) => plan.kind.types.includes(x.type));
    const within = plan.type === "fixed" ? plan.within : plan.kind.radius;
    return spots
      .map((s) => ({ id: p.id, spot: s, air: airMeters(at, s) }))
      .filter((x) => x.air <= within)
      .sort((a, b) => a.air - b.air)
      .slice(0, plan.type === "nearby" && plan.kind.types.includes("beach") ? 20 : PER_PLACE);
  });
  // Aynı nokta (ör. "Deniz" ve "Plaj") bir kez sorulur.
  const key = (s: Point) => `${coord(s.lat)},${coord(s.lng)}`;
  const points = [...new Map(candidates.map((x) => [key(x.spot), x.spot])).values()].slice(0, 95);
  const meters = points.length ? await roadMeters(http, at, points) : [];
  const roads = new Map(points.map((p, i) => [key(p), meters[i] ?? null]));
  const items: DistanceSuggestion["items"] = [];
  const missing: DistanceSuggestion["missing"] = [];
  for (const p of plans) {
    const best = candidates
      .filter((x) => x.id === p.id)
      .flatMap((x) => {
        const road = roads.get(key(x.spot));
        return typeof road === "number" ? [{ road, name: x.spot.name }] : [];
      })
      .sort((a, b) => a.road - b.road)[0];
    if (best) items.push({ placeId: p.id, ...roundDistance(best.road), found: best.name });
    else
      missing.push({
        placeId: p.id,
        reason: p.plan ? "not_found" : "unknown",
      });
  }
  return { items, missing };
}
