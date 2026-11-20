import { defineConfig, devices } from "@playwright/test";

/**
 * E2E: `pnpm --filter @villa/admin e2e` (e2e/run.sh veritabanını, API'yi ve önizlemeyi kurar).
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
    baseURL: "http://localhost:4173",
    trace: "retain-on-failure",
    locale: "tr-TR",
    timezoneId: "Europe/Istanbul",
    launchOptions,
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    {
      name: "desktop",
      testMatch: /.*\.spec\.ts/,
      testIgnore: /mobile/,
      dependencies: ["setup"],
      use: { ...devices["Desktop Chrome"], launchOptions },
    },
    {
      name: "mobile",
      testMatch: /mobile\.spec\.ts/,
      dependencies: ["setup"],
      use: { ...devices["Pixel 7"], launchOptions },
    },
  ],
});
