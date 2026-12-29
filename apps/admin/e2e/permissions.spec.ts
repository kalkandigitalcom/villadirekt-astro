import { expect, test } from "@playwright/test";
import { authFile } from "./helpers.ts";

/** Sınırlı rol (Görüntüleyici): menü gizler, sayfa korur, API her durumda 403 verir. */
test.use({ storageState: authFile("viewer") });

test("menüde yetkisiz modüller yok", async ({ page }) => {
  await page.goto("/rezervasyonlar");
  const nav = page.getByRole("navigation", { name: "Ana menü" });
  await expect(nav.getByRole("link", { name: "Rezervasyonlar" })).toBeVisible();
  for (const name of [
    "Finans ve komisyon",
    "Kullanıcılar",
    "Roller ve izinler",
    "Ayarlar",
    "Turizm belgeleri",
  ])
    await expect(nav.getByRole("link", { name })).toHaveCount(0);
});

test("yetkisiz sayfaya doğrudan gidince 'yetkiniz yok'", async ({ page }) => {
  for (const path of ["/finans", "/kullanicilar", "/ayarlar", "/sistem"]) {
    await page.goto(path);
    await expect(page.getByText("Bu bölüm için yetkiniz yok")).toBeVisible();
  }
});

test("arayüz atlanırsa API yine reddeder (403)", async ({ page }) => {
  await page.goto("/");
  const origin = "http://localhost:4173";
  const res = await page.request.get("/api/admin/v1/reports/finance?from=2026-01-01&to=2026-12-31");
  expect(res.status()).toBe(403);
  const put = await page.request.put("/api/admin/v1/exchange-rates/EUR", {
    data: { rate: "1", note: null },
    headers: { origin },
  });
  expect(put.status()).toBe(403);
  const run = await page.request.post("/api/admin/v1/system/jobs/tcmb-rates/run", {
    headers: { origin },
  });
  expect(run.status()).toBe(403);
});

test("kişisel veri maskeli: misafir telefonu açık görünmez", async ({ page }) => {
  await page.goto("/rezervasyonlar");
  await expect(page.getByRole("cell", { name: /^REZ-/ }).first()).toBeVisible();
  await expect(page.getByRole("cell", { name: "Deneme Misafir" })).toHaveCount(0);
  await expect(page.getByText("+905321112233")).toHaveCount(0);
});
