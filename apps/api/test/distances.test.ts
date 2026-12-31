import { describe, expect, it } from "vitest";
import {
  airMeters,
  allPlaces,
  planFor,
  roundDistance,
  ROUTING_URL,
  suggestDistances,
} from "../src/distances/suggest.ts";
import { fakeHttp } from "./support/fake-http.ts";

const VILLA = { lat: 36.3, lng: 29.4 };
/** Sahte yol servisi: yol = kuş uçuşunun iki katı; `far` içindeki enlemler yola bağlanamaz. */
const routing =
  (far: number[] = []) =>
  (_: unknown, url: URL) => {
    const points = decodeURIComponent(url.pathname)
      .split("/")
      .at(-1)!
      .split(";")
      .map((p) => p.split(",").map(Number))
      .map(([lng = 0, lat = 0]) => ({ lat, lng }));
    return {
      body: JSON.stringify({
        code: "Ok",
        distances: [points.map((p) => airMeters(points[0]!, p) * 2)],
        destinations: points.map((p) => ({ distance: far.includes(p.lat) ? 5000 : 0 })),
      }),
    };
  };

describe("mesafe önerisi", () => {
  it("yer adından türü anlar; tanımadığını tahmin etmez", () => {
    const type = (t: string) => planFor(t)?.type ?? null;
    for (const t of ["Market", "RESTORAN", "Plaj", "Denize uzaklık", "Otobüs Durağı", "Eczane"])
      expect(type(t), t).toBe("nearby");
    for (const t of [
      "Şehir Merkezi",
      "Merkez",
      "Kalkan Merkez",
      "Havaalanı",
      "Havaalanına uzaklık",
    ])
      expect(type(t), t).toBe("fixed");
    expect(planFor("Havaalanı (Dalaman)")).toMatchObject({ spots: [{ key: "dalaman" }] });
    expect(planFor("Antalya Havalimanı")).toMatchObject({ spots: [{ key: "antalya" }] });
    for (const t of [
      "Gazipaşa Havalimanı",
      "Havaalanı (Isparta)",
      "Alışveriş merkezi",
      "Kaputaş",
      "",
    ])
      expect(type(t), t).toBeNull();
  });

  it("yuvarlar", () => {
    expect(roundDistance(12)).toEqual({ value: 50, unit: "m" });
    expect(roundDistance(640)).toEqual({ value: 650, unit: "m" });
    expect(roundDistance(990)).toEqual({ value: 1, unit: "km" });
    expect(roundDistance(1840)).toEqual({ value: 1.8, unit: "km" });
    expect(roundDistance(111_099)).toEqual({ value: 111, unit: "km" });
  });

  it("hazır yer listesi okunur ve bölgeyi kapsar", () => {
    const all = allPlaces();
    expect(all.length).toBeGreaterThan(10_000);
    expect(
      all.every((x) => x.type && x.lat > 35.9 && x.lat < 37.5 && x.lng > 27.8 && x.lng < 31.4),
    ).toBe(true);
    expect(all.some((x) => x.name === "Patara Plajı" && x.type === "beach")).toBe(true);
  });

  it("en yakını yoldan seçer; yola bağlanamayanı ve bilinmeyeni söyler", async () => {
    const places = [
      { id: "a", title: "Market" },
      { id: "b", title: "Plaj" },
      { id: "c", title: "Şehir merkezi" },
      { id: "d", title: "Kaputaş" },
      { id: "e", title: "Havaalanı (Dalaman)" },
    ];
    const nearest = allPlaces()
      .filter((x) => ["supermarket", "convenience"].includes(x.type))
      .sort((a, b) => airMeters(VILLA, a) - airMeters(VILLA, b));
    const http = fakeHttp({ [ROUTING_URL]: routing([nearest[0]!.lat]) });
    const r = await suggestDistances(http, VILLA, places);
    const second = nearest.find((x) => x.lat !== nearest[0]!.lat)!;
    expect(r.items.map((x) => x.placeId)).toEqual(["a", "b", "c", "e"]);
    expect(r.items[0]).toEqual({
      placeId: "a",
      ...roundDistance(airMeters(VILLA, second) * 2),
      found: second.name,
    });
    expect(r.items[2]?.found).toBe("Kalkan merkez");
    expect(r.items[3]?.found).toBe("Dalaman Havalimanı");
    expect(r.missing).toEqual([{ placeId: "d", reason: "unknown" }]);
    // Dışarıya tek istek: yol tablosu.
    expect(http.calls).toHaveLength(1);
  });

  it("bölge dışında uydurmaz; yol servisi yoksa hata verir", async () => {
    const places = [{ id: "a", title: "Market" }];
    const far = await suggestDistances(fakeHttp({}), { lat: 41, lng: 29 }, places);
    expect(far).toEqual({ items: [], missing: [{ placeId: "a", reason: "not_found" }] });
    await expect(suggestDistances(fakeHttp({}), VILLA, places)).rejects.toThrow();
  });
});
