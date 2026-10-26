"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import type { EngineStatus } from "@/lib/api/contract";
import { getEngineStatus } from "@/lib/api/engines";
import { unwrap } from "@/lib/api/errors";
import { qk, STALE } from "@/lib/query/keys";
import { nextObservation, useLiveStore } from "@/lib/stores/useLiveStore";

/**
 * STORY-031 AC7/AC11 — the engines to render with a warning on the engine pip, engine-key -> "since".
 *
 * Two sources, merged at render (neither is copied into the other):
 *  - GET /v1/engines/status, read on first paint and on a workspace switch (the key is workspace-scoped; the switch clears the
 *    cache). Without it, a workspace with no cell in flight on a degraded engine, or anyone who reloads, never sees the warning:
 *    `engine.degraded` is only published when a cell is skipped, and the planner stops scheduling a degraded engine.
 *  - the realtime `engine.degraded` push in useLiveStore, which shows at once; the same event re-reads the status (realtime-map).
 *
 * WHICH SOURCE WINS (review rounds 2-3). The API sends no recovery event: `engine.degraded` always carries `circuit_state: "open"`
 * and nothing publishes `closed`. So a push wins only until a status read REQUESTED after it returns; from then on the read is the
 * authority for that engine. "After" is the shared observation counter (useLiveStore.nextObservation), not two wall-clock reads,
 * and RealtimeBridge records the push before the frame's own re-read starts, so that re-read can already overrule it.
 *
 * RECOVERY IS RE-READ, BOUNDED. Nothing else re-reads the status on an open page (no recovery event, refetchOnWindowFocus is off
 * app-wide), so while any warning shows - a push, a degraded or a delayed engine - the status is re-read every
 * STALE.engineStatus (30 s, the API's max-age). While nothing shows, it is not polled.
 *
 * TWO LEVELS (EC-06). `degraded` = the catalog says `degraded` (stage 5), or a realtime push says so: "degraded — <engine>".
 * `delayed` = the breaker is `open` while the catalog still says `active` (stage 4: cells are re-queued with a delay, not lost).
 * `half_open` is the probe and shows nothing. A failed read shows nothing extra: the push still works.
 */
export interface EngineAvailability {
  degraded: Record<string, string>;
  delayed: Record<string, string>;
}

interface StatusView extends EngineAvailability {
  /** Every engine the read reported, so a newer read can overrule a push for exactly those engines. */
  reported: string[];
  /** When the read was REQUESTED, on the observation counter. A read requested before a push never overrules it. */
  requestedAt: number;
}

interface StatusRead {
  status: EngineStatus;
  requestedAt: number;
}

export function availabilityFromStatus(status: EngineStatus, requestedAt = 0): StatusView {
  const view: StatusView = { degraded: {}, delayed: {}, reported: [], requestedAt };
  for (const e of status.engines) {
    view.reported.push(e.engine_key);
    const since = e.unavailable_since ?? status.generated_at;
    if (e.status === "degraded") view.degraded[e.engine_key] = since;
    else if (e.circuit_state === "open") view.delayed[e.engine_key] = since;
  }
  return view;
}

const selectAvailability = (read: StatusRead): StatusView => availabilityFromStatus(read.status, read.requestedAt);

/** True when the read itself reports any engine the pip would warn about. */
const readWarns = (read: StatusRead | undefined): boolean => {
  if (!read) return false;
  const v = availabilityFromStatus(read.status);
  return Object.keys(v.degraded).length > 0 || Object.keys(v.delayed).length > 0;
};

export function useDegradedEngines(ws: string | null | undefined): EngineAvailability {
  const live = useLiveStore((s) => s.degradedEngines);
  const pushed = Object.keys(live).length > 0;
  const server = useQuery({
    queryKey: qk.engineStatus(ws ?? ""),
    queryFn: async (): Promise<StatusRead> => {
      const requestedAt = nextObservation();
      return { status: unwrap(await getEngineStatus()), requestedAt };
    },
    enabled: !!ws,
    staleTime: STALE.engineStatus,
    refetchInterval: (query) => (pushed || readWarns(query.state.data) ? STALE.engineStatus : false),
    select: selectAvailability,
  });
  const data = server.data;
  return useMemo(() => {
    const degraded = { ...(data?.degraded ?? {}) };
    const delayed = { ...(data?.delayed ?? {}) };
    for (const [engine, push] of Object.entries(live)) {
      // A read fetched after the push, which reported this engine, has the last word on it.
      if (data && data.requestedAt > push.observedAt && data.reported.includes(engine)) continue;
      degraded[engine] = push.since;
      delete delayed[engine];
    }
    return { degraded, delayed };
  }, [data, live]);
}
