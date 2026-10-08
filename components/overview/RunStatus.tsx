"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RUN_COPY } from "@/lib/copy/metrics";
import { unwrap } from "@/lib/api/errors";
import { cancelRun, getRun } from "@/lib/api/tracking";
import { useState } from "react";
import { fmtCredits, fmtInt } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { useLiveStore } from "@/lib/stores/useLiveStore";
import { Icon } from "@/components/ui/Icon";
import { ErrorState, Skeleton } from "@/components/ui/States";

/**
 * Run detail (FR-NAV-03 status link, FR-CST-05): progress while running; afterwards the flat amount
 * charged AND the live/cached split as a statement of work done — disclosure, never arithmetic.
 */
export function RunStatus({ ws, runId, onClose }: { ws: string; runId: string; onClose: () => void }) {
  const live = useLiveStore((s) => Object.values(s.runs).find((r) => r.run_id === runId));
  const run = useQuery({
    queryKey: qk.run(ws, runId),
    queryFn: async () => unwrap(await getRun(runId)),
    refetchInterval: (q) => (q.state.data && ["completed", "partial", "failed", "canceled"].includes(q.state.data.status) ? false : live ? false : 4000),
  });
  const qc = useQueryClient();
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const r = run.data;
  // Never a blank panel (NFR-UI-05): a skeleton of the final height while loading, a retry when the status cannot be read.
  if (!r && run.isError)
    return (
      <section className="flex items-center gap-3 rounded-lg border border-line bg-surface px-4 py-1">
        <div className="flex-1">
          <ErrorState message={run.error.message} onRetry={() => void run.refetch()} />
        </div>
        <button type="button" onClick={onClose} aria-label="Dismiss" className="rounded p-1 text-muted hover:bg-surface-2">
          <Icon name="x" size={14} />
        </button>
      </section>
    );
  if (!r) return <Skeleton className="h-[52px] w-full" />;
  const cancel = async () => {
    setCancelling(true);
    setCancelError(null);
    const res = await cancelRun(runId);
    setCancelling(false);
    if (res.ok) qc.setQueryData(qk.run(ws, runId), res.data);
    else setCancelError(RUN_COPY.cancel_failed);
  };
  const done = ["completed", "partial", "failed", "canceled"].includes(r.status) || live?.state === "completed";
  const pct = live?.pct ?? r.pct;
  return (
    <section aria-live="polite" className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface px-4 py-3 text-[13px]">
      <Icon name={done ? "check" : "refresh"} size={15} className={done ? "text-ok" : "animate-spin text-primary"} />
      {done && r.status !== "canceled" ? (
        <p className="flex-1 text-fg-2">
          {r.trigger === "manual" ? "Deep scan" : "Scan"} complete. {fmtInt(r.forecast.planned_cells)} cells — {fmtInt(r.forecast.live_cells)} captured live, {fmtInt(r.forecast.cached_cells)} already fresh.
          {r.charge?.charged ? ` Charged ${fmtCredits(r.charge.credits)}.` : " Included, 0 credits."}
        </p>
      ) : r.status === "canceled" ? (
        <p className="flex-1 text-fg-2">Scan cancelled. The reserved credits were released.</p>
      ) : (
        <p className="flex-1 text-fg-2">
          {r.status === "queued" ? "Queued" : "Running"} · {fmtInt(live?.captured ?? r.captured)} of {fmtInt(r.planned)} answers · <span className="tnum">{pct}%</span>
        </p>
      )}
      {!done && (
        <button type="button" onClick={() => void cancel()} disabled={cancelling} className="rounded-md border border-line px-2.5 py-1 text-[12px] font-medium text-fg-2 hover:bg-surface-2 disabled:opacity-50">
          Cancel scan
        </button>
      )}
      {cancelError && (
        <p role="alert" className="w-full text-[12px] text-critical">
          {cancelError}
        </p>
      )}
      <button type="button" onClick={onClose} aria-label="Dismiss" className="rounded p-1 text-muted hover:bg-surface-2">
        <Icon name="x" size={14} />
      </button>
    </section>
  );
}
