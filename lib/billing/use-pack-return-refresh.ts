"use client";

import { useEffect, useRef } from "react";
import type { PackReturn } from "./pack-return";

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
