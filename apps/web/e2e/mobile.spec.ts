import { expect, test } from "@playwright/test";

/** Mobil (Pixel 7): JS'siz menü (<details>), yatay taşma yok, dokunma hedefleri görünür. */
test("mobil menü açılır ve gezinme çalışır; sayfalar yatay taşmaz", async ({ page }) => {
  await page.goto("/tr/");
  const toggle = page.locator(".menu-toggle > summary");
  await expect(toggle).toBeVisible();
  await expect(page.locator(".desktop-nav")).toBeHidden();
  await toggle.click();
  await page.locator(".menu-toggle").getByRole("link", { name: "Blog" }).click();
  await expect(page).toHaveURL(/\/tr\/blog$/);
  for (const path of [
    "/tr/",
    "/tr/villa/e2e-deniz-villasi",
    "/tr/blog/kalkanin-en-guzel-plajlari",
    "/tr/bolge/kalkan",
  ]) {
    await page.goto(path);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, path).toBeLessThanOrEqual(1);
  }
});
