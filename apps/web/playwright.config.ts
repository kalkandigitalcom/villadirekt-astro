import { defineConfig, devices } from "@playwright/test";

/**
 * Public site E2E: `pnpm --filter @villa/web e2e` (admin/e2e/run.sh veritabanını, API'yi ve siteyi kurar).
 * Tarayıcı: CHROME_PATH (yoksa Playwright'ın kendi Chromium'u).
 */
const executablePath = process.env["CHROME_PATH"];
const launchOptions = executablePath ? { executablePath } : {};

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  timeout: 30_000,
  use: {
    baseURL: "http://localhost:4321",
    trace: "retain-on-failure",
    locale: "tr-TR",
    timezoneId: "Europe/Istanbul",
    launchOptions,
  },
  projects: [
    {
      name: "desktop",
      testMatch: /.*\.spec\.ts/,
      testIgnore: /mobile/,
      use: { ...devices["Desktop Chrome"], launchOptions },
    },
    {
      name: "mobile",
      testMatch: /mobile\.spec\.ts/,
      use: { ...devices["Pixel 7"], launchOptions },
    },
  ],
});
