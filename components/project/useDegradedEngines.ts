"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import type { EngineStatus } from "@/lib/api/contract";
import { getEngineStatus } from "@/lib/api/engines";
import { unwrap } from "@/lib/api/errors";
import { qk, STALE } from "@/lib/query/keys";
import { type DegradedPush, nextObservation, useLiveStore } from "@/lib/stores/useLiveStore";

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

/** The read merged with the realtime pushes: a read requested after a push, which reported that engine, has the last word on it. */
function merge(view: StatusView | undefined, live: Record<string, DegradedPush>): EngineAvailability {
  const degraded = { ...(view?.degraded ?? {}) };
  const delayed = { ...(view?.delayed ?? {}) };
  for (const [engine, push] of Object.entries(live)) {
    if (view && view.requestedAt > push.observedAt && view.reported.includes(engine)) continue;
    degraded[engine] = push.since;
    delete delayed[engine];
  }
  return { degraded, delayed };
}

/** True while the merged view shows any warning: only then is the status re-read (a push the read has overruled does not count). */
const showsWarning = (v: EngineAvailability): boolean => Object.keys(v.degraded).length > 0 || Object.keys(v.delayed).length > 0;

async function readStatus(): Promise<StatusRead> {
  const requestedAt = nextObservation();
  return { status: unwrap(await getEngineStatus()), requestedAt };
}

/**
 * STORY-091 - the engines the catalog says are `disabled`, so a matrix column can say "not running" instead of leaving its
 * cells to read as "waiting for the first capture" forever. Same cache entry as useDegradedEngines (one request); a failed or
 * missing read yields an empty set, i.e. no claim is made.
 */
export function useDisabledEngines(ws: string | null | undefined): ReadonlySet<string> {
  const read = useQuery({ queryKey: qk.engineStatus(ws ?? ""), queryFn: readStatus, enabled: !!ws, staleTime: STALE.engineStatus }).data;
  return useMemo(() => new Set(read?.status.engines.filter((e) => e.status === "disabled").map((e) => e.engine_key) ?? []), [read]);
}

export function useDegradedEngines(ws: string | null | undefined): EngineAvailability {
  const live = useLiveStore((s) => s.degradedEngines);
  const server = useQuery({
    queryKey: qk.engineStatus(ws ?? ""),
    queryFn: readStatus,
    enabled: !!ws,
    staleTime: STALE.engineStatus,
    refetchInterval: (query) => {
      const read = query.state.data;
      return showsWarning(merge(read && selectAvailability(read), live)) ? STALE.engineStatus : false;
    },
    select: selectAvailability,
  });
  const data = server.data;
  return useMemo(() => merge(data, live), [data, live]);
}
