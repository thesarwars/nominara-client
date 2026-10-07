import type { NextConfig } from "next";

/**
 * Two build targets from one codebase (project-structure §6):
 *   app    — `pnpm build`        → .next/         every product route
 *   portal — `pnpm build:portal` → .next-portal/  ONLY the client portal (svc-portal)
 *
 * The portal target compiles nothing but `*.portal.ts(x)` files, so no product page, server action
 * or mutating route exists in its output at all (FR-POR-03, FR-AGY-01p).
 */
const portal = process.env.NOMINARA_BUILD_TARGET === "portal";

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  distDir: portal ? ".next-portal" : ".next",
  pageExtensions: portal ? ["portal.tsx", "portal.ts"] : ["tsx", "ts"],
};

export default config;
