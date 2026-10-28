import { defineConfig, devices } from "@playwright/test";

/**
 * Api-mode journeys against a stack the RUN brings up itself: a local nominara-api (`pnpm dev:up`, STORY-004) seeded with the
 * synthetic tenants, and `next dev` pointed at it (`pnpm dev:stack`, or `.env.local` written by hand). No webServer is started.
 * Environment, run steps and ports: docs/runbooks/local-and-demo.md §3a. Run: pnpm test:e2e:api
 * The default `pnpm test:e2e` ignores this directory (playwright.config.ts), so the demo-mode suite is unchanged.
 */
export default defineConfig({
  testDir: "./e2e/api-stack",
  timeout: 180_000,
  workers: 1,
  fullyParallel: false,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    locale: "en-US",
    timezoneId: "America/New_York",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
