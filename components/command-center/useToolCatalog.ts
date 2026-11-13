"use client";

import { useQuery } from "@tanstack/react-query";
import { unwrap } from "@/lib/api/errors";
import { listTools } from "@/lib/api/tools";
import { qk, STALE } from "@/lib/query/keys";
import { useWalletSink } from "@/lib/session";

/** The tool catalog for the active workspace's plan (GET /v1/tools). `undefined` until it has read, and when the read fails: a failed read disables nothing. */
export function useToolCatalog(ws: string | null) {
  const sink = useWalletSink(ws);
  return useQuery({ queryKey: qk.toolCatalog(ws ?? ""), queryFn: async () => unwrap(await listTools(), sink).tools, enabled: !!ws, staleTime: STALE.toolCatalog }).data;
}
