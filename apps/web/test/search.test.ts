// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SearchApplied } from "../src/lib/api.ts";
import { loadPage } from "../src/lib/load.ts";
import { resolveView } from "../src/lib/router.ts";
import {
  apiSearchParams,
  EMPTY_SEARCH,
  pageWindow,
  searchQuery,
  stayQuery,
  typeHref,
} from "../src/lib/search.ts";
import { formatTry } from "../src/lib/i18n.ts";

/** Arama sayfası: adres, kanonik sorgu, API'ye giden parametreler, önbellek politikası (sahte API). */
const none: SearchApplied = {
  checkIn: null,
  checkOut: null,
  guests: null,
  bedrooms: null,
  region: null,
  regions: [],
  types: [],
  type: null,
  features: [],
  heatedPool: false,
  childPool: false,
  indoorPool: false,
  shelteredPool: false,
  priceMin: null,
  priceMax: null,
  sort: "recommended",
};
const F1 = "8c7b1d3e-1f2a-4b5c-9d8e-7f6a5b4c3d2e";
const F2 = "1c7b1d3e-1f2a-4b5c-9d8e-7f6a5b4c3d2e";

afterEach(() => vi.unstubAllGlobals());

describe("arama adresi", () => {
  it("dile göre bölüm adı", () => {
    expect(resolveView("tr", "arama")).toEqual({ kind: "search" });
    expect(resolveView("en", "search")).toEqual({ kind: "search" });
    expect(resolveView("tr", "search")).toEqual({ kind: "page", slug: "search" }); // tr'de bölüm adı değil
  });

  it("kanonik sorgu: yalnız uygulanan ölçütler, sabit sıra; varsayılan sıralama ve 1. sayfa yazılmaz", () => {
    expect(searchQuery(none)).toBe("");
    const a: SearchApplied = {
      ...none,
      checkIn: "2027-06-10",
      checkOut: "2027-06-15",
      guests: 4,
      region: { slug: "kalkan", name: "Kalkan" },
      regions: [{ slug: "kalkan", name: "Kalkan" }],
      features: [F1, F2],
      heatedPool: true,
      sort: "price_asc",
    };
    expect(searchQuery(a, 2)).toBe(
      `checkIn=2027-06-10&checkOut=2027-06-15&guests=4&region=kalkan&heatedPool=1&features=${F2}%2C${F1}&sort=price_asc&page=2`,
    );
    expect(stayQuery(a)).toBe("checkIn=2027-06-10&checkOut=2027-06-15&guests=4");
    // Çoklu bölge: virgülle tek parametre.
    const multi = searchQuery({
      ...none,
      regions: [
        { slug: "kalkan", name: "Kalkan" },
        { slug: "kas", name: "Kaş" },
      ],
    });
    expect(new URLSearchParams(multi).get("region")).toBe("kalkan,kas");
    // Çocuk ve esnek tarih sayfalamada korunur; esnek yalnız tarihliyse.
    const flex = new URLSearchParams(searchQuery({ ...a, children: 1, flex: true }));
    expect([flex.get("children"), flex.get("flex")]).toEqual(["1", "1"]);
    expect(new URLSearchParams(searchQuery({ ...none, flex: true })).has("flex")).toBe(false);
  });

  it("JS'siz formun tekrarlı ve boş alanları API parametresine dönüşür", () => {
    const p = apiSearchParams(
      new URLSearchParams(`guests=&region=kalkan&features=${F1}&features=${F2}&sort=recommended`),
    );
    expect(p.toString()).toBe(`sort=recommended&features=${F1}%2C${F2}&region=kalkan`);
    // Onay kutuları aynı adı tekrarlar: bölge ve tip de virgülle birleşir (tekrarsız).
    const multi = apiSearchParams(
      new URLSearchParams("region=kas&region=kalkan&region=kas&type=a&type=b"),
    );
    expect([multi.get("region"), multi.get("type")]).toEqual(["kas,kalkan", "a,b"]);
  });

  it("numaralı sayfalama penceresi; sayfa boyutu varsayılan değilse adreste", () => {
    expect(pageWindow(1, 1)).toEqual([1]);
    expect(pageWindow(5, 12)).toEqual([1, "…", 4, 5, 6, "…", 12]);
    expect(pageWindow(2, 5)).toEqual([1, 2, 3, 4, 5]); // tek sayfalık boşluk "…" yerine sayı
    expect(pageWindow(2, 9)).toEqual([1, 2, 3, "…", 9]);
    expect(pageWindow(3, 5)).toEqual([1, 2, 3, 4, 5]);
    const base = { ...none };
    expect(searchQuery({ ...base, pageSize: 30 }, 2)).toBe("pageSize=30&page=2");
    expect(searchQuery({ ...base, pageSize: 12 })).toBe("");
  });
});

describe("fiyat gösterimi", () => {
  it("TRY kuruş → yerel biçimde lira (₺ simgesi her dilde)", () => {
    expect(formatTry(2_500_000, "tr")).toBe("₺25.000");
    expect(formatTry(2_500_000, "en")).toBe("₺25,000");
    expect(formatTry(123_456, "tr")).toBe("₺1.235");
  });
});

describe("arama sayfası yükleme", () => {
  function fakeApi(
    applied: SearchApplied,
    extra: Partial<{ dateError: string | null; total: number }> = {},
  ) {
    const calls: { path: string; ip: string | null }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((input: string, init?: RequestInit) => {
        const url = new URL(input);
        const path = url.pathname.replace(/^\/public\/v1/, "");
        calls.push({ path: path + url.search, ip: new Headers(init?.headers).get("x-real-ip") });
        const body =
          path === "/site/tr"
            ? { locale: "tr" }
            : path === "/search/tr/filters"
              ? { regions: [], types: [], features: [] }
              : path === "/search/tr"
                ? {
                    items: [],
                    total: extra.total ?? 30,
                    page: Number(url.searchParams.get("page") ?? 1),
                    perPage: 24,
                    dateError: extra.dateError ?? null,
                    applied,
                  }
                : null;
        return Promise.resolve(
          new Response(body ? JSON.stringify(body) : null, { status: body ? 200 : 404 }),
        );
      }),
    );
    return calls;
  }
  const u = (q: string) => new URL(`http://site.test/tr/arama${q}`);

  it("boş alanlı form adresi kanonik adrese 302 ile yönlenir", async () => {
    fakeApi({ ...none, guests: 4 });
    expect(
      await loadPage("tr", "arama", u("?checkIn=&checkOut=&guests=4&region="), "203.0.113.5"),
    ).toEqual({
      kind: "redirect",
      location: "/tr/arama?guests=4",
      status: 302,
    });
  });

  it("kanonik adres: render; ziyaretçi IP'si iletilir; tarihsiz arama önbelleklenir, tarihli arama önbelleklenmez", async () => {
    const calls = fakeApi({ ...none, guests: 4 });
    expect(await loadPage("tr", "arama", u("?guests=4"), "203.0.113.5")).toMatchObject({
      status: 200,
      cache: "public",
    });
    expect(calls.find((c) => c.path.startsWith("/search/tr?"))).toEqual({
      path: "/search/tr?guests=4&page=1",
      ip: "203.0.113.5",
    });
    fakeApi({ ...none, checkIn: "2027-06-10", checkOut: "2027-06-15" });
    expect(
      await loadPage("tr", "arama", u("?checkIn=2027-06-10&checkOut=2027-06-15"), undefined),
    ).toMatchObject({
      status: 200,
      cache: "none",
    });
  });

  it("tarih hatasında yönlendirme yok (mesaj gösterilir); aralık dışı sayfa 404", async () => {
    fakeApi(none, { dateError: "Giriş tarihi geçmişte olamaz." });
    expect(
      await loadPage("tr", "arama", u("?checkIn=2020-01-01&checkOut=2020-01-03"), undefined),
    ).toMatchObject({ status: 200 });
    fakeApi({ ...none, guests: 2 }, { total: 10 });
    expect(await loadPage("tr", "arama", u("?guests=2&page=2"), undefined)).toMatchObject({
      status: 404,
    });
  });

  it("süzgeçsiz arama kiralık villalar sayfasına 301 ile gider (sıralama/sayfa korunur)", async () => {
    fakeApi({ ...none, sort: "price_asc" });
    expect(await loadPage("tr", "arama", u("?sort=price_asc&page=2"), undefined)).toEqual({
      kind: "redirect",
      location: "/tr/kiralik-villalar?sort=price_asc&page=2",
      status: 301,
    });
  });

  it("kiralik-villalar: yalnız sıralama/sayfa; süzgeç gelirse arama sayfasına; aralık dışı sayfa 404", async () => {
    const all = (q: string) => new URL(`http://site.test/tr/kiralik-villalar${q}`);
    const calls = fakeApi(none);
    expect(await loadPage("tr", "kiralik-villalar", all(""), undefined)).toMatchObject({
      status: 200,
      cache: "public",
    });
    expect(calls.find((c) => c.path.startsWith("/search/tr?"))?.path).toBe("/search/tr?page=1");
    expect(await loadPage("tr", "kiralik-villalar", all("?region=kas"), undefined)).toEqual({
      kind: "redirect",
      location: "/tr/arama?region=kas",
      status: 302,
    });
    fakeApi(none, { total: 10 });
    expect(await loadPage("tr", "kiralik-villalar", all("?page=2"), undefined)).toMatchObject({
      status: 404,
    });
  });
});

describe("hızlı villa tipi bağlantısı", () => {
  const paths = {
    search: "/tr/arama",
    all: "/tr/kiralik-villalar",
    type: (x: string) => `/tr/t/${x}`,
  };
  const luks = { slug: "luks", name: "Lüks" };
  const balayi = { slug: "balayi", name: "Balayı" };
  it("tek ölçüt tipse tip sayfasına, başka ölçüt varsa aramaya gider; seçiliye basınca kalkar", () => {
    expect(typeHref(paths, EMPTY_SEARCH, luks)).toBe("/tr/t/luks");
    expect(typeHref(paths, { ...EMPTY_SEARCH, guests: 4, types: [balayi] }, luks)).toBe(
      "/tr/arama?guests=4&type=luks",
    );
    expect(typeHref(paths, { ...EMPTY_SEARCH, guests: 4, types: [luks] }, luks)).toBe(
      "/tr/arama?guests=4",
    );
    expect(typeHref(paths, { ...EMPTY_SEARCH, types: [luks], sort: "price_asc" }, luks)).toBe(
      "/tr/kiralik-villalar?sort=price_asc",
    );
    expect(typeHref(paths, { ...EMPTY_SEARCH, sort: "price_asc" }, luks)).toBe(
      "/tr/arama?type=luks&sort=price_asc",
    );
  });
});
