"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { unwrap } from "@/lib/api/errors";
import { getActionItems } from "@/lib/api/workspaces";
import { qk } from "@/lib/query/keys";
import type { WalletHeaders } from "@/lib/api/contract";

/** The cursor-paginated cross-project queue. Command Center and /action-items share one cache entry. */
export function useActionItems(ws: string | null | undefined, enabled = true, sink?: (w: WalletHeaders) => void) {
  const q = useInfiniteQuery({
    queryKey: qk.actionItems(ws ?? ""),
    queryFn: async ({ pageParam }) => unwrap(await getActionItems(ws!, pageParam), sink),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.next ?? undefined,
    enabled: !!ws && enabled,
  });
  const items = useMemo(() => q.data?.pages.flatMap((p) => p.items), [q.data]);
  return {
    items,
    loading: q.isLoading,
    error: q.isError ? q.error.message : null,
    retry: () => void q.refetch(),
    hasMore: q.hasNextPage,
    loadingMore: q.isFetchingNextPage,
    loadMore: () => void q.fetchNextPage(),
  };
}
