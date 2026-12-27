import { pageTranslations, pages, siteSettings } from "@villa/db/schema";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { expectStatus, json } from "./fixtures.ts";
import {
  bootstrapSuperAdmin,
  createTestEnv,
  ensureSession,
  hasInfra,
  type LoggedIn,
  type TestEnv,
} from "./harness.ts";

/** Ayarlar: GTM kimliği ve çerez politikası sayfası; site ayarlarında yayınlanması. */
describe.skipIf(!hasInfra)("Çerez onayı ve GTM ayarları", () => {
  let env: TestEnv;
  let root: LoggedIn;
  beforeAll(async () => {
    env = await createTestEnv();
    root = await bootstrapSuperAdmin(env);
  });
  afterAll(() => env?.close());
  beforeEach(() => ensureSession(env, root));

  const site = async () =>
    json<{
      analytics: { gtmId: string | null } & Record<string, string | null>;
      legal: { cookies: { title: string; path: string } | null };
    }>(
      await expectStatus(
        await env.app.request("/public/v1/site/tr", { headers: { "x-real-ip": "203.0.113.40" } }),
        200,
      ),
    );
  const base = async () => {
    const s = await json<{ updatedAt: string }>(await root.client.get("/settings"));
    return {
      expectedUpdatedAt: s.updatedAt,
      defaultLocale: "tr",
      multilingualEnabled: true,
      prepaymentPercent: 20,
      maxStayNights: 90,
      orphanGapRuleEnabled: true,
      heroEnabled: true,
      watermarkEnabled: false,
    };
  };

  it("Analiz ve reklam: kodlar ayıklanıp kaydedilir, yayınlanır; bozuk kod reddedilir; genel ayar kaydı silmez", async () => {
    const put = async (tracking: Record<string, string | null>) =>
      root.client.put("/settings/tracking", {
        expectedUpdatedAt: (await base()).expectedUpdatedAt,
        tracking,
      });
    expect((await put({ metaPixelId: "abc" })).status).toBe(400);
    const saved = await json<{ tracking: Record<string, string | null> }>(
      await expectStatus(
        await put({ ga4Id: "g-abc123def4", metaPixelId: "fbq('init', '123456789012345');" }),
        200,
      ),
    );
    expect(saved.tracking).toMatchObject({
      ga4Id: "G-ABC123DEF4",
      metaPixelId: "123456789012345",
      tiktokPixelId: null,
    });
    await expectStatus(await root.client.put("/settings", await base()), 200);
    expect((await site()).analytics).toMatchObject({
      gtmId: null,
      ga4Id: "G-ABC123DEF4",
      metaPixelId: "123456789012345",
    });
    await expectStatus(await put({}), 200);
    expect((await site()).analytics["ga4Id"]).toBeNull();
  });

  it("GTM kimliği doğrulanır, büyük harfe çevrilir; boş = kapalı; gönderilmezse değişmez", async () => {
    expect((await site()).analytics.gtmId).toBeNull();
    for (const bad of ["GTM-12", "UA-12345", "GTM-ABC'); alert(1)//", "GTM-ABCD EFG"])
      expect(
        (await root.client.put("/settings", { ...(await base()), gtmContainerId: bad })).status,
      ).toBe(400);
    const saved = await json<{ gtmContainerId: string }>(
      await expectStatus(
        await root.client.put("/settings", { ...(await base()), gtmContainerId: " gtm-ab12cd3 " }),
        200,
      ),
    );
    expect(saved.gtmContainerId).toBe("GTM-AB12CD3");
    expect((await site()).analytics.gtmId).toBe("GTM-AB12CD3");
    await expectStatus(await root.client.put("/settings", await base()), 200);
    expect((await site()).analytics.gtmId).toBe("GTM-AB12CD3");
    await expectStatus(
      await root.client.put("/settings", { ...(await base()), gtmContainerId: "" }),
      200,
    );
    expect((await site()).analytics.gtmId).toBeNull();
    // Veritabanı da biçimsiz değeri reddeder (savunma derinliği).
    await expect(
      env.database.db.update(siteSettings).set({ gtmContainerId: "<script>" }),
    ).rejects.toThrow();
  });

  it("Instagram: ad, @ad ya da profil bağlantısı kabul edilir; boş = kapalı, gönderilmezse değişmez", async () => {
    const shown = async () => ((await site()) as unknown as { instagram: string | null }).instagram;
    const put = async (instagramUsername?: string) =>
      root.client.put("/settings", {
        ...(await base()),
        ...(instagramUsername === undefined ? {} : { instagramUsername }),
      });
    expect(await shown()).toBeNull();
    for (const [given, name] of [
      ["VillaDirekt", "villadirekt"],
      [" @villa.direkt_1 ", "villa.direkt_1"],
      ["https://www.instagram.com/villadirekt/?igsh=abc", "villadirekt"],
    ] as const) {
      await expectStatus(await put(given), 200);
      expect(await shown()).toBe(name);
    }
    for (const bad of ["villa direkt", "javascript:alert(1)", "a".repeat(31)])
      expect((await put(bad)).status).toBe(400);
    await expectStatus(await put(), 200);
    expect(await shown()).toBe("villadirekt");
    await expectStatus(await put(""), 200);
    expect(await shown()).toBeNull();
  });

  it("sosyal medya: ad ya da bağlantı adrese çevrilir, başka siteye bağlantı reddedilir", async () => {
    const shown = async () =>
      ((await site()) as unknown as { social: { name: string; url: string }[] }).social;
    const put = async (socialLinks?: object) =>
      root.client.put("/settings", { ...(await base()), ...(socialLinks ? { socialLinks } : {}) });
    expect(await shown()).toEqual([]);
    const links = {
      facebook: "https://www.facebook.com/profile.php?id=1000123&ref=x",
      tiktok: "@villadirekt",
      youtube: "youtube.com/@villadirekt/",
      pinterest: "https://tr.pinterest.com/villadirekt/?invite=1",
      linkedin: "",
    };
    await expectStatus(await put(links), 200);
    const expected = [
      { name: "Facebook", url: "https://www.facebook.com/profile.php?id=1000123" },
      { name: "TikTok", url: "https://www.tiktok.com/@villadirekt" },
      { name: "YouTube", url: "https://youtube.com/@villadirekt" },
      { name: "Pinterest", url: "https://tr.pinterest.com/villadirekt" },
    ];
    expect(await shown()).toEqual(expected);
    for (const bad of [
      { facebook: "https://kotu-site.com/facebook.com" },
      { x: "https://x.com.kotu-site.com/a" },
      { youtube: "javascript:alert(1)" },
      { tiktok: "https://www.tiktok.com/" },
    ])
      expect((await put(bad)).status).toBe(400);
    await expectStatus(await put(), 200);
    expect(await shown()).toEqual(expected);
    await expectStatus(await put({}), 200);
    expect(await shown()).toEqual([]);
  });

  it("çerez politikası sayfası: seçilen yayındaki sayfa bağlanır; olmayan sayfa reddedilir", async () => {
    const [p] = await env.database.db.insert(pages).values({ isActive: true }).returning();
    await env.database.db
      .insert(pageTranslations)
      .values({ pageId: p!.id, locale: "tr", title: "Çerez Politikası", slug: "cerez-politikasi" });
    expect(
      (
        await root.client.put("/settings", {
          ...(await base()),
          cookiePageId: "00000000-0000-4000-8000-000000000000",
        })
      ).status,
    ).toBe(400);
    await expectStatus(
      await root.client.put("/settings", { ...(await base()), cookiePageId: p!.id }),
      200,
    );
    expect((await site()).legal.cookies).toEqual({
      title: "Çerez Politikası",
      path: "/tr/cerez-politikasi",
    });
  });
  it("ana para birimi: varsayılan TL; seçilir, public sitede yayınlanır; gönderilmezse değişmez; geçersiz reddedilir", async () => {
    const pub = async () =>
      json<{ defaultCurrency: string }>(
        await expectStatus(
          await env.app.request("/public/v1/site/tr", { headers: { "x-real-ip": "203.0.113.41" } }),
          200,
        ),
      );
    expect(
      (await json<{ defaultCurrency: string }>(await root.client.get("/settings"))).defaultCurrency,
    ).toBe("TRY");
    expect(
      (await root.client.put("/settings", { ...(await base()), defaultCurrency: "JPY" })).status,
    ).toBe(400);
    const saved = await json<{ defaultCurrency: string }>(
      await expectStatus(
        await root.client.put("/settings", { ...(await base()), defaultCurrency: "EUR" }),
        200,
      ),
    );
    expect(saved.defaultCurrency).toBe("EUR");
    expect((await pub()).defaultCurrency).toBe("EUR");
    // Para birimini göndermeyen eski istemci ayarı bozmaz.
    await expectStatus(await root.client.put("/settings", await base()), 200);
    expect(
      (await json<{ defaultCurrency: string }>(await root.client.get("/settings"))).defaultCurrency,
    ).toBe("EUR");
  });
});
