"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { unwrap } from "@/lib/api/errors";
import { getToolRun, pinToolRun } from "@/lib/api/tools";
import { fmtDateTime } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { useShell } from "@/components/shell/useShell";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { RunResult } from "./RunResult";
import { useWorkspaceTimezone } from "@/lib/session";

/** /tools/runs/{id} — a stored run, read from its snapshot: one GET, never a capture, free forever. */
export function RunView({ id }: { id: string }) {
  const qc = useQueryClient();
  const { ws } = useShell();
  const tz = useWorkspaceTimezone();
  const run = useQuery({ queryKey: qk.toolRun(ws ?? "", id), queryFn: async () => unwrap(await getToolRun(id)), enabled: !!ws, staleTime: Infinity });
  const pin = useMutation({
    mutationFn: async (pinned: boolean) => unwrap(await pinToolRun(id, pinned)),
    onSuccess: (r) => {
      qc.setQueryData(qk.toolRun(ws ?? "", id), (old: typeof run.data) => (old ? { ...old, pinned: r.pinned } : old));
      qc.invalidateQueries({ queryKey: qk.toolRuns(ws ?? "") });
    },
  });
  return (
    <div className="mx-auto w-full max-w-page space-y-4 px-6 py-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/tools" className="text-xs/inherit text-muted hover:text-fg">
          Tools · History
        </Link>
        {run.data && (
          <div className="ml-auto flex gap-2">
            <Button size="sm" onClick={() => pin.mutate(!run.data!.pinned)} disabled={pin.isPending}>
              <Icon name="pin" size={13} /> {run.data.pinned ? "Unpin" : "Pin"}
            </Button>
            {(run.data.tool_key === "visibility_scan" || run.data.tool_key === "aux_audit") && (
              <Link href={`/tools/compare-runs?tool=${run.data.tool_key}&a=${run.data.tool_run_id}`} className="inline-flex h-8 items-center gap-1 rounded-md border border-line px-3 text-ui font-medium text-fg-2 hover:bg-surface-2">
                Compare — free
              </Link>
            )}
          </div>
        )}
      </div>
      {run.isLoading ? <Skeleton className="h-96 w-full" /> : run.isError ? <ErrorState message={run.error.message} onRetry={() => run.refetch()} /> : run.data ? (
        <>
          <h1 className="text-xl font-semibold tracking-tight text-fg">{run.data.title}</h1>
          {run.data.expired ? (
            <section aria-label="Result removed" className="space-y-1 rounded-xl border border-line bg-surface p-5 text-ui">
              <p className="font-semibold text-fg">The stored result has expired</p>
              <p className="text-fg-2">{run.data.expired.summary}</p>
              <p className="text-xs/inherit text-muted">Removed {fmtDateTime(run.data.expired.removed_at, tz)}. The headline figures stay on the timeline.</p>
            </section>
          ) : (
            <RunResult run={run.data} tz={tz} />
          )}
          <p className="text-xs/inherit text-muted">Reopened from storage — nothing was captured and nothing was charged.</p>
        </>
      ) : null}
    </div>
  );
}
