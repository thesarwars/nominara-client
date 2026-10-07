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

/** Unwraps an ApiResult; the wallet headers on every response go to `onWallet` (NFR-API-12). */
export function unwrap<T>(r: ApiResult<T>, onWallet?: (w: WalletHeaders) => void): T {
  if (r.wallet && onWallet) onWallet(r.wallet);
  if (!r.ok) throw new ApiError(r.status, r.error);
  return r.data;
}
