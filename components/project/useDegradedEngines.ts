"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import type { EngineStatus } from "@/lib/api/contract";
import { getEngineStatus } from "@/lib/api/engines";
import { unwrap } from "@/lib/api/errors";
import { qk, STALE } from "@/lib/query/keys";
import { useLiveStore } from "@/lib/stores/useLiveStore";

/**
 * STORY-031 AC7/AC11 — the engines to render with the degraded warning, engine-key -> "since".
 *
 * Two sources, merged at render (neither is copied into the other):
 *  - GET /v1/engines/status, read on first paint and on a workspace switch (the key is workspace-scoped; the switch clears the
 *    cache). Without it, a workspace with no cell in flight on a degraded engine, or anyone who reloads, never sees the warning:
 *    `engine.degraded` is only published when a cell is skipped, and the planner stops scheduling a degraded engine.
 *  - the realtime `engine.degraded` push in useLiveStore, which shows at once; the same event re-reads the status (realtime-map).
 *
 * Unavailable = the catalog says `degraded` (EC-06 stage 5) OR the breaker is `open` (cells are being re-queued or skipped).
 * `half_open` is the probe and is not shown as a warning. A failed read shows nothing extra: the push still works.
 */
export function degradedFromStatus(status: EngineStatus): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of status.engines) {
    if (e.status === "degraded" || e.circuit_state === "open") out[e.engine_key] = e.unavailable_since ?? status.generated_at;
  }
  return out;
}

export function useDegradedEngines(ws: string | null | undefined): Record<string, string> {
  const live = useLiveStore((s) => s.degradedEngines);
  const server = useQuery({
    queryKey: qk.engineStatus(ws ?? ""),
    queryFn: async () => unwrap(await getEngineStatus()),
    enabled: !!ws,
    staleTime: STALE.engineStatus,
    select: degradedFromStatus,
  });
  return useMemo(() => ({ ...(server.data ?? {}), ...live }), [server.data, live]);
}
