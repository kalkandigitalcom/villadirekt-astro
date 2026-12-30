import { describe, expect, it } from "vitest";
import {
  airMeters,
  OVERPASS_URL,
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

  it("en yakını yoldan seçer; yola bağlanamayanı ve bulunmayanı söyler", async () => {
    const http = fakeHttp({
      [OVERPASS_URL]: () => ({
        body: JSON.stringify({
          elements: [
            { lat: 36.301, lon: 29.4, tags: { shop: "supermarket", name: "Yola uzak" } },
            { lat: 36.303, lon: 29.4, tags: { shop: "supermarket", name: "Yakın Market" } },
            { center: { lat: 36.32, lon: 29.4 }, tags: { natural: "beach", name: "Deneme Plajı" } },
          ],
        }),
      }),
      [ROUTING_URL]: routing([36.301]),
    });
    const r = await suggestDistances(http, VILLA, [
      { id: "a", title: "Market" },
      { id: "b", title: "Plaj" },
      { id: "c", title: "Eczane" },
      { id: "d", title: "Kaputaş" },
      { id: "e", title: "Havaalanı (Dalaman)" },
    ]);
    expect(r.items[0]).toEqual({ placeId: "a", value: 650, unit: "m", found: "Yakın Market" });
    expect(r.items[1]).toMatchObject({ placeId: "b", value: 4.4, unit: "km" });
    expect(r.items[2]).toMatchObject({ placeId: "e", found: "Dalaman Havalimanı" });
    expect(r.missing).toEqual([
      { placeId: "c", reason: "not_found" },
      { placeId: "d", reason: "unknown" },
    ]);
    expect(http.calls).toHaveLength(2);
  });

  it("yer araması çalışmazsa havalimanı yine hesaplanır; yol servisi yoksa hata verir", async () => {
    const places = [
      { id: "a", title: "Market" },
      { id: "e", title: "Havaalanı" },
    ];
    const ok = await suggestDistances(
      fakeHttp({ [OVERPASS_URL]: () => ({ status: 504 }), [ROUTING_URL]: routing() }),
      VILLA,
      places,
    );
    expect(ok.items.map((x) => x.placeId)).toEqual(["e"]);
    expect(ok.missing).toEqual([{ placeId: "a", reason: "unavailable" }]);
    // Yarım kalan arama "en yakın" diye gösterilmez.
    const half = await suggestDistances(
      fakeHttp({
        [OVERPASS_URL]: () => ({
          body: JSON.stringify({ remark: "runtime error: Query timed out", elements: [] }),
        }),
        [ROUTING_URL]: routing(),
      }),
      VILLA,
      places,
    );
    expect(half.missing[0]?.reason).toBe("unavailable");
    await expect(suggestDistances(fakeHttp({}), VILLA, places)).rejects.toThrow();
  });
});
