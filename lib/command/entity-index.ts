"use client";

/**
 * STORY-085 AC2/AC3: the prefetched trigram index over the workspace's projects, competitors, prompts and tool runs.
 *
 * - Fetched once per session (`staleTime: Infinity`), from GET /v1/command/entities, which the API bounds per kind and tells us where it
 *   cut (`truncated`). The client caps again at `limit_per_kind` so a payload that ignored the bound still cannot grow the index.
 * - Invalidated by the mutations that change what it holds (`keepEntityIndexFresh`), not by age.
 * - It lives in TanStack Query: server data never enters a Zustand store.
 */
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { unwrap } from "@/lib/api/errors";
import { getCommandEntities } from "@/lib/api/command";
import type { CommandEntityIndex } from "@/lib/api/contract";
import { qk } from "@/lib/query/keys";

import { trigrams } from "./entity-search";
export { searchIndex, similarity, trigrams } from "./entity-search";
export type { EntityIndex, EntityIndexEntry, EntityKind, IndexedEntity } from "./entity-search";
import type { EntityIndex, IndexedEntity } from "./entity-search";

export function buildIndex(payload: Pick<CommandEntityIndex, "entities" | "limit_per_kind" | "truncated">): EntityIndex {
  const seen: Record<string, number> = {};
  const entries: IndexedEntity[] = [];
  for (const e of payload.entities) {
    seen[e.kind] = (seen[e.kind] ?? 0) + 1;
    if (seen[e.kind]! > payload.limit_per_kind) continue;
    entries.push({ ...e, lower: e.name.toLowerCase(), grams: trigrams(e.name) });
  }
  return { entries, truncated: payload.truncated };
}

export function useEntityIndex(ws: string | null) {
  return useQuery({
    queryKey: qk.commandEntities(ws ?? ""),
    queryFn: async () => buildIndex(unwrap(await getCommandEntities())),
    enabled: !!ws,
    // Once per session. A mutation of a kind it holds invalidates it; nothing else does, and age never does.
    staleTime: Infinity,
    gcTime: Infinity,
  });
}

/** True for a key whose invalidation means a project, competitor, prompt or tool run was added, changed or removed. */
function touchesEntities(key: readonly unknown[] | undefined): string | null {
  if (!key || key[0] !== "ws" || typeof key[1] !== "string") return null;
  const area = key[2];
  const hit = area === "projects" || area === "tool-runs" || (area === "project" && (key.length === 4 || key[4] === "competitors" || key[4] === "prompts"));
  return hit ? key[1] : null;
}

/**
 * Every mutation that changes a project, competitor, prompt or tool run already invalidates that list's key (so the list screens refresh).
 * This watches those calls and invalidates the index with them, for the same workspace, so each of the four kinds is covered without
 * touching the mutation sites, and a list that was never cached still counts. One precise key, never a blanket refetch.
 */
export function keepEntityIndexFresh(qc: QueryClient): void {
  const original = qc.invalidateQueries.bind(qc);
  qc.invalidateQueries = ((filters, options) => {
    const ws = touchesEntities(filters?.queryKey);
    if (ws !== null) void original({ queryKey: qk.commandEntities(ws) });
    return original(filters, options);
  }) as QueryClient["invalidateQueries"];
}
