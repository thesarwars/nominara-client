"use client";

import { useEffect, useState } from "react";
import { CHECKOUT_POLL_MS, CHECKOUT_STORE_KEY, checkoutStatus, clearCheckout, readCheckout, type CheckoutReturn, type CheckoutStatus } from "./checkout-return";

/**
 * After a successful return, refetch the entitlements every few seconds until `entitlement_version`
 * changes or the bound is reached. It runs ONLY with a return state: an idle session never polls (NFR-UI-09).
 */
export function useCheckoutReturn({ state, ws, version, refetch }: { state: CheckoutReturn | null; ws: string | null; version: number | undefined; refetch: () => Promise<unknown> }): CheckoutStatus | null {
  // What the operator started from, remembered at click time (read once, on arrival).
  const [started] = useState(() => (state === "success" && typeof sessionStorage !== "undefined" ? readCheckout(sessionStorage, Date.now()) : null));
  // Without it, the first version observed on this page is the baseline, fixed once it is known.
  const [firstSeen, setFirstSeen] = useState<number | null>(null);
  if (state === "success" && firstSeen === null && version !== undefined) setFirstSeen(version);
  const [polls, setPolls] = useState(0);
  const baseline = started && started.ws === ws ? started.version : firstSeen;
  const status = state === "success" ? checkoutStatus(baseline, version, polls) : null;

  useEffect(() => {
    if (status === "landed" && typeof sessionStorage !== "undefined" && sessionStorage.getItem(CHECKOUT_STORE_KEY)) clearCheckout(sessionStorage);
  }, [status]);

  useEffect(() => {
    if (status !== "confirming") return;
    const id = setInterval(() => {
      setPolls((n) => n + 1);
      void refetch();
    }, CHECKOUT_POLL_MS);
    return () => clearInterval(id);
  }, [status, refetch]);

  return status;
}
