import { describe, expect, it } from "vitest";
import {
  FAVORITES_MAX,
  parseFavorites,
  toggleFavorite,
  type Favorite,
} from "../src/lib/favorites.ts";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const fav = (n: number): Favorite => ({ id: id(n), path: `/tr/villa/v${n}`, title: `V${n}` });

describe("favori listesi", () => {
  it("bozuk kayıt boş liste; geçersiz kimlik ve tekrarlar atılır; yol yalnız site içi", () => {
    expect(parseFavorites(null)).toEqual([]);
    expect(parseFavorites("{bozuk")).toEqual([]);
    expect(parseFavorites('{"a":1}')).toEqual([]);
    const raw = JSON.stringify([
      fav(1),
      { id: "x" },
      null,
      fav(1),
      { id: id(2), path: "https://kotu.example", title: 5 },
    ]);
    expect(parseFavorites(raw)).toEqual([fav(1), { id: id(2), path: "", title: "" }]);
  });

  it("ekleme başa gelir, tekrar dokunmak çıkarır, liste en çok 100", () => {
    let list = toggleFavorite([], fav(1));
    list = toggleFavorite(list, fav(2));
    expect(list.map((f) => f.title)).toEqual(["V2", "V1"]);
    expect(toggleFavorite(list, fav(2)).map((f) => f.title)).toEqual(["V1"]);
    const full = Array.from({ length: FAVORITES_MAX }, (_, i) => fav(i + 10));
    const next = toggleFavorite(full, fav(1));
    expect(next).toHaveLength(FAVORITES_MAX);
    expect(next[0]).toEqual(fav(1));
  });
});
