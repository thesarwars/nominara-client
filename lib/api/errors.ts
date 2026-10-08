import { NOT_AVAILABLE_REASON } from "./availability";
import type { ApiResult, Problem, WalletHeaders } from "./contract";

/** Thrown into TanStack Query from an `ok: false` ApiResult, keeping the typed problem. */
export class ApiError extends Error {
  readonly status: number;
  readonly problem: Problem;
  constructor(status: number, problem: Problem) {
    super(problem.message);
    this.status = status;
    this.problem = problem;
  }
}

let walletListener: ((w: WalletHeaders) => void) | null = null;

/** Registered once by the app's providers: where the wallet headers of any unwrapped response go (NFR-UI-09). */
export function setWalletListener(fn: ((w: WalletHeaders) => void) | null): void {
  walletListener = fn;
}

/**
 * Unwraps an ApiResult; the wallet headers on every response go to `onWallet` when given, otherwise
 * to the app-wide listener (NFR-API-12, NFR-UI-09), so no call can forget to feed the credit chip.
 */
export function unwrap<T>(r: ApiResult<T>, onWallet?: (w: WalletHeaders) => void): T {
  if (r.wallet) (onWallet ?? walletListener)?.(r.wallet);
  if (!r.ok) throw new ApiError(r.status, r.error);
  return r.data;
}

/** True for the answer a wrapper gives for a route the API does not serve yet (lib/api/availability.ts). */
export function isNotAvailable(e: unknown): boolean {
  return e instanceof ApiError && e.problem.details?.reason === NOT_AVAILABLE_REASON;
}
