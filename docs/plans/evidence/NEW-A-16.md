# NEW-A-16 (checkpoint 3) — explicit hybrid allow-list: named routes still served by the demo backend in api mode

Branch `7day/fe-4b`, worktree `app-wt-fe4b`. Frontend only; no migration; `lib/demo/state.ts` change is the lazy seed the plan names.

## What was built

- `lib/api/demo-served.ts`: ONE reviewed constant, `DEMO_SERVED_ROUTES` (method, path template, the screen that must badge it, why). `isDemoServed(method, pathname)` matches method and the whole path; `{id}` is exactly one segment.
- `lib/api/transport.ts` `upstream()`: in api mode a request on the list goes to the demo backend (`demoFetch(req, { hybrid: true })`); every other request goes to `fetch`. The decision is made before the request. Nothing the API answers (404, 5xx, network failure) is replaced by demo data.
- `lib/demo/backend.ts`: the hybrid call is answered as the seeded demo user in the seeded workspace; the response carries `x-nominara-data-source: demo` and has its wallet headers removed, so a demo answer can never move the real credit chip. `lib/demo/state.ts` `hybridProject(id)` seeds a demo project under an unknown UUID (a copy of the Stripe Payments project) so project-scoped demo routes do not 404 for real API ids.
- `settle()`/`pending()` set `demo: true` on the `ApiResult`; `unwrap()` marks the data; `DemoDataBadge` (`components/ui/DemoDataBadge.tsx`) shows glyph plus "Demo data" for marked data, or for a listed route template while the list still names it.
- Screens: `AlignmentWorkbench` (geo alignment), `AttributionSection`, `ToolsHome` and `app/(dashboard)/tools/[tool]/page.tsx` (tools), `IntegrationsSettings` (Search Console).

On the list: geo alignment (4 routes), attribution (4), tools (10), Search Console (3). Not on it: the Track A routes that say "not available yet" (NEW-A-15 wins for those, since their screens mix real data), the aux re-audit / finding task / recovery plan routes (a demo mutation on a real finding would create a task that does not exist), billing and settings routes the client serves (lane A), `GET /audit-log` (served by the client; the first run of the allow-list test caught it and it was removed), agency domains (no screen), ownership transfer (deferred), portal overview/sources (the demo would hand out project ids the real portal does not know).

## RED / GREEN

RED commit `7827e9c`: `tests/new-a-16-demo-allowlist.test.tsx` 8 failed / 5 passed; `tests/new-a-16-badge.test.tsx` did not load. GREEN: both files fully pass (see Gates).

## Acceptance criteria (track-plans.json NEW-A-16)

| Criterion | Test |
|---|---|
| The allow-list is one reviewed constant; a route not on it can never reach demo data | `tests/new-a-16-demo-allowlist.test.tsx` > NEW-A-16-1, NEW-A-5 (non-listed route reaches the API, response not marked) |
| A 5xx or 404 from the API is surfaced as an error, never replaced by demo | NEW-A-16-6 (404, 500, 502, 503 through `getLatestAudit`), NEW-A-16-7 (network failure is a 503 `degraded`) |
| Every allow-listed response is marked and reaches the UI as demo; no wallet headers | NEW-A-16-4, NEW-A-16-8, NEW-A-16-9 |
| Every allow-listed screen shows the Demo badge | NEW-A-16-10 (each `screen` file renders `DemoDataBadge`), `tests/new-a-16-badge.test.tsx` > NEW-A-16-11 (glyph plus words; nothing for live data) |
| Removing a route from the list is the only change needed when its endpoint lands | NEW-A-16-2 (fails while a listed route is served by the typed client); the badge asks the same list (`isDemoListed`) |
| NEW-A-15's unserved routes stay "not available yet" | NEW-A-16-3, and `tests/track-a-unserved.test.ts` unchanged for the four that remain |

## Not proven

- The badge on each real screen in a browser, and the hybrid routes against a running real API session, were not run (no e2e, no port; see Gates). The unit tests prove the routing, the marking and the badge component, and that each screen file renders the badge.
- `x-nominara-data-source` is stripped by nothing on the way to the browser: it is read server-side in the transport, and the badge is driven by the `demo` flag in the server-action result.

## Gates (final tree of the branch)

| Command | Exit | Result |
|---|---|---|
| `pnpm lint` | 0 | clean |
| `pnpm typecheck` | 0 | clean |
| `pnpm test` | 1 | 253 passed, 2 failed (`tests/contract-derivation.test.ts`, entries owned by lane A) |
| `pnpm build`, `pnpm build:portal` | 0, 0 | |
| e2e / axe / visual | not run | port :3000 is off limits to this lane |
