/**
 * Routes the Track A screens need that nominara-api does not serve yet (NEW-A-15). In api mode a
 * wrapper behind one of these flags makes NO request and answers "not available yet": the UI says
 * so honestly. In demo mode the in-memory backend implements them. The O6 hybrid allow-list is
 * empty by design: nothing here falls back to demo data while DATA_SOURCE=api.
 *
 * When the API serves a route, delete its flag and its pending() wrapper, and call the typed
 * client instead (tests/track-a-unserved.test.ts fails until both are gone).
 */
export const routeServed = {
  // Empty since STORY-195: POST /v1/projects/fingerprint is served by the typed client.
} as const satisfies Record<string, boolean>;

export const NOT_AVAILABLE_REASON = "not_available_yet";

/**
 * STORY-090 (batch 15): contract fields the Overview needs that nominara-api does not serve yet. `true` = still pending. They are NOT routes, so they are not in
 * `routeServed` (whose invariant is "no unserved route"); each is a field or a query parameter the screen is built for and holds back until the contract has it.
 * `tests/story-090-pending-contract.test.ts` fails when the generated client starts to carry the field, so a flag cannot outlive the thing it waits for.
 *  - customRange: `from` and `to` (YYYY-MM-DD) on the scorecards and the Growth Map, bounded server-side by `retention.rollups_days` (400 with a reason). The query
 *    schemas are `.strict()` today, so sending them is a 400.
 *  - projectEngineHealth: a per-project engine health read, `GET /v1/projects/{id}/engine-health` -> `{ engine_key, state, since }[]`.
 *  - deepScanQuota: the deep scans left this cycle: `{ limit: number | null, used: number, remaining: number | null, resets_at }`.
 */
export const pendingContract = { customRange: true, projectEngineHealth: true, deepScanQuota: true } as const;
