/**
 * The return trip from Stripe's hosted Checkout for a PLAN change (STORY-075a).
 *
 * The plan changes only when the verified webhook lands, so the interface never says it changed because the
 * redirect arrived: it says "confirming" and reads GET /billing/entitlements until `entitlement_version`
 * differs from the version the operator started from. That version is remembered in sessionStorage at click
 * time; without it the first version observed on the return page is the baseline.
 */
export const CHECKOUT_STORE_KEY = "nominara.checkout-return";
/** A remembered start older than this is not "the change just made". */
export const CHECKOUT_REMEMBER_MS = 30 * 60_000;
export const CHECKOUT_POLL_MS = 4_000;
/** About three minutes of polling, then stop promising and say so. */
export const CHECKOUT_MAX_POLLS = 45;

export interface PendingCheckout {
  ws: string;
  /** `entitlement_version` when the operator clicked Upgrade. */
  version: number;
  at: number;
}

export type CheckoutReturn = "success" | "cancel";
export type CheckoutStatus = "confirming" | "landed" | "slow";

/** The API gives Stripe /settings/plan?checkout=success|cancel; only those two values pass. */
export function parseCheckoutReturn(search: URLSearchParams): CheckoutReturn | null {
  const v = search.get("checkout");
  return v === "success" || v === "cancel" ? v : null;
}

export function rememberCheckout(storage: Pick<Storage, "setItem">, p: PendingCheckout): void {
  storage.setItem(CHECKOUT_STORE_KEY, JSON.stringify(p));
}

/** The remembered start, if it is recent. The caller checks it is for the active workspace. */
export function readCheckout(storage: Pick<Storage, "getItem">, now: number): PendingCheckout | null {
  try {
    const p = JSON.parse(storage.getItem(CHECKOUT_STORE_KEY) ?? "null") as PendingCheckout | null;
    return p && typeof p.ws === "string" && typeof p.version === "number" && now - p.at < CHECKOUT_REMEMBER_MS ? p : null;
  } catch {
    return null;
  }
}

export function clearCheckout(storage: Pick<Storage, "removeItem">): void {
  storage.removeItem(CHECKOUT_STORE_KEY);
}

/** "landed" is claimed only from an observed version change, never from the redirect. */
export function checkoutStatus(baseline: number | null, version: number | undefined, polls: number): CheckoutStatus {
  if (version !== undefined && baseline !== null && version !== baseline) return "landed";
  return polls >= CHECKOUT_MAX_POLLS ? "slow" : "confirming";
}
