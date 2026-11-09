"use client";

import { useEffect } from "react";
import type { PortalTab } from "@/lib/api/contract";

/** Heartbeat while the page is visible. The server measures duration itself and ignores a beat that moves it by under 5 s. */
const HEARTBEAT_MS = 30_000;

/**
 * STORY-099 · decision 71(c): the portal reports which tab is being read, so the agency can see pages and time on the access log.
 * The body names only the tab: the view, the scope and the duration are the cookie's and the server's clock's, never this client's.
 * A beat is best effort — a failure or a refusal is swallowed, because telemetry must never change what the visitor sees.
 */
export function usePortalBeats(tab: PortalTab) {
  useEffect(() => {
    const beat = () => {
      try {
        void fetch("/api/auth/portal-telemetry", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tab }), keepalive: true }).catch(() => undefined);
      } catch {
        /* never surfaced */
      }
    };
    beat();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") beat();
    }, HEARTBEAT_MS);
    // Leaving the tab closes out the stretch just read.
    const onHide = () => {
      if (document.visibilityState === "hidden") beat();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [tab]);
}
