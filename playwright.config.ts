import { defineConfig, devices } from "@playwright/test";
import { DEMO_NOW } from "./e2e/demo-clock";

/** Journeys against the demo backend (`pnpm dev`). Run: pnpm test:e2e */
export default defineConfig({
  testDir: "./e2e",
  // The api-mode specs need the live API test stack (:4100/:3100) and have their own config:
  // pnpm exec playwright test -c playwright.api-mode.config.ts
  // e2e/portal-build/ needs the shipped .next-portal build and its own config (pnpm test:e2e:portal).
  // e2e/api-stack/ needs a stack the run starts itself (pnpm test:e2e:api, docs/runbooks/local-and-demo.md §3a).
  testIgnore: ["api-mode/**", "api-stack/**", "portal-build/**"],
  // A server that already served a run is refused with a "restart the demo server" message (e2e/global-setup.ts, README "Re-running e2e").
  globalSetup: "./e2e/global-setup.ts",
  timeout: 90_000,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    locale: "en-US",
    timezoneId: "America/New_York",
    trace: "on-first-retry",
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  projects: [
    // STORY-087b: the pixel-identity screenshots read data the demo server holds in memory, and other specs mutate it (a scheduled
    // downgrade, debited credits). They run FIRST, on the fresh server state, and every other spec waits for them.
    { name: "pixels", testMatch: "design-literal-sweep-visual.spec.ts", snapshotPathTemplate: "{snapshotDir}/{testFileDir}/{testFileName}-snapshots/{arg}-chromium{-platform}{ext}", use: { ...devices["Desktop Chrome"] } },
    { name: "chromium", testIgnore: ["api-mode/**", "api-stack/**", "portal-build/**", "design-literal-sweep-visual.spec.ts"], dependencies: ["pixels"], use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: process.env.E2E_BASE_URL ? undefined : { command: "pnpm dev", url: "http://localhost:3000", reuseExistingServer: true, timeout: 120_000, env: { NOMINARA_DEMO_NOW: DEMO_NOW } },
});
