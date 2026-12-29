import { expect, test } from "@playwright/test";
import { authFile } from "./helpers.ts";

/** Mobil görünüm (Pixel 7): menü çekmece, tablolar kart düzeni, diyaloglar ekrana sığar. */
test.use({ storageState: authFile("superAdmin") });

test("menü çekmecesi açılır, sayfa geçişinde kapanır", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Ana menü" });
  const toggle = page.getByRole("button", { name: "Menüyü aç" });
  await expect(toggle).toBeVisible();
  await expect(nav).not.toBeInViewport();
  await toggle.click();
  await expect(nav).toBeInViewport();
  await nav.getByRole("link", { name: "Rezervasyonlar" }).click();
  await expect(page).toHaveURL(/\/rezervasyonlar$/);
  await expect(nav).not.toBeInViewport();
});

test("tablolar kart düzenine geçer (başlık gizli, hücre etiketli)", async ({ page }) => {
  await page.goto("/rezervasyonlar");
  await expect(page.getByRole("cell", { name: /REZ-/ }).first()).toBeVisible();
  await expect(page.locator("table thead").first()).toBeHidden();
  const cell = page.locator("table tbody td[data-label]").first();
  await expect(cell).toBeVisible();
  const before = await cell.evaluate((el) => getComputedStyle(el, "::before").content);
  expect(before).not.toBe("none");
  // Yatay kaydırma yok
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});

test("ayarlar formu ve diyalog mobilde kullanılabilir", async ({ page }) => {
  await page.goto("/ayarlar?tab=kurlar");
  await page
    .getByRole("button", { name: /kuru elle gir/ })
    .first()
    .click();
  const dlg = page.getByRole("dialog");
  await expect(dlg).toBeInViewport();
  const box = await dlg.boundingBox();
  const viewport = page.viewportSize();
  expect(box && viewport && box.width <= viewport.width).toBe(true);
  await dlg.getByRole("button", { name: "Vazgeç" }).click();
});

test("içerik düzenleyici ve menü ekranı mobilde taşmaz", async ({ page }) => {
  for (const path of [
    "/icerik/sayfalar/yeni",
    "/icerik/menu",
    "/icerik/blog",
    "/villalar",
    "/ayarlar?tab=gorseller",
  ]) {
    await page.goto(path);
    await expect(page.locator("main h1")).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, path).toBeLessThanOrEqual(1);
  }
  await page.goto("/icerik/sayfalar/yeni");
  await expect(page.getByLabel(/^Başlık/)).toBeInViewport();
});
