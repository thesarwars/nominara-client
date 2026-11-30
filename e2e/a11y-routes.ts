/**
 * STORY-087 Baseline AC1: every route the app serves, as a concrete path the axe pass visits.
 * tests/design-a11y-routes.test.ts fails when a page.tsx exists that no entry here (or EXEMPT) covers,
 * so a new route cannot ship outside the accessibility pass.
 */
export const PUBLIC_ROUTES = [
  "/sign-in",
  "/sign-up",
  "/onboarding/auth?mode=sign_in",
  "/onboarding/auth?mode=sign_up",
  // Demo-only fixture page for the STORY-066 screenshot test; the e2e server runs in demo mode.
  "/demo-visual/growth-map",
];

export const AUTHED_ROUTES = [
  "/",
  "/action-items",
  "/tools",
  "/tools/visibility-scan",
  "/tools/prompt-research",
  "/tools/competitor-finder",
  "/tools/aux-audit",
  "/tools/schema-builder",
  "/tools/compare-runs",
  // The seeded demo run (lib/demo/seed.ts: tr-1, a pinned Visibility Scan in the demo workspace): a deterministic persisted id.
  "/tools/runs/tr-1",
  "/settings",
  "/settings/workspace",
  "/settings/team",
  "/settings/security",
  "/settings/preferences",
  "/settings/trust",
  "/settings/billing",
  "/settings/plan",
  "/settings/integrations",
  "/settings/whitelabel",
  ...["overview", "prompts", "competitors", "sources", "geo", "aux", "plan", "attribution", "reports"].map((s) => `/p/stripe-payments/${s}`),
  // Each GEO analysis renders its own detail panel behind ?analysis=; the bare /geo route above shows none of them.
  ...["alignment", "entity", "structure", "divergence", "topics", "sentiment", "freshness"].map((a) => `/p/stripe-payments/geo?analysis=${a}`),
  "/onboarding/workspace",
  "/onboarding/persona",
  "/onboarding/project",
];

/** The share-token portal renders its password gate without data (FR-POR-01). */
export const PORTAL_ROUTES = [`/r/${"s".repeat(43)}`];

/** Page files not walked by the pass, each with its reason. */
export const EXEMPT: Record<string, string> = {
  "app/(onboarding)/onboarding/auth/callback/page.tsx": "an OAuth return handler that redirects; it renders no page of its own",
};
