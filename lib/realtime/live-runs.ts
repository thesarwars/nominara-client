"use client";

import { skipToken, useQuery, type QueryClient } from "@tanstack/react-query";
import { qk } from "@/lib/query/keys";

/**
 * Run progress copied from `run.*` events. It is server data, so it lives in the query cache under the workspace's
 * key space (STORY-086 State AC5: a persisted or long-lived store copy outlives its invalidation), where a workspace
 * switch drops it with everything else. One entry per workspace, keyed by project id.
 */
export interface RunProgressEvent {
  run_id: string;
  project_id: string;
  planned: number;
  captured: number;
  pct: number;
  /** null = the gateway does not know yet; never shown as 0. */
  eta_seconds: number | null;
  state: "running" | "completed" | "failed";
  failed_engines?: string[];
}
type LiveRuns = Record<string, RunProgressEvent>;

export const getLiveRuns = (qc: QueryClient, ws: string): LiveRuns => qc.getQueryData<LiveRuns>(qk.liveRuns(ws)) ?? {};
export const setLiveRun = (qc: QueryClient, ws: string, r: RunProgressEvent) => void qc.setQueryData<LiveRuns>(qk.liveRuns(ws), (old) => ({ ...old, [r.project_id]: r }));
/** A no-op when there is no entry: clearing must never CREATE a row, least of all in a cache a workspace switch just emptied. */
export const clearLiveRun = (qc: QueryClient, ws: string, projectId: string) =>
  void qc.setQueryData<LiveRuns>(qk.liveRuns(ws), (old) => {
    if (!old) return old;
    const { [projectId]: _dropped, ...rest } = old;
    return rest;
  });
export const resetLiveRuns = (qc: QueryClient, ws: string) => void qc.setQueryData<LiveRuns>(qk.liveRuns(ws), {});

/** Subscribes to the entry; it has no queryFn (skipToken), so nothing ever fetches it. */
function useLiveRuns(ws: string): LiveRuns | undefined {
  return useQuery<LiveRuns>({ queryKey: qk.liveRuns(ws), queryFn: skipToken, staleTime: Infinity }).data;
}
export const useLiveRunForProject = (ws: string, projectId: string) => useLiveRuns(ws)?.[projectId];
export const useLiveRunById = (ws: string, runId: string) => Object.values(useLiveRuns(ws) ?? {}).find((r) => r.run_id === runId);
