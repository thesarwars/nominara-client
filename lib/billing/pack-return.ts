"use client";

import { useEffect, useRef } from "react";

export { PACK_RETURN_COPY } from "@/lib/copy/metrics";

/**
 * A credit pack is paid on Stripe's hosted page and credits land only when the verified webhook
 * settles it (STORY-076a). The purchase response is therefore never a grant: the app redirects,
 * and on return waits a bounded time for the wallet to move.
 */
export type CheckoutTarget = { kind: "hosted"; url: string } | { kind: "demo"; path: string } | { kind: "refused" };

/** Only an https URL leaves the app. A same-origin path is the demo backend's stand-in; anything else is refused. */
export function checkoutTarget(url: string): CheckoutTarget {
  if (/^https:\/\/[^/\s]/i.test(url)) return { kind: "hosted", url };
  if (url.startsWith("/") && !url.startsWith("//")) return { kind: "demo", path: url };
  return { kind: "refused" };
}

export type PackReturn = "success" | "cancel";

/** `?credit_pack=` is set by the API on the success and cancel URLs it gives Stripe. */
export function packReturn(search: URLSearchParams): PackReturn | null {
  const v = search.get("credit_pack");
  return v === "success" || v === "cancel" ? v : null;
}

const INTERVAL_MS = 4_000;
const MAX_ATTEMPTS = 15;

/**
 * After a successful return, refetch the wallet every few seconds until the balance moves or the
 * bound (about a minute) is reached. It runs ONLY with a return state: an idle session never polls
 * the wallet (NFR-UI-09).
 */
export function usePackReturnRefresh({ state, available, refetch }: { state: PackReturn | null; available: number | null; refetch: () => Promise<unknown> }) {
  const latest = useRef(available);
  useEffect(() => {
    latest.current = available;
  }, [available]);

  useEffect(() => {
    if (state !== "success") return;
    let start = latest.current;
    let attempts = 0;
    const id = setInterval(() => {
      if (start === null) start = latest.current;
      const moved = start !== null && latest.current !== null && latest.current !== start;
      if (moved || ++attempts > MAX_ATTEMPTS) {
        clearInterval(id);
        return;
      }
      void refetch();
    }, INTERVAL_MS);
    return () => clearInterval(id);
  }, [state, refetch]);
}
