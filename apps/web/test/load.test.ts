// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { cacheHeader, loadPage } from "../src/lib/load.ts";
import { resolveView } from "../src/lib/router.ts";

/**
 * Public sitenin sayfa yükleme kuralları (API sahte `fetch` ile): adres çözümleme, yönlendirme, 404/503 ayrımı,
 * önbellek politikası. Uçtan uca davranış `e2e/site.spec.ts`'de gerçek API ile ayrıca doğrulanır.
 */
type Reply = { status: number; body?: unknown } | "down";

function fakeApi(routes: Record<string, Reply>) {
  const calls: { path: string; ip: string | null }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string, init?: RequestInit) => {
      const url = new URL(input);
      const path = url.pathname.replace(/^\/public\/v1/, "") + url.search;
      const headers = new Headers(init?.headers);
      calls.push({ path, ip: headers.get("x-real-ip") });
      const r = routes[path] ?? { status: 404 };
      if (r === "down") return Promise.reject(new TypeError("fetch failed"));
      return Promise.resolve(
        new Response(r.body === undefined ? null : JSON.stringify(r.body), {
          status: r.status,
          headers: { "content-type": "application/json" },
        }),
      );
    }),
  );
  return calls;
}

const site = { status: 200, body: { locale: "tr", siteName: "Test" } };
const u = (p: string) => new URL(`http://site.test${p}`);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("resolveView", () => {
  it("dile göre bölüm adları; geçersiz slug/token 404", () => {
    expect(resolveView("tr", "villa/deniz-evi")).toEqual({ kind: "villa", slug: "deniz-evi" });
    expect(resolveView("en", "region/kalkan")).toEqual({ kind: "region", slug: "kalkan" });
    expect(resolveView("tr", "region/kalkan")).toEqual({ kind: "not_found" }); // en bölüm adı tr'de geçmez
    expect(resolveView("tr", "favoriler")).toEqual({ kind: "favorites" });
    expect(resolveView("en", "favorites")).toEqual({ kind: "favorites" });
    const tok = "a".repeat(43);
    expect(resolveView("tr", `favori-listesi/${tok}`)).toEqual({
      kind: "shared_favorites",
      token: tok,
    });
    expect(resolveView("tr", "favori-listesi/kisa")).toEqual({ kind: "not_found" });
    expect(resolveView("tr", "blog/kategori/gezi")).toEqual({
      kind: "blog_category",
      slug: "gezi",
    });
    expect(resolveView("tr", "rezervasyon-kontrol")).toEqual({ kind: "reservation_check" });
    // Faz 8.5
    expect(resolveView("tr", "iletisim")).toEqual({ kind: "contact" });
    expect(resolveView("en", "contact")).toEqual({ kind: "contact" });
    expect(resolveView("tr", "teklif-al")).toEqual({ kind: "offer_request" });
    expect(resolveView("en", "get-an-offer")).toEqual({ kind: "offer_request" });
    expect(resolveView("tr", "kiralik-villalar")).toEqual({ kind: "all_villas" });
    expect(resolveView("en", "villas-for-rent")).toEqual({ kind: "all_villas" });
    expect(resolveView("tr", "contact")).toEqual({ kind: "page", slug: "contact" }); // en adı tr'de CMS sayfası
    expect(resolveView("tr", "iletisim/x")).toEqual({ kind: "not_found" });
    expect(resolveView("tr", "hakkimizda")).toEqual({ kind: "page", slug: "hakkimizda" });
    expect(resolveView("tr", "Buyuk-Harf")).toEqual({ kind: "not_found" });
    expect(resolveView("tr", "ozel-villa/kisa")).toEqual({ kind: "not_found" });
    expect(resolveView("tr", "a/b/c/d")).toEqual({ kind: "not_found" });
    expect(resolveView("tr", "%E0%A4%A")).toEqual({ kind: "not_found" }); // bozuk kodlama
  });
});

describe("loadPage", () => {
  it("API erişilemezse 503 (404 değil) ve önbelleğe alınmaz", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    fakeApi({ "/site/tr": "down" });
    const r = await loadPage("tr", "hakkimizda", u("/tr/hakkimizda"), undefined);
    expect(r).toMatchObject({ kind: "render", status: 503, cache: "none" });
  });

  it("API 5xx dönerse de 503", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    fakeApi({ "/site/tr": site, "/pages/tr/hakkimizda": { status: 500 } });
    expect(await loadPage("tr", "hakkimizda", u("/tr/hakkimizda"), undefined)).toMatchObject({
      status: 503,
    });
  });

  it("bulunamayan slug: önce eski adres yönlendirmesi, yoksa 404", async () => {
    fakeApi({
      "/site/tr": site,
      "/redirects/tr/page/eski-adres": {
        status: 200,
        body: { path: "/tr/yeni-adres", statusCode: 301 },
      },
    });
    expect(await loadPage("tr", "eski-adres", u("/tr/eski-adres?utm=x"), undefined)).toEqual({
      kind: "redirect",
      location: "/tr/yeni-adres?utm=x",
      status: 301,
    });
    expect(await loadPage("tr", "yok", u("/tr/yok"), undefined)).toMatchObject({
      status: 404,
      cache: "none",
    });
  });

  it("?page=1 kanonik adrese 301; aralık dışı sayfa 404", async () => {
    fakeApi({
      "/site/tr": site,
      "/blog/tr?page=1": { status: 200, body: { items: [], total: 5, perPage: 10 } },
      "/blog/tr?page=2": { status: 200, body: { items: [], total: 5, perPage: 10 } },
    });
    expect(await loadPage("tr", "blog", u("/tr/blog?page=1&x=1"), undefined)).toEqual({
      kind: "redirect",
      location: "/tr/blog?x=1",
      status: 301,
    });
    expect(await loadPage("tr", "blog", u("/tr/blog?page=2"), undefined)).toMatchObject({
      status: 404,
    });
    expect(await loadPage("tr", "blog", u("/tr/blog?page=abc"), undefined)).toMatchObject({
      status: 404,
    });
  });

  it("tokenlı sayfa: önbelleksiz (yanlış token dahil), ziyaretçi IP'si iletilir", async () => {
    const token = "a".repeat(32);
    const calls = fakeApi({
      "/site/tr": site,
      [`/private-villas/tr/${token}`]: { status: 200, body: { title: "V" } },
    });
    expect(await loadPage("tr", `ozel-villa/${token}`, u("/"), "203.0.113.9")).toMatchObject({
      status: 200,
      cache: "private",
    });
    expect(calls.find((c) => c.path.startsWith("/private-villas"))?.ip).toBe("203.0.113.9");
    expect(await loadPage("tr", `ozel-villa/${"b".repeat(32)}`, u("/"), undefined)).toMatchObject({
      status: 404,
      cache: "private",
    });
  });

  it("kapalı/olmayan dil 404; geçersiz dil kodu API'ye sorulmaz", async () => {
    const calls = fakeApi({
      "/locales": { status: 200, body: { defaultLocale: "tr" } },
      "/site/tr": site,
    });
    expect(await loadPage("de", undefined, u("/de/"), undefined)).toMatchObject({ status: 404 });
    expect(await loadPage("../x", undefined, u("/"), undefined)).toMatchObject({ status: 404 });
    expect(calls.some((c) => c.path.includes(".."))).toBe(false);
  });

  it("önbellek başlıkları", () => {
    expect(cacheHeader("public")).toBe(
      "public, max-age=0, s-maxage=60, stale-while-revalidate=300",
    );
    expect(cacheHeader("private")).toBe("private, no-store");
    expect(cacheHeader("none")).toBe("private, no-store");
  });
});

describe("rezervasyon talebi sayfası (8.3 ara adım)", () => {
  it("villa ve tarihlerle sunucu teklifini alır (ziyaretçi IP'si iletilir); önbelleksiz; geçersiz villa 404", async () => {
    const calls: { method: string; path: string; ip: string | null; body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((input: string, init?: RequestInit) => {
        const url = new URL(input);
        const path = url.pathname.replace(/^\/public\/v1/, "");
        calls.push({
          method: init?.method ?? "GET",
          path,
          ip: new Headers(init?.headers).get("x-real-ip"),
          body: init?.body ? JSON.parse(String(init.body)) : null,
        });
        const body =
          path === "/site/tr"
            ? { locale: "tr" }
            : path === "/villas/tr/deniz"
              ? { id: "v1", slug: "deniz", bookable: true }
              : path === "/villas/tr/taslak"
                ? { id: "v2", slug: "taslak", bookable: false }
                : path === "/quote"
                  ? { bookable: true }
                  : null;
        return Promise.resolve(
          new Response(body ? JSON.stringify(body) : null, { status: body ? 200 : 404 }),
        );
      }),
    );
    const u = (q: string) => new URL(`http://site.test/tr/rezervasyon-talebi${q}`);
    const r = await loadPage(
      "tr",
      "rezervasyon-talebi",
      u("?villa=deniz&checkIn=2027-06-20&checkOut=2027-06-24&guests=4"),
      "203.0.113.7",
    );
    expect(r).toMatchObject({
      status: 200,
      cache: "private",
      data: {
        stay: { checkIn: "2027-06-20", checkOut: "2027-06-24", guests: 4, poolHeating: false },
      },
    });
    expect(calls.find((c) => c.path === "/quote")).toMatchObject({
      method: "POST",
      ip: "203.0.113.7",
      body: {
        villaId: "v1",
        checkIn: "2027-06-20",
        checkOut: "2027-06-24",
        poolHeating: false,
        guests: 4,
      },
    });
    expect(await loadPage("tr", "rezervasyon-talebi", u("?villa=yok"), undefined)).toMatchObject({
      status: 404,
    });
    expect(await loadPage("tr", "rezervasyon-talebi", u("?villa=taslak"), undefined)).toMatchObject(
      { status: 404 },
    );
    expect(await loadPage("tr", "rezervasyon-talebi", u("?villa=../x"), undefined)).toMatchObject({
      status: 404,
    });
  });

  it("Faz 8.5: iletişim önbelleklenebilir; teklif al arama süzgeçlerini yükler (API yoksa boş seçenek)", async () => {
    fakeApi({ "/site/tr": site });
    expect(await loadPage("tr", "iletisim", u("/tr/iletisim"), undefined)).toMatchObject({
      status: 200,
      cache: "public",
      view: { kind: "contact" },
    });
    const filters = { regions: [{ slug: "kas", name: "Kaş", depth: 0 }], types: [], features: [] };
    fakeApi({ "/site/tr": site, "/search/tr/filters": { status: 200, body: filters } });
    expect(await loadPage("tr", "teklif-al", u("/tr/teklif-al"), undefined)).toMatchObject({
      status: 200,
      cache: "public",
      data: { filters },
    });
    fakeApi({ "/site/tr": site });
    expect(await loadPage("tr", "teklif-al", u("/tr/teklif-al"), undefined)).toMatchObject({
      status: 200,
      data: { filters: { regions: [], types: [], features: [] } },
    });
  });
});
