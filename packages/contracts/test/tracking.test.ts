import { describe, expect, it } from "vitest";
import { cleanTracking, trackingCode } from "../src/index.ts";

describe("izleme kodları", () => {
  it.each([
    ["ga4Id", " g-abc123def4 ", "G-ABC123DEF4"],
    [
      "ga4Id",
      '<script async src="https://www.googletagmanager.com/gtag/js?id=G-ABC123DEF4"></script>',
      "G-ABC123DEF4",
    ],
    ["ga4Id", "UA-12345-1", undefined],
    ["metaPixelId", "fbq('init', '123456789012345'); fbq('track', 'PageView');", "123456789012345"],
    ["metaPixelId", "12345", undefined],
    ["googleAdsId", "AW-123456789/AbC-D_efG-h12", "AW-123456789"],
    [
      "googleAdsLabel",
      "gtag('event','conversion',{'send_to':'AW-123456789/AbC-D_efG-h12'})",
      "AbC-D_efG-h12",
    ],
    ["clarityId", '(window, document, "clarity", "script", "abcd1234ef");', "abcd1234ef"],
    ["tiktokPixelId", "ttq.load('C4ABCDEFGH1234567890');", "C4ABCDEFGH1234567890"],
    [
      "googleVerification",
      '<meta name="google-site-verification" content="abcDEF123_-abcDEF123_-abc" />',
      "abcDEF123_-abcDEF123_-abc",
    ],
    [
      "metaVerification",
      "facebook-domain-verification=abcdef1234567890abcdef12",
      "abcdef1234567890abcdef12",
    ],
    ["metaPixelId", "  ", null],
  ] as const)("%s: %s → %s", (key, raw, expected) => {
    expect(trackingCode(key, raw)).toBe(expected);
  });
  it("public yanıtta bozuk değer null olur", () => {
    const c = cleanTracking({ ga4Id: "G-ABC123DEF4", metaPixelId: "');alert(1)//", x: 1 });
    expect(c.ga4Id).toBe("G-ABC123DEF4");
    expect(c.metaPixelId).toBeNull();
    expect(cleanTracking(null).clarityId).toBeNull();
  });
});
