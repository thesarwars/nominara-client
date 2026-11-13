"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { getProjectEngineHealth } from "@/lib/api/engines";
import { unwrap } from "@/lib/api/errors";
import { qk, STALE } from "@/lib/query/keys";

/**
 * The project's own engine health (STORY-090 AC7/AC8, GET /v1/projects/{id}/engine-health): the engines enabled for THIS project, each healthy, degraded or
 * unavailable, with the time its episode began. `null` until the read lands or when it fails: no claim is made then, and the chrome falls back to the global
 * status read narrowed to the plan's engines. Re-read every 30 s while any engine is not healthy, and on `engine.degraded`; not polled while all are healthy.
 */
export interface ProjectEngineAvailability {
  /** engine key -> since (ISO) or null when no episode explains it. */
  degraded: Record<string, string | null>;
  unavailable: Record<string, string | null>;
  /** Every engine the read listed. */
  engines: string[];
}

export function useProjectEngineHealth(ws: string | null | undefined, projectId: string | null | undefined): ProjectEngineAvailability | null {
  const q = useQuery({
    queryKey: qk.engineHealth(ws ?? "", projectId ?? ""),
    queryFn: async () => unwrap(await getProjectEngineHealth(projectId!)),
    enabled: !!ws && !!projectId,
    staleTime: STALE.engineStatus,
    refetchInterval: (query) => (query.state.data?.some((e) => e.state !== "healthy") ? STALE.engineStatus : false),
  });
  return useMemo(() => {
    if (!q.data) return null;
    const degraded: Record<string, string | null> = {};
    const unavailable: Record<string, string | null> = {};
    for (const e of q.data) {
      if (e.state === "degraded") degraded[e.engine_key] = e.since;
      else if (e.state === "unavailable") unavailable[e.engine_key] = e.since;
    }
    return { degraded, unavailable, engines: q.data.map((e) => e.engine_key) };
  }, [q.data]);
}
