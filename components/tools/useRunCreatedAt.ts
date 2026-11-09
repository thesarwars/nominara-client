"use client";

import { useQuery } from "@tanstack/react-query";
import { unwrap } from "@/lib/api/errors";
import { getToolRun } from "@/lib/api/tools";
import { qk } from "@/lib/query/keys";
import { useShell } from "@/components/shell/useShell";

/**
 * When a stored run was made. `known` is what the screen already holds (from a list page); only when it holds nothing is the run read,
 * once, by id: a free GET of the stored run that never starts a capture.
 */
export function useRunCreatedAt(id: string, known: string | undefined): string | undefined {
  const { ws } = useShell();
  const own = useQuery({ queryKey: qk.toolRun(ws ?? "", id), queryFn: async () => unwrap(await getToolRun(id)), enabled: !!ws && !!id && !known, staleTime: Infinity });
  return known ?? own.data?.created_at;
}
