import type { Problem } from "@/lib/api/contract";

/** How long "wait" lasts before the control comes back. A builder's choice, not a documented figure. */
export const RETRY_WAIT_MS = 5_000;

/**
 * `POST /projects/{id}/runs/retry` refuses with 409 `conflict` and a `details.reason` (contracts/common/error-details.schema.ts). The free retry covers a
 * project's FIRST run, once, when it failed completely (decision 96b). Each reason is a different answer for the person looking at a failed first scan:
 *  - `gone`: this will never become possible, so the control is hidden and the reason said;
 *  - `wait`: the first scan is still finishing, so the control is disabled for a moment.
 */
export type RetryRefusal = { kind: "gone" | "wait"; words: string };

const REFUSALS: Record<string, RetryRefusal> = {
  no_first_run: { kind: "gone", words: "This project has no first scan yet, so there is nothing to try again." },
  run_since_first_run: { kind: "gone", words: "This project has been scanned again since its first scan, so the free retry no longer applies." },
  not_all_degraded: { kind: "gone", words: "The first scan did not fail for every engine, so the free retry does not apply." },
  failure_not_degradation: { kind: "gone", words: "The first scan stopped for a reason other than every engine being unavailable, so the free retry does not apply." },
  retry_already_used: { kind: "gone", words: "The free retry has already been used for this project’s first scan." },
  run_in_progress: { kind: "wait", words: "The first scan hasn’t finished yet. Give it a moment, then try again." },
};

/** The refusal a 409 names, or null for any other problem (which the caller shows as the server's own message). */
export function retryRefusal(error: Problem): RetryRefusal | null {
  if (error.code !== "conflict") return null;
  const reason = (error.details as { reason?: unknown } | undefined)?.reason;
  return typeof reason === "string" ? (REFUSALS[reason] ?? null) : null;
}
