import { describe, expect, it } from "vitest";
import {
  clampDescription,
  hreflangLinks,
  isReservedPageSlug,
  pageTitle,
  routeSegments,
  sitePath,
} from "../../src/index.ts";

describe("public site adresleri", () => {
  it("dile göre yerelleştirilmiş bölümler; tanımsız dil İngilizce bölüm adlarını kullanır", () => {
    expect(sitePath("fr", "blog_category", "voyage")).toBe("/fr/blog/category/voyage");
    expect(sitePath("tr", "villa", "deniz-evi")).toBe("/tr/villa/deniz-evi");
    expect(sitePath("tr", "region", "kas")).toBe("/tr/bolge/kas");
    expect(sitePath("en", "region", "kas")).toBe("/en/region/kas");
    expect(sitePath("de", "blog_category", "reise")).toBe("/de/blog/kategorie/reise");
    // Almanca bölüm adları villadirekt.com'daki mevcut adreslerle aynı.
    expect(sitePath("de", "villa_type", "luxusvillen")).toBe("/de/villentypen/luxusvillen");
    expect(sitePath("de", "region", "kalkan")).toBe("/de/regionen/kalkan");
    expect(sitePath("de", "all_villas")).toBe("/de/villen");
    expect(sitePath("de", "search")).toBe("/de/suche");
    expect(sitePath("de", "contact")).toBe("/de/kontakt");
    expect(sitePath("de", "offer_request")).toBe("/de/angebot-anfragen");
    expect(sitePath("de", "reservation_check")).toBe("/de/buchungsstatus");
    expect(sitePath("de", "favorites")).toBe("/de/favoriten");
    expect(sitePath("tr", "blog_category", "rehber")).toBe("/tr/blog/kategori/rehber");
    expect(sitePath("tr", "page", "hakkimizda")).toBe("/tr/hakkimizda");
    expect(sitePath("tr", "home")).toBe("/tr/");
    expect(sitePath("tr", "reservation_check")).toBe("/tr/rezervasyon-kontrol");
    expect(sitePath("tr", "search")).toBe("/tr/arama");
    expect(sitePath("en", "search")).toBe("/en/search");
    expect(sitePath("tr", "booking_request")).toBe("/tr/rezervasyon-talebi");
    expect(sitePath("en", "booking_request")).toBe("/en/booking-request");
    expect(sitePath("tr", "contact")).toBe("/tr/iletisim");
    expect(sitePath("en", "contact")).toBe("/en/contact");
    expect(sitePath("tr", "offer_request")).toBe("/tr/teklif-al");
    expect(sitePath("en", "offer_request")).toBe("/en/get-an-offer");
    expect(sitePath("tr", "all_villas")).toBe("/tr/kiralik-villalar");
    expect(sitePath("en", "all_villas")).toBe("/en/villas-for-rent");
    expect(sitePath("tr", "favorites")).toBe("/tr/favoriler");
    expect(sitePath("en", "favorites")).toBe("/en/favorites");
    expect(sitePath("tr", "shared_favorites", "abc")).toBe("/tr/favori-listesi/abc");
    expect(routeSegments("en").private_villa).toBe("private-villa");
  });

  it("anahtar gereken adreste anahtar zorunlu; özel karakterler kodlanır", () => {
    expect(() => sitePath("tr", "villa")).toThrow();
    expect(sitePath("tr", "private_villa", "a/b?c")).toBe("/tr/ozel-villa/a%2Fb%3Fc");
  });

  it("sayfa slug'ı bölüm adlarıyla ve teknik yollarla çakışamaz (tüm dillerde)", () => {
    for (const s of [
      "villa",
      "blog",
      "bolge",
      "region",
      "rezervasyon-kontrol",
      "reservation-check",
      "arama",
      "search",
      "rezervasyon-talebi",
      "iletisim",
      "teklif-al",
      "contact",
      "get-an-offer",
      "booking-request",
      "api",
      "sitemap",
      "_astro",
    ])
      expect(isReservedPageSlug(s)).toBe(true);
    expect(isReservedPageSlug("hakkimizda")).toBe(false);
    expect(isReservedPageSlug("villalar")).toBe(false);
  });
});

describe("SEO yardımcıları", () => {
  it("başlık site adını bir kez ekler", () => {
    expect(pageTitle("Kaş Villaları", "Villa Kiralama")).toBe("Kaş Villaları | Villa Kiralama");
    expect(pageTitle("Villa Kiralama Kaş", "villa kiralama")).toBe("Villa Kiralama Kaş");
    expect(pageTitle("Başlık", null)).toBe("Başlık");
  });

  it("açıklama kelime sınırında kısalır", () => {
    const long = "kelime ".repeat(40);
    const out = clampDescription(long, 50)!;
    expect(out.length).toBeLessThanOrEqual(50);
    expect(out.endsWith("…")).toBe(true);
    expect(clampDescription("  ")).toBeNull();
    expect(clampDescription(null)).toBeNull();
  });

  it("hreflang: yalnız çevrilmiş diller + varsayılan dil varsa x-default", () => {
    expect(
      hreflangLinks(
        "https://site.com",
        [
          { locale: "tr", path: "/tr/a" },
          { locale: "en", path: "/en/a" },
        ],
        "tr",
      ),
    ).toEqual([
      { hreflang: "tr", href: "https://site.com/tr/a" },
      { hreflang: "en", href: "https://site.com/en/a" },
      { hreflang: "x-default", href: "https://site.com/tr/a" },
    ]);
    expect(hreflangLinks("https://site.com", [{ locale: "en", path: "/en/a" }], "tr")).toHaveLength(
      1,
    );
  });
});
