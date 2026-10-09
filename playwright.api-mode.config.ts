import { defineConfig, devices } from "@playwright/test";

/**
 * Api-mode journeys against the owner's already-running local test stack (web :3100, API :4100).
 * No webServer is started. Run: pnpm exec playwright test -c playwright.api-mode.config.ts
 */
export default defineConfig({
  testDir: "./e2e/api-mode",
  timeout: 180_000,
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3100",
    locale: "en-US",
    timezoneId: "America/New_York",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    acceptDownloads: true,
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
