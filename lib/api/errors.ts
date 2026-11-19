import { NOT_AVAILABLE_REASON } from "./availability";
import { RETENTION_COPY } from "@/lib/copy/metrics";
import { entitlementRefusal } from "@/lib/plans/refusal";
import type { ApiResult, Problem, WalletHeaders } from "./contract";

/**
 * The words a screen shows for a problem: the client's own copy for `retention_exceeded` (507), the plan-named sentence for an
 * entitlement refusal (STORY-087 AC25: never a generic error after the click), the server's message otherwise.
 */
export function problemMessage(problem: Problem): string {
  const entitlement = entitlementRefusal(problem);
  if (entitlement) return entitlement;
  return problem.code === "retention_exceeded" ? RETENTION_COPY.exceeded : problem.message;
}

/** Thrown into TanStack Query from an `ok: false` ApiResult, keeping the typed problem. */
export class ApiError extends Error {
  readonly status: number;
  readonly problem: Problem;
  constructor(status: number, problem: Problem) {
    super(problemMessage(problem));
    this.status = status;
    this.problem = problem;
  }
}

let walletListener: ((w: WalletHeaders) => void) | null = null;

/** Registered once by the app's providers: where the wallet headers of any unwrapped response go (NFR-UI-09). */
export function setWalletListener(fn: ((w: WalletHeaders) => void) | null): void {
  walletListener = fn;
}

const DEMO_DATA = Symbol.for("nominara.demoData");

/** Marks fetched data as produced by the demo backend (NEW-A-16); the mark is invisible to JSON and to equality checks. */
export function markDemo<T>(data: T): T {
  if (typeof data === "object" && data !== null && !Object.isFrozen(data)) Object.defineProperty(data, DEMO_DATA, { value: true, enumerable: false, configurable: true });
  return data;
}

/** True for data a response flagged as demo-served: a screen shows the Demo-data badge for it. */
export function isDemoData(data: unknown): boolean {
  return typeof data === "object" && data !== null && (data as Record<symbol, unknown>)[DEMO_DATA] === true;
}

/**
 * Unwraps an ApiResult; the wallet headers on every response go to `onWallet` when given, otherwise
 * to the app-wide listener (NFR-API-12, NFR-UI-09), so no call can forget to feed the credit chip.
 */
export function unwrap<T>(r: ApiResult<T>, onWallet?: (w: WalletHeaders) => void): T {
  if (r.wallet) (onWallet ?? walletListener)?.(r.wallet);
  if (!r.ok) throw new ApiError(r.status, r.error);
  return r.demo ? markDemo(r.data) : r.data;
}

/** True for the answer a wrapper gives for a route the API does not serve yet (lib/api/availability.ts). */
export function isNotAvailable(e: unknown): boolean {
  return e instanceof ApiError && e.problem.details?.reason === NOT_AVAILABLE_REASON;
}
