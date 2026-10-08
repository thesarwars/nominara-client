import { IS_DEMO } from "@/lib/env";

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
  /** GET /v1/projects/{id}/rendering-quality */
  renderingQuality: IS_DEMO,
  /** POST /v1/displacements/{id}/recovery-plan (the displacement feed and dismiss are served; the plan is not) */
  recoveryPlan: IS_DEMO,
  /** POST /v1/projects/{id}/aux-audits (the manual, priced re-audit; only the GET list is served) */
  manualAudit: IS_DEMO,
  /** POST /v1/aux-findings/{id}/create-task */
  findingTask: IS_DEMO,
  /** GET /v1/results/{id}/raw */
  rawResponse: IS_DEMO,
  /** POST /v1/results/{id}/reparse */
  reparse: IS_DEMO,
  /** POST /v1/projects/fingerprint (in no spec: FR-ONB-04 allows it to be absent) */
  urlFingerprint: IS_DEMO,
} as const;

export const NOT_AVAILABLE_REASON = "not_available_yet";
