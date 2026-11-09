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

export const DEMO_SERVED_ROUTES: readonly DemoServedRoute[] = [];

/** The matching mechanism, over any list. The module's own exports use the reviewed list above; tests inject a fake one here so routing stays covered while the real list is empty. */
export function createDemoRouting(routes: readonly DemoServedRoute[]) {
  const compiled = routes.map((r) => ({ method: r.method, re: new RegExp(`^${r.path.replace(/\{[^}]+\}/g, "[^/]+")}$`) }));
  return {
    /** True when this concrete request is on the list. Method and the whole path must match. */
    isDemoServed: (method: string, pathname: string): boolean => compiled.some((r) => r.method === method.toUpperCase() && r.re.test(pathname)),
    /** True when a path TEMPLATE (as written in the list) is still listed: what a screen asks to decide its badge. */
    isDemoListed: (method: string, template: string): boolean => routes.some((r) => r.method === method.toUpperCase() && r.path === template),
  };
}

const routing = createDemoRouting(DEMO_SERVED_ROUTES);
export const isDemoServed = routing.isDemoServed;
export const isDemoListed = routing.isDemoListed;
