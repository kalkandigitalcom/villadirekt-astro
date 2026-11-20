import { expect, test } from "@playwright/test";
import { authFile, state } from "./helpers.ts";

/** Super Admin akışları: gerçek API + gerçek veritabanı; yalnız depolama/mail bellek içi. */
test.use({ storageState: authFile("superAdmin") });

const nextYear = new Date().getFullYear() + 1;

test("panel özeti yüklenir ve bölümler görünür", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Panel" })).toBeVisible();
  await expect(page.getByText("Bekleyen talep")).toBeVisible();
});

test("rezervasyon oluştur → ödemeyi onayla → iptal et; geçmiş ve denetim kaydı", async ({
  page,
}) => {
  page.on("dialog", (d) => void d.accept());
  await page.goto("/rezervasyonlar/yeni");
  await page.getByLabel(/^Villa/).selectOption({ label: "E2E Villa" });
  await page.getByLabel(/^Giriş/).fill(`${nextYear}-08-10`);
  await page.getByLabel(/^Çıkış/).fill(`${nextYear}-08-14`);
  await page.getByLabel(/^Ad soyad/).fill("Ayşe Yılmaz");
  await page.getByLabel(/^Telefon/).fill("+905339998877");
  await page.getByLabel(/^Kişi sayısı/).fill("3");
  // Canlı fiyat önizlemesi domain hesabından gelir (4 gece × 5.000 TL)
  await expect(page.getByText(/20\.000,00/).first()).toBeVisible();
  await page.getByRole("button", { name: "Rezervasyonu oluştur" }).click();
  await expect(page).toHaveURL(/\/rezervasyonlar\/[0-9a-f-]{36}$/);
  await expect(page.getByText("Bekliyor").first()).toBeVisible();

  await page.getByRole("button", { name: "Ödemeyi onayla" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Kaydet ve onayla" }).click();
  await expect(page.getByText("Onaylı").first()).toBeVisible();

  await page.getByRole("button", { name: "İptal et" }).first().click();
  const dlg = page.getByRole("dialog");
  await dlg.getByRole("button", { name: "İptal et" }).click();
  await expect(dlg.getByText(/Gerekçe zorunlu/)).toBeVisible(); // istemci doğrulaması; API de zorunlu tutar
  await dlg.getByLabel(/^Gerekçe/).fill("Misafir talebiyle iptal");
  await dlg.getByRole("button", { name: "İptal et" }).click();
  await expect(
    page.locator(".page-header, header, main").getByText("İptal", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Yeniden aç" })).toBeVisible();

  await page.goto("/denetim");
  await expect(page.getByText("reservation.status").first()).toBeVisible();
});

test("aynı tarihlere ikinci rezervasyon API tarafından reddedilir (çakışma)", async ({ page }) => {
  await page.goto("/rezervasyonlar/yeni");
  await page.getByLabel(/^Villa/).selectOption({ label: "E2E Villa" });
  await page.getByLabel(/^Giriş/).fill(`${nextYear}-07-02`);
  await page.getByLabel(/^Çıkış/).fill(`${nextYear}-07-04`);
  await page.getByLabel(/^Ad soyad/).fill("Çakışan Misafir");
  await page.getByLabel(/^Telefon/).fill("+905339998800");
  await page.getByRole("button", { name: "Rezervasyonu oluştur" }).click();
  await expect(page.getByRole("alert").or(page.locator(".toast-error")).first()).toBeVisible();
  await expect(page).toHaveURL(/\/rezervasyonlar\/yeni$/);
});

test("eşzamanlı ayar kaydı: ikinci yönetici 409 uyarısı alır, güncel veriyi yükleyip kaydedebilir", async ({
  browser,
}) => {
  const a = await browser.newContext({ storageState: authFile("superAdmin") });
  const b = await browser.newContext({ storageState: authFile("superAdmin") });
  const pa = await a.newPage();
  const pb = await b.newPage();
  await Promise.all([pa.goto("/ayarlar"), pb.goto("/ayarlar")]);
  // Ortak tohum değeri (public site testleri bunu bekler); test sonunda geri yazılır.
  await expect(pa.getByLabel(/^Site adı/)).not.toHaveValue("");
  const original = await pa.getByLabel(/^Site adı/).inputValue();
  await pa.getByLabel(/^Site adı/).fill("Birinci Ad");
  await pb.getByLabel(/^Site adı/).fill("İkinci Ad");
  await pa.getByRole("button", { name: "Kaydet" }).click();
  await expect(pa.getByText("Ayarlar kaydedildi.")).toBeVisible();
  await pb.getByRole("button", { name: "Kaydet" }).click();
  await expect(pb.getByRole("button", { name: "Güncel ayarları yükle" })).toBeVisible();
  await pb.getByRole("button", { name: "Güncel ayarları yükle" }).click();
  await expect(pb.getByLabel(/^Site adı/)).toHaveValue("Birinci Ad");
  await pb.getByLabel(/^Site adı/).fill("İkinci Ad");
  await pb.getByRole("button", { name: "Kaydet" }).click();
  await expect(pb.getByText("Ayarlar kaydedildi.")).toBeVisible();
  await expect(pb.getByText("Ayarlar kaydedildi.")).toBeHidden();
  await pb.getByLabel(/^Site adı/).fill(original);
  await pb.getByRole("button", { name: "Kaydet" }).click();
  await expect(pb.getByText("Ayarlar kaydedildi.")).toBeVisible();
  await a.close();
  await b.close();
});

test("manuel kur: kaydedilir, 'Manuel' görünür; TCMB kuru yokken geri dönüş kapalıdır", async ({
  page,
}) => {
  await page.goto("/ayarlar?tab=kurlar");
  // Yalnız "Etkin kurlar" kartı (kur geçmişi tablosunda da EUR satırı oluşur)
  const current = page.locator("section", {
    has: page.getByRole("heading", { name: /Etkin kurlar/ }),
  });
  const row = current.locator("tr", { hasText: "EUR" });
  await row.getByRole("button", { name: "Manuel kur gir" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel(/^1 EUR/).fill("41,25");
  await dlg.getByLabel(/^Not/).fill("Sözleşme kuru");
  await dlg.getByRole("button", { name: "Kaydet" }).click();
  await expect(row.getByText("Manuel")).toBeVisible();
  await expect(row.getByRole("cell", { name: /^41\.25/ }).first()).toBeVisible();
  await expect(row.getByRole("button", { name: "TCMB'ye dön" })).toBeDisabled();
  await page.goto("/denetim");
  await expect(page.getByText("exchange_rate.manual_set").first()).toBeVisible();
});

test("finans raporu ve CSV indirme", async ({ page }) => {
  await page.goto(`/finans?from=${nextYear}-01-01&to=${nextYear}-12-31`);
  await expect(page.getByText("Brüt ciro")).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "CSV indir" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^finans-.*\.csv$/);
});

test("sistem görevleri ve e-posta kuyruğu ekranı", async ({ page }) => {
  await page.goto("/sistem");
  await expect(page.getByRole("heading", { name: "Görevler ve e-posta" })).toBeVisible();
  await expect(page.getByText("tcmb-rates").or(page.getByText(/TCMB/)).first()).toBeVisible();
  await expect(page.getByText(/Bekleyen: \d+/)).toBeVisible();
});

test("tohumlanmış rezervasyon listede görünür ve detayı açılır", async ({ page }) => {
  const s = state();
  await page.goto("/rezervasyonlar");
  await expect(page.getByRole("cell", { name: "Deneme Misafir" })).toBeVisible();
  await page.goto(`/rezervasyonlar/${s.reservationId}`);
  await expect(page.getByText("Deneme Misafir").first()).toBeVisible();
});
