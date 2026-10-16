"use client";

import { useEffect, useState } from "react";
import { CHECKOUT_POLL_MS, checkoutStatus, type CheckoutStatus } from "./checkout-return";

/**
 * After a plan change is requested (202 pending), re-read the subscription and entitlements on the checkout return's
 * interval and bound until `signal` differs from `baseline` (see confirmSignal). "landed" is claimed only from an observed
 * change, never from the 202. With nothing started it does nothing: an idle session never polls (NFR-UI-09).
 */
export function usePlanChangeConfirm({ started, signal, refetch }: { started: { baseline: number } | null; signal: number | undefined; refetch: () => Promise<unknown> }): CheckoutStatus | null {
  const [polls, setPolls] = useState(0);
  // A new request starts counting from zero.
  const [counted, setCounted] = useState(started);
  if (counted !== started) {
    setCounted(started);
    setPolls(0);
  }
  const status = started ? checkoutStatus(started.baseline, signal, polls) : null;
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
