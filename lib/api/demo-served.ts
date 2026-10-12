/**
 * NEW-A-16 — THE allow-list of routes still answered by the demo backend while DATA_SOURCE=api.
 *
 * This is the ONLY place a request can be diverted to demo data. A route that is not listed here
 * goes to nominara-api, and whatever the API answers (200, 404, 5xx, a network failure) is what the
 * screen gets: demo data is never a fallback for an error. A listed route never reaches the API.
 *
 * Every entry names the screen that must show the Demo-data badge for it (tests/new-a-16-*.test.tsx
 * reads that file). When the API serves a route, delete its entry: the route then goes to the API and
 * the badge disappears with it (the badge asks this list), and no other change is needed. The test
 * `no allow-listed route is served by the typed client` fails until the entry is deleted.
 *
 * Not listed on purpose: the Track A routes that answer "not available yet" (lib/api/availability.ts)
 * and everything the typed client serves.
 */

/** Set on every response the demo backend produced inside an api-mode session. */
export const DEMO_SOURCE_HEADER = "x-nominara-data-source";

export interface DemoServedRoute {
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  /** Path template as the API would serve it: `{id}` matches exactly one path segment. */
  path: string;
  /** The file that renders this route's data, and must render a DemoDataBadge. */
  screen: string;
  why: string;
}

const NOT_SERVED = "nominara-api does not serve this route yet";
const GEO = "components/geo/AlignmentWorkbench.tsx";
const ATTRIBUTION = "components/attribution/AttributionSection.tsx";
const TOOLS_PAGE = "app/(dashboard)/tools/[tool]/page.tsx";
const TOOLS_HOME = "components/command-center/ToolsHome.tsx";
const INTEGRATIONS = "components/settings/IntegrationsSettings.tsx";

export const DEMO_SERVED_ROUTES: readonly DemoServedRoute[] = [
  { method: "POST", path: "/v1/geo/alignment", screen: GEO, why: `Alignment analysis: ${NOT_SERVED}.` },
  { method: "GET", path: "/v1/geo/alignment/{id}", screen: GEO, why: `Alignment analysis: ${NOT_SERVED}.` },
  { method: "PATCH", path: "/v1/geo/alignment/{id}", screen: GEO, why: `Alignment draft recompute: ${NOT_SERVED}.` },
  { method: "POST", path: "/v1/geo/alignment/{id}/patch", screen: GEO, why: `Alignment patch: ${NOT_SERVED}.` },
  { method: "GET", path: "/v1/projects/{id}/attribution/config", screen: ATTRIBUTION, why: `Attribution setup: ${NOT_SERVED}.` },
  { method: "POST", path: "/v1/projects/{id}/attribution/config", screen: ATTRIBUTION, why: `Attribution setup: ${NOT_SERVED}.` },
  { method: "DELETE", path: "/v1/projects/{id}/attribution/config", screen: ATTRIBUTION, why: `Attribution setup: ${NOT_SERVED}.` },
  { method: "GET", path: "/v1/projects/{id}/attribution", screen: ATTRIBUTION, why: `Attribution report: ${NOT_SERVED}.` },
  { method: "GET", path: "/v1/tools/runs", screen: TOOLS_HOME, why: `Tools history: ${NOT_SERVED}.` },
  { method: "GET", path: "/v1/tools/runs/{id}", screen: TOOLS_PAGE, why: `Tool run detail: ${NOT_SERVED}.` },
  { method: "PATCH", path: "/v1/tools/runs/{id}", screen: TOOLS_PAGE, why: `Pin a tool run: ${NOT_SERVED}.` },
  { method: "POST", path: "/v1/tools/runs/{id}/convert", screen: TOOLS_PAGE, why: `Convert a tool run: ${NOT_SERVED}.` },
  { method: "POST", path: "/v1/tools/visibility-scan", screen: TOOLS_PAGE, why: `Visibility Scan (streamed): ${NOT_SERVED}.` },
  { method: "POST", path: "/v1/tools/prompt-research/run", screen: TOOLS_PAGE, why: `Prompt Research run (streamed): ${NOT_SERVED}.` },
  { method: "POST", path: "/v1/tools/prompt-research/discover", screen: TOOLS_PAGE, why: `Prompt Research: ${NOT_SERVED}.` },
  { method: "POST", path: "/v1/tools/prompt-research/keep", screen: TOOLS_PAGE, why: `Prompt Research: ${NOT_SERVED}.` },
  { method: "POST", path: "/v1/tools/competitor-finder", screen: TOOLS_PAGE, why: `Competitor Finder: ${NOT_SERVED}.` },
  { method: "POST", path: "/v1/tools/aux-audit", screen: TOOLS_PAGE, why: `AUX Audit tool: ${NOT_SERVED}.` },
  { method: "POST", path: "/v1/tools/schema-builder", screen: TOOLS_PAGE, why: `Schema Builder: ${NOT_SERVED}.` },
  { method: "POST", path: "/v1/tools/compare-runs", screen: TOOLS_PAGE, why: `Compare Runs: ${NOT_SERVED}.` },
  { method: "GET", path: "/v1/integrations/gsc", screen: INTEGRATIONS, why: `Search Console connection: ${NOT_SERVED}.` },
  { method: "POST", path: "/v1/integrations/gsc/oauth/start", screen: INTEGRATIONS, why: `Search Console connection: ${NOT_SERVED}.` },
  { method: "DELETE", path: "/v1/integrations/gsc", screen: INTEGRATIONS, why: `Search Console connection: ${NOT_SERVED}.` },
];

const compiled = DEMO_SERVED_ROUTES.map((r) => ({ method: r.method, re: new RegExp(`^${r.path.replace(/\{[^}]+\}/g, "[^/]+")}$`) }));

/** True when this concrete request is on the allow-list. Method and the whole path must match. */
export function isDemoServed(method: string, pathname: string): boolean {
  return compiled.some((r) => r.method === method.toUpperCase() && r.re.test(pathname));
}

/** True when a path TEMPLATE (as written in DEMO_SERVED_ROUTES) is still listed: what a screen asks to decide its badge. */
export function isDemoListed(method: string, template: string): boolean {
  return DEMO_SERVED_ROUTES.some((r) => r.method === method.toUpperCase() && r.path === template);
}
