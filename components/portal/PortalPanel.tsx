"use client";

import type { UseQueryResult } from "@tanstack/react-query";
import { useEffect, type ReactNode } from "react";
import { ApiError, isNotAvailable } from "@/lib/api/errors";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/States";

/**
 * The four async states of a portal tab (STORY-099, NFR-UI-05): loading is a skeleton that holds the final height, empty says in
 * words what is missing, ready is the data, and error offers Retry. The error is the SAME sentence whatever the cause: the API's
 * own wording, its code, the status and the request id can all name a workspace, a project or a scope rule, and the reader of
 * this page is the agency's client, who must learn nothing about that. A revoked link or a lapsed session is not an error here:
 * it is handed to the portal, which shows the neutral page or the gate.
 */
export function PortalPanel<T>({ query, isEmpty, emptyTitle, emptyBody, skeleton = "h-40 w-full", onGone, onGate, children }: { query: UseQueryResult<T>; isEmpty: (data: T) => boolean; emptyTitle: string; emptyBody: string; skeleton?: string; onGone?: () => void; onGate?: () => void; children: (data: T) => ReactNode }) {
  const code = query.error instanceof ApiError ? query.error.problem.code : null;
  useEffect(() => {
    if (code === "token_revoked") onGone?.();
    else if (code === "unauthenticated") onGate?.();
  }, [code, onGone, onGate]);
  // A section this report cannot show yet is not an outage: say so neutrally (no retry, nothing to retry).
  if (query.isError && isNotAvailable(query.error)) return <EmptyState title="Not available in this report yet" body="This section will appear here once it is ready." />;
  if (query.isError) return code === "token_revoked" || code === "unauthenticated" ? null : <ErrorState message="This section couldn’t be loaded. It may be a short outage; try again." onRetry={() => void query.refetch()} />;
  if (query.data === undefined)
    return (
      <div data-testid="portal-tab-loading" role="status" aria-busy="true" aria-label="Loading this section">
        <Skeleton className={skeleton} />
      </div>
    );
  if (isEmpty(query.data)) return <EmptyState title={emptyTitle} body={emptyBody} />;
  return <>{children(query.data)}</>;
}
