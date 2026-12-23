import { describe, expect, it } from "vitest";
import { localizeHref } from "../../src/content/routes.ts";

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
    expect(localizeHref(locale, href)).toBe(out);
  });
  it("tanınmayan yol ve dış adres korunur; başta / yoksa eklenir; # bağlantısızdır", () => {
    expect(localizeHref("de", "/tr/hakkimizda")).toBe("/tr/hakkimizda");
    expect(localizeHref("de", "/de/blog/yazi")).toBe("/de/blog/yazi");
    expect(localizeHref("de", "bir-sayfa")).toBe("/bir-sayfa");
    expect(localizeHref("de", "https://ornek.com/iletisim")).toBe("https://ornek.com/iletisim");
    expect(localizeHref("de", "#")).toBeNull();
  });
});
