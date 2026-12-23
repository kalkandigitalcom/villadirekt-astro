import { describe, expect, it } from "vitest";
import { parseLatLng, pointOf } from "../src/features/villas/location.ts";

describe("konum metni", () => {
  it("Google Haritalar biçimi okunur, 6 ondalığa yuvarlanır", () => {
    expect(parseLatLng("36.26746019195374, 29.40091181273647")).toEqual({
      lat: 36.26746,
      lng: 29.400912,
    });
    expect(parseLatLng(" 36.2, 29.4 ")).toEqual({ lat: 36.2, lng: 29.4 });
    expect(parseLatLng("36.2;29.4")).toEqual({ lat: 36.2, lng: 29.4 });
    expect(parseLatLng("36.2 29.4")).toEqual({ lat: 36.2, lng: 29.4 });
  });
  it("geçersiz ya da aralık dışı → null", () => {
    for (const bad of ["", "36,2 29,4", "abc", "91, 29", "36, 181", "36.2", "36.2, 29.4, 1"])
      expect(parseLatLng(bad)).toBeNull();
  });
  it("kayıtlı enlem/boylam (metin) → nokta; biri boşsa null", () => {
    expect(pointOf("36.267460", "29.400911")).toEqual({ lat: 36.26746, lng: 29.400911 });
    expect(pointOf(null, "29.4")).toBeNull();
    expect(pointOf("", "")).toBeNull();
  });
});
