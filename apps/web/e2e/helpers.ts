import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";

/** Tohum betiğinin yazdığı durum (tek kullanımlık E2E veritabanına ait). */
export interface SiteState {
  privatePath: string;
  sharedListPath: string;
  reservationCheckUrl: string;
}
export const state = (): SiteState =>
  JSON.parse(
    readFileSync(process.env["E2E_STATE"] ?? "/tmp/villa-e2e/state.json", "utf8"),
  ) as SiteState;

/** Sayfadaki CSP ihlalleri ve konsol hataları (her testte sıfır olmalı). */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

/** Sayfanın yüklediği JavaScript bayt toplamı (performans bütçesi). */
/** Sayfaların istediği betikler; boyut sonda dosyalar yeniden okunarak toplanır (sayfa değişimi sayımı bozmaz). */
export function watchScripts(page: Page): { bytes: () => Promise<number> } {
  const urls = new Set<string>();
  page.on("request", (r) => {
    if (r.resourceType() === "script") urls.add(r.url());
  });
  return {
    bytes: async () => {
      let sum = 0;
      for (const url of urls) sum += (await (await page.request.get(url)).body()).length;
      return sum;
    },
  };
}

export async function jsonLd(page: Page): Promise<Record<string, unknown>[]> {
  const raw = await page.locator('script[type="application/ld+json"]').allTextContents();
  return raw.map((x) => JSON.parse(x) as Record<string, unknown>);
}
