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
      analytics: { gtmId: string | null };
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
