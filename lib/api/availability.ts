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
 * STORY-090 (batch 15): contract fields the Overview waits for. `true` = still pending. The custom range and the per-project engine health landed with the batch15/api
 * re-pin and are wired. What remains is the deep-scan quota (owner decision 106c: the screen keeps the credit-based "N more this cycle", so none is wanted and the
 * flag is deleted with its panel prop in the commit that removes it).
 */
export const pendingContract = { deepScanQuota: true } as const;
