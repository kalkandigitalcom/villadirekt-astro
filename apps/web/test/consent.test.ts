import { describe, expect, it } from "vitest";
import {
  consentSignals,
  CONSENT_VERSION,
  DEFAULT_SIGNALS,
  GTM_ID,
  parseConsent,
  serializeConsent,
  trackingCookieNames,
} from "../src/lib/consent.ts";

const now = new Date("2026-12-23T12:00:00Z");

describe("çerez izni", () => {
  it("kayıt okunur; bozuk, eski sürüm, gelecek tarihli veya 12 aydan eski kayıt yeniden sorulur", () => {
    const ok = serializeConsent({ analytics: true, marketing: false }, now);
    expect(parseConsent(ok, now)).toEqual({ analytics: true, marketing: false });
    expect(parseConsent(null, now)).toBeNull();
    expect(parseConsent("{bozuk", now)).toBeNull();
    expect(
      parseConsent(
        JSON.stringify({
          v: CONSENT_VERSION + 1,
          analytics: true,
          marketing: true,
          at: now.toISOString(),
        }),
        now,
      ),
    ).toBeNull();
    expect(
      parseConsent(
        JSON.stringify({
          v: CONSENT_VERSION,
          analytics: "evet",
          marketing: true,
          at: now.toISOString(),
        }),
        now,
      ),
    ).toBeNull();
    expect(
      parseConsent(
        serializeConsent({ analytics: true, marketing: true }, new Date("2026-12-30T00:00:00Z")),
        now,
      ),
    ).toBeNull();
    expect(
      parseConsent(
        serializeConsent({ analytics: true, marketing: true }, new Date("2025-12-01T00:00:00Z")),
        now,
      ),
    ).toBeNull();
    expect(
      parseConsent(
        serializeConsent({ analytics: false, marketing: false }, new Date("2026-01-10T00:00:00Z")),
        now,
      ),
    ).toEqual({ analytics: false, marketing: false });
  });

  it("Consent Mode v2: varsayılan reddedildi; analiz ve pazarlama ayrı ayrı", () => {
    expect(DEFAULT_SIGNALS).toMatchObject({
      analytics_storage: "denied",
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      security_storage: "granted",
    });
    expect(consentSignals({ analytics: true, marketing: false })).toEqual({
      analytics_storage: "granted",
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
    });
  });

  it("izin verilmeyen kategorinin çerezleri silinecekler listesine girer; site çerezleri hiç", () => {
    const all = [
      "_ga",
      "_ga_ABC123",
      "_gid",
      "_gat_UA",
      "_gcl_au",
      "_fbp",
      "_fbc",
      "villa-currency",
      "garage",
    ];
    expect(trackingCookieNames(all, { analytics: false, marketing: true })).toEqual([
      "_ga",
      "_ga_ABC123",
      "_gid",
      "_gat_UA",
    ]);
    expect(trackingCookieNames(all, { analytics: true, marketing: false })).toEqual([
      "_gcl_au",
      "_fbp",
      "_fbc",
    ]);
    expect(trackingCookieNames(all, { analytics: true, marketing: true })).toEqual([]);
  });

  it("izin, sonradan eklenen aracı kapsamaz: yeniden sorulur", () => {
    const now = new Date("2026-12-28T10:00:00Z");
    const raw = serializeConsent({ analytics: true, marketing: true }, now, ["ga4Id"]);
    expect(parseConsent(raw, now, ["ga4Id"])).toEqual({ analytics: true, marketing: true });
    expect(parseConsent(raw, now, ["ga4Id", "metaPixelId"])).toBeNull();
  });

  it("GTM kimliği yalnız harf/rakam (betiğe güvenle yerleşir)", () => {
    expect(GTM_ID.test("GTM-AB12CD3")).toBe(true);
    for (const bad of ["gtm-ab12cd3", "GTM-12", "GTM-AB'); x//", "UA-123456"])
      expect(GTM_ID.test(bad)).toBe(false);
  });
});
