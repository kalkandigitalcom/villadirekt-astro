import { describe, expect, it } from "vitest";
import { localizeMenuHref } from "../../src/content/routes.ts";

describe("menü bağlantısı dile göre", () => {
  it.each([
    ["de", "/", "/de/"],
    ["tr", "/de/", "/tr/"],
    ["de", "/iletisim", "/de/kontakt"],
    ["en", "/tr/iletisim", "/en/contact"],
    ["de", "kiralik-villalar", "/de/villen"],
    ["en", "/kiralik-villalar?guests=4", "/en/villas-for-rent?guests=4"],
    ["tr", "/villen", "/tr/kiralik-villalar"],
  ])("%s: %s → %s", (locale, href, out) => {
    expect(localizeMenuHref(locale, href)).toBe(out);
  });
  it("tanınmayan yol ve dış adres korunur; başta / yoksa eklenir; # bağlantısızdır", () => {
    expect(localizeMenuHref("de", "/tr/hakkimizda")).toBe("/tr/hakkimizda");
    expect(localizeMenuHref("de", "/de/blog/yazi")).toBe("/de/blog/yazi");
    expect(localizeMenuHref("de", "bir-sayfa")).toBe("/bir-sayfa");
    expect(localizeMenuHref("de", "https://ornek.com/iletisim")).toBe("https://ornek.com/iletisim");
    expect(localizeMenuHref("de", "#")).toBeNull();
  });
});
