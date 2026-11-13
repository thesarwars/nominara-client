import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";
import { DEMO_NOW } from "./e2e/demo-clock";

/**
 * STORY-099: the SHIPPED portal build in a browser. `pnpm build:portal` first; this serves `.next-portal` (the portal target, no product
 * route compiled) and points its server at the demo backend's HTTP stub (e2e/portal-build/demo-api-stub.ts, started by the spec).
 * Run: pnpm test:e2e:portal      Ports: PORTAL_E2E_PORT (portal, default 3101), PORTAL_E2E_STUB_PORT (stub, default 3102).
 */
const PORT = Number(process.env.PORTAL_E2E_PORT ?? 3101);
const STUB = Number(process.env.PORTAL_E2E_STUB_PORT ?? 3102);
process.env.PORTAL_E2E_STUB_PORT = String(STUB);
if (!existsSync(".next-portal/BUILD_ID")) throw new Error("No .next-portal build: run `pnpm build:portal` first.");

export default defineConfig({
  testDir: "./e2e/portal-build",
  timeout: 90_000,
  workers: 1,
  use: { baseURL: `http://localhost:${PORT}`, locale: "en-US", timezoneId: "America/New_York", trace: "retain-on-failure", launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {} },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    { command: "node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --import ./e2e/portal-build/register.mjs e2e/portal-build/demo-api-stub.ts", port: STUB, reuseExistingServer: false, timeout: 60_000, env: { NOMINARA_DEMO_NOW: DEMO_NOW, PORTAL_E2E_STUB_PORT: String(STUB) } },
    { command: `pnpm exec next start -p ${PORT}`, url: `http://localhost:${PORT}/robots.txt`, reuseExistingServer: false, timeout: 60_000, env: { NOMINARA_BUILD_TARGET: "portal", NOMINARA_API_URL: `http://127.0.0.1:${STUB}`, NODE_ENV: "production" } },
  ],
});
