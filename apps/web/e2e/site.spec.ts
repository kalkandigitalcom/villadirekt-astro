import { expect, test } from "@playwright/test";
import { jsonLd, state, watchErrors, watchScripts } from "./helpers.ts";

/** Public site: gerçek API + tohum içeriği (sayfa, blog, menü, villa, gizli bağlantı, paylaşım listesi). */

test("kök adres varsayılan dile yönlenir; anasayfa SEO, menü, dil seçici; az JavaScript; CSP ihlali yok", async ({
  page,
}) => {
  const errors = watchErrors(page);
  const js = watchScripts(page);
  await page.goto("/");
  await expect(page).toHaveURL(/\/tr\/$/);
  await expect(page).toHaveTitle("Kalkan'da size özel villalar | Kalkan Villaları");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kalkan'da size özel villalar");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    "http://localhost:4321/tr/",
  );
  await expect(page.locator('link[hreflang="x-default"]')).toHaveAttribute(
    "href",
    "http://localhost:4321/tr/",
  );
  const nav = page.locator(".desktop-nav").getByRole("navigation");
  await expect(nav.getByRole("link")).toHaveText(["Hakkımızda", "Kalkan Villaları", "Blog"]);
  const ld = await jsonLd(page);
  expect(ld.map((x) => x["@type"])).toEqual(["WebSite", "Organization", "ItemList"]);
  await page.locator("[data-lang] summary").click();
  await page.locator("[data-lang]").getByRole("link", { name: "English" }).click();
  await expect(page).toHaveURL(/\/en\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Private villas in Kalkan");
  await expect(page.locator(".desktop-nav").getByRole("link")).toHaveText([
    "About",
    "Kalkan villas",
    "Blog",
  ]);
  await page.waitForLoadState("networkidle");
  expect(await js.bytes()).toBeLessThan(350 * 1024); // sıkıştırılmamış, iki sayfa; React ve arama kutusu adası dahil
  expect(errors).toEqual([]);
});

test("villa sayfası: içerik, yapılandırılmış veri, dil alternatifleri; eski slug kalıcı yönlenir", async ({
  page,
}) => {
  const errors = watchErrors(page);
  const res = await page.goto("/tr/villa/e2e-villa");
  expect(res?.request().redirectedFrom()?.url()).toContain("/tr/villa/e2e-villa");
  await expect(page).toHaveURL(/\/tr\/villa\/e2e-deniz-villasi(\?guests=\d+)?$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("E2E Deniz Villası");
  await expect(page.getByText("Özel havuz ve geniş bahçe.")).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Konum" }).getByRole("link", { name: "Kalkan" }),
  ).toHaveAttribute("href", "/tr/bolge/kalkan");
  await expect(page.locator('link[hreflang="en"]')).toHaveAttribute(
    "href",
    "http://localhost:4321/en/villa/e2e-sea-villa",
  );
  const ld = await jsonLd(page);
  const house = ld.find((x) => x["@type"] === "House");
  expect(house).toMatchObject({ name: "E2E Deniz Villası", occupancy: { maxValue: 8 } });
  expect(ld.some((x) => x["@type"] === "BreadcrumbList")).toBe(true);
  for (const leak of ["E2E Villa", "commission", "owner"])
    expect(await page.content()).not.toContain(`"${leak}"`);
  expect(errors).toEqual([]);
});

test("CMS sayfası: zararlı HTML temizlenmiş; olmayan sayfa 404 + noindex", async ({ page }) => {
  let dialog = false;
  page.on("dialog", (d) => {
    dialog = true;
    void d.dismiss();
  });
  await page.goto("/tr/hakkimizda");
  await expect(page.locator(".pg-text strong")).toHaveText("villa kiralama");
  expect(await page.locator(".pg-text script").count()).toBe(0);
  expect(dialog).toBe(false);
  const res = await page.goto("/tr/olmayan-bir-sayfa");
  expect(res?.status()).toBe(404);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sayfa bulunamadı");
});

test("blog: liste → yazı → kategori; BlogPosting verisi; ?page=1 kanonik adrese yönlenir", async ({
  page,
}) => {
  await page.goto("/tr/blog");
  await page
    .getByRole("heading", { name: "Kalkan'ın En Güzel Plajları" })
    .getByRole("link")
    .click();
  await expect(page).toHaveURL(/\/tr\/blog\/kalkanin-en-guzel-plajlari$/);
  await expect(page.locator("[data-post-text] h2")).toHaveText("Kaputaş");
  const ld = await jsonLd(page);
  expect(ld.find((x) => x["@type"] === "BlogPosting")).toMatchObject({
    headline: "Kalkan'ın En Güzel Plajları",
    author: { name: "Editör" },
  });
  await page.locator("main").getByRole("link", { name: "Kalkan Rehberi" }).first().click();
  await expect(page).toHaveURL(/\/tr\/blog\/kategori\/kalkan-rehberi$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Kalkan Rehberi");
  await page.goto("/tr/blog?page=1");
  await expect(page).toHaveURL(/\/tr\/blog$/);
  expect((await page.goto("/tr/blog?page=9"))?.status()).toBe(404);
});

test("gizli villa bağlantısı: taslak villa açılır, noindex ve önbelleksiz; yanlış token 404", async ({
  page,
}) => {
  const s = state();
  const res = await page.goto(s.privatePath);
  expect(res?.status()).toBe(200);
  expect(res?.headers()["cache-control"]).toBe("private, no-store");
  expect(res?.headers()["x-robots-tag"]).toBe("noindex, nofollow");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Gizli Koy Villası");
  await expect(page.getByRole("note")).toContainText("özel bir bağlantı");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
  expect(await page.locator('script[type="application/ld+json"]').count()).toBe(0);
  expect(
    (await page.goto(s.privatePath.replace(/.$/, (c) => (c === "A" ? "B" : "A"))))?.status(),
  ).toBe(404);
});

test("paylaşım listesi: seçilen villalar; yayında olmayan villa yalnız listenin içinden açılır", async ({
  page,
}) => {
  await page.goto(state().sharedListPath);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ayşe Hanım için seçtiklerimiz");
  await expect(page.locator("article h3")).toHaveText(["E2E Deniz Villası", "Gizli Koy Villası"]);
  await page.getByRole("link", { name: "Gizli Koy Villası" }).click();
  await expect(page).toHaveURL(new RegExp(`${state().sharedListPath}/[0-9a-f-]{36}$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Gizli Koy Villası");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
});

test("rezervasyon kontrol: bağlantıdaki token ile voucher görünür (token sunucuya URL ile gitmez); geçersiz token mesajı", async ({
  page,
}) => {
  const errors = watchErrors(page);
  const js = watchScripts(page);
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  const url = new URL(state().reservationCheckUrl);
  await page.goto(url.pathname + url.hash);
  const box = page.locator("#voucher");
  await expect(box).toBeVisible();
  await expect(box).toContainText("Deneme Misafir");
  await expect(box).toContainText(/REZ-/);
  await expect(box).toContainText("E2E Deniz Villası");
  expect(requests.some((u) => u.includes(url.hash.slice(1)))).toBe(false); // token hiçbir URL'de yok
  expect(await js.bytes()).toBeLessThan(100 * 1024); // performans bütçesi
  await page.goto(`${url.pathname}#yanlis-token-yanlis-token-yanlis`);
  await expect(page.getByRole("status")).toContainText("kod ile yeniden");
  await page.goto(url.pathname);
  await expect(page.getByRole("status")).toContainText("Rezervasyon kodunuzu");
  // Bağlantısız: kod + e-posta/telefon formu; yanlış bilgi uyarısı
  await page.getByLabel("Rezervasyon kodu").fill("REZ-2020-0001");
  await page.getByLabel("E-posta veya telefon").fill("yok@example.com");
  await page.getByRole("button", { name: "Rezervasyonumu göster" }).click();
  await expect(page.getByRole("alert")).toContainText("bulamadık");
  expect(errors.filter((e) => !e.includes("404"))).toEqual([]);
});

test("robots.txt ve sitemap.xml: token'lı yollar taranmaz; yayındaki adresler hreflang ile", async ({
  request,
}) => {
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("Disallow: /*/ozel-villa/");
  expect(robots).toContain("Sitemap: http://localhost:4321/sitemap.xml");
  const xml = await (await request.get("/sitemap.xml")).text();
  expect(xml).toContain("<loc>http://localhost:4321/tr/villa/e2e-deniz-villasi</loc>");
  expect(xml).toContain('hreflang="en" href="http://localhost:4321/en/villa/e2e-sea-villa"');
  expect(xml).not.toContain("gizli-koy");
  expect(xml).not.toContain("e2e-villa<");
});

test("güvenlik başlıkları: CSP (unsafe-inline yok), çerçeveleme yasak, nosniff", async ({
  request,
}) => {
  const res = await request.get("/tr/");
  const h = res.headers();
  expect(h["content-security-policy"]).toContain("script-src 'self'");
  expect(h["content-security-policy"]).not.toContain("unsafe-inline");
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["x-frame-options"]).toBe("DENY");
  // Köprü yalnız izinli uçları iletir
  expect((await request.get("/api/public/v1/sitemap")).status()).toBe(404);
});
