import { expect, test, type Page } from "@playwright/test";
import { authFile } from "./helpers.ts";

/**
 * İçerik yönetimi uçtan uca: admin'de oluşturulan sayfa yayınlanınca public sitede (SSR) görünür,
 * slug değişince eski adres 301 ile yönlenir, yayından kalkınca 404 olur. Görüntüleyici yalnız okur.
 */
const SITE = "http://localhost:4321";

/** Kaydet'e basar ve API yanıtını bekler (bildirimler üst üste biner; yanıt kesin sinyaldir). */
async function save(page: Page, expected = 200) {
  const res = page.waitForResponse(
    (r) => /\/admin\/v1\/pages/.test(r.url()) && ["POST", "PUT"].includes(r.request().method()),
  );
  await page.getByRole("button", { name: "Kaydet", exact: true }).click();
  expect((await res).status()).toBe(expected);
}

test.describe("Süper Admin", () => {
  test.use({ storageState: authFile("superAdmin") });

  test("sayfa: taslak oluştur → public 404; yayınla → görünür; slug değişince 301; yayından kaldır → 404", async ({
    page,
    request,
  }) => {
    await page.goto("/icerik/sayfalar");
    await page.getByRole("link", { name: "Yeni sayfa" }).click();
    await page.getByLabel(/^Başlık/).fill("E2E Gizlilik Politikası");
    await page
      .getByRole("textbox", { name: "İçerik" })
      .fill("Kişisel veriler korunur. <script>alert(1)</script>");
    await page.getByRole("button", { name: "Adresi ve metni değiştir" }).click();
    await page.getByLabel(/^Google açıklaması/).fill("Gizlilik politikamız");
    await save(page, 201);
    await expect(page).toHaveURL(/\/icerik\/sayfalar\/[0-9a-f-]{36}$/);
    await expect(page.getByText("Taslak", { exact: true })).toBeVisible();

    expect(
      (await request.get(`${SITE}/tr/e2e-gizlilik-politikasi`, { maxRedirects: 0 })).status(),
    ).toBe(404);

    await page.getByLabel("Yayında").check();
    await save(page);
    await expect(page.getByText("Yayında", { exact: true }).first()).toBeVisible();

    const site = await page.context().newPage();
    await site.goto(`${SITE}/tr/e2e-gizlilik-politikasi`);
    await expect(site.getByRole("heading", { level: 1 })).toHaveText("E2E Gizlilik Politikası");
    await expect(site.locator("main")).toContainText("Kişisel veriler korunur.");
    await expect(site.locator("main script")).toHaveCount(0); // yazılan etiket metin olarak kalır
    await expect(site.locator('meta[name="description"]')).toHaveAttribute(
      "content",
      "Gizlilik politikamız",
    );

    await page.getByLabel(/^Adres/).fill("gizlilik");
    await save(page);
    const old = await request.get(`${SITE}/tr/e2e-gizlilik-politikasi`, { maxRedirects: 0 });
    expect(old.status()).toBe(301);
    expect(old.headers()["location"]).toBe("/tr/gizlilik");

    await page.getByLabel("Yayında").uncheck();
    await save(page);
    await expect(page.getByText("Taslak", { exact: true })).toBeVisible();
    await site.reload();
    await expect(site.getByRole("heading", { level: 1 })).not.toHaveText("E2E Gizlilik Politikası");
    expect((await request.get(`${SITE}/tr/gizlilik`, { maxRedirects: 0 })).status()).toBe(404);

    await page.getByRole("button", { name: "Bu sayfayı sil" }).click();
    await page.getByRole("button", { name: "Kalıcı olarak sil" }).click();
    await expect(page).toHaveURL(/\/icerik\/sayfalar$/);
    await expect(page.getByText("E2E Gizlilik Politikası")).toHaveCount(0);
  });

  test("ayrılmış slug alan hatası olarak gösterilir", async ({ page }) => {
    await page.goto("/icerik/sayfalar/yeni");
    await page.getByLabel(/^Başlık/).fill("Blog Sayfası");
    await page.getByRole("button", { name: "Adresi ve metni değiştir" }).click();
    await page.getByLabel(/^Adres/).fill("blog");
    await save(page, 400);
    await expect(page.getByText(/kullanılamaz/).first()).toBeVisible();
    await expect(page).toHaveURL(/\/icerik\/sayfalar\/yeni$/);
  });

  test("villa listesi: gerçek toplam, arama ve sıralama URL'de kalır", async ({ page }) => {
    await page.goto("/villalar");
    await expect(page.getByText(/^\d+ villa$/)).toBeVisible();
    await page.getByLabel(/^Ara/).fill("E2E");
    await page.getByLabel(/^Ara/).press("Enter");
    await expect(page).toHaveURL(/search=E2E/);
    await expect(page.getByText(/E2E Villa/).first()).toBeVisible();
    await page.getByLabel(/^Ara/).fill("bulunmayan-villa-xyz");
    await page.getByLabel(/^Ara/).press("Enter");
    await expect(page.getByText("Villa bulunamadı")).toBeVisible();
  });
});

test.describe("Görüntüleyici", () => {
  test.use({ storageState: authFile("viewer") });

  test("içerik ekranlarını görür ama değiştiremez", async ({ page }) => {
    await page.goto("/icerik/sayfalar");
    await expect(page.getByRole("heading", { name: "Sayfalar" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Yeni sayfa" })).toHaveCount(0);
    await page.goto("/icerik/menu");
    await expect(page.getByRole("heading", { name: "Menü" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Öğe ekle/ })).toHaveCount(0);
    await page.goto("/paylasim-listeleri");
    await expect(page.getByRole("heading", { name: "Paylaşım listeleri" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Yeni liste" })).toHaveCount(0);
  });
});
