"use client";

import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import type { DailyLookups } from "@/lib/api/contract";
import { unwrap } from "@/lib/api/errors";
import { listTools } from "@/lib/api/tools";
import { qk, STALE } from "@/lib/query/keys";
import { useWalletSink } from "@/lib/session";

/** One read of GET /v1/tools (workspace:read: every member) feeds both hooks below. No retry: demo mode has no such route and the answer is a 404, which retrying cannot change. */
function useCatalogRead(ws: string | null) {
  const sink = useWalletSink(ws);
  return useQuery({ queryKey: qk.toolCatalog(ws ?? ""), queryFn: async () => unwrap(await listTools(), sink), enabled: !!ws, staleTime: STALE.toolCatalog, retry: false });
}

/** The tool catalog for the active workspace's plan. `undefined` until it has read, and when the read fails or the route is absent (no catalog is not a refusal: callers keep their own defaults). */
export function useToolCatalog(ws: string | null) {
  return useCatalogRead(ws).data?.tools;
}

export interface DailyMeter extends DailyLookups {
  /** The next UTC midnight, when the counter rolls over; null if the API sent none. */
  resetsAt: string | null;
}

/**
 * STORY-095 AC12 (owner decision 106d): the shared daily lookup meter, from the catalog read, so every member sees it (the wallet read needs billing access).
 * `null` while unread, on a failed read, or from an API that sends none: no count is invented then.
 */
export function useDailyMeter(ws: string | null): DailyMeter | null {
  const data = useCatalogRead(ws).data;
  return useMemo(() => (data?.daily_lookups ? { ...data.daily_lookups, resetsAt: data.daily_resets_at ?? null } : null), [data]);
}
