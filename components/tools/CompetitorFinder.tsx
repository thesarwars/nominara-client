"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { CompetitorFinderAccepted } from "@/lib/api/contract";
import { ApiError, unwrap } from "@/lib/api/errors";
import { findCompetitors, getToolRun } from "@/lib/api/tools";
import { priceLabel, TOOL_SCHEDULE } from "@/lib/credits/schedule";
import { engineLabel, TOOLS_ENGINE_ORDER } from "@/lib/engines";
import { qk } from "@/lib/query/keys";
import { useWalletSink, useWorkspaceTimezone } from "@/lib/session";
import { useProjectPrefill, useSeeded } from "@/lib/command/prefill";
import { useShell } from "@/components/shell/useShell";
import { CostButton } from "@/components/cost/CostButton";
import { Skeleton } from "@/components/ui/States";
import { RunResult } from "./RunResult";
import { Refusal, ToolHeader } from "./shared";

/** How long the screen keeps polling a running run before it stops and points to History (reopening is free). */
const POLL_GIVE_UP_MS = 180_000;

/**
 * Competitor Finder — /tools/competitor-finder (FR-TL-02a…d): who AI puts in my category, evidenced. The run is accepted (202) and answered
 * by the worker, so the screen polls the stored run (free) until it settles. The price on the control is the schedule's; the API refuses a
 * charge whose confirmed figure it does not match.
 */
export function CompetitorFinder({ pollMs = 2000 }: { pollMs?: number }) {
  const qc = useQueryClient();
  const { ws, projects } = useShell();
  const prefill = useProjectPrefill(projects?.data);
  const sink = useWalletSink(ws);
  const tz = useWorkspaceTimezone();
  const [url, setUrl] = useSeeded(prefill.site);
  const [accepted, setAccepted] = useState<CompetitorFinderAccepted | null>(null);
  const keys = useRef(new Map<string, string>());
  const price = TOOL_SCHEDULE.find((t) => t.key === "competitor_finder")!.parts[0]!.credits;

  const find = useMutation({
    mutationFn: async () => {
      const target = url.trim();
      // One Idempotency-Key per user action: a retry of the same URL reuses it, a different URL gets a new one.
      const sig = `${target}|${price}`;
      let key = keys.current.get(sig);
      if (!key) keys.current.set(sig, (key = `finder-${crypto.randomUUID()}`));
      const res = unwrap(await findCompetitors(target, price, key), sink);
      keys.current.delete(sig);
      return res;
    },
    onMutate: () => setAccepted(null),
    onSuccess: (res) => {
      setAccepted(res);
      if (ws) {
        qc.invalidateQueries({ queryKey: qk.wallet(ws) });
        qc.invalidateQueries({ queryKey: qk.toolRuns(ws) });
      }
    },
  });

  const runId = accepted?.tool_run_id ?? null;
  // The screen stops polling after POLL_GIVE_UP_MS and points to History (reopening is free).
  const [gaveUpFor, setGaveUpFor] = useState<string | null>(null);
  const gaveUp = !!runId && gaveUpFor === runId;
  useEffect(() => {
    if (!runId) return;
    const t = setTimeout(() => setGaveUpFor(runId), POLL_GIVE_UP_MS);
    return () => clearTimeout(t);
  }, [runId]);
  const poll = useQuery({
    queryKey: qk.toolRun(ws ?? "", runId ?? ""),
    queryFn: async () => unwrap(await getToolRun(runId!)),
    enabled: !!ws && !!runId,
    retry: false,
    staleTime: 0,
    refetchInterval: (q) => ((!q.state.data || q.state.data.status === "running") && !gaveUp ? pollMs : false),
  });
  const settled = poll.data && poll.data.status !== "running" ? poll.data : null;
  const running = !!accepted && !settled;

  // The charge settles when the run does (a run that named nothing is refunded), so the balance is read again once, never polled.
  useEffect(() => {
    if (settled && ws) {
      qc.invalidateQueries({ queryKey: qk.wallet(ws) });
      qc.invalidateQueries({ queryKey: qk.toolRuns(ws) });
    }
  }, [settled?.tool_run_id, settled?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const engine = accepted?.engine.display_name ?? engineLabel(TOOLS_ENGINE_ORDER[0]);
  return (
    <div className="mx-auto w-full max-w-page space-y-4 px-6 py-6">
      <ToolHeader title="Competitor Finder" question="Who does AI put in my category?" />
      <form
        className="flex flex-wrap items-end gap-3 rounded-xl border border-line bg-surface p-5"
        onSubmit={(e) => {
          e.preventDefault();
          find.mutate();
        }}
      >
        <label className="block min-w-64 flex-1 text-ui">
          <span className="mb-1 block font-medium text-fg-2">Your site</span>
          <input value={url} onChange={(e) => setUrl(e.target.value)} type="url" required placeholder="https://example.com" className="h-10 w-full rounded-lg border border-line-input bg-surface px-3 text-ui text-fg focus:border-primary focus:outline-none" />
        </label>
        <CostButton type="submit" variant="primary" credits={price} separator=" — " icon={false} busy={find.isPending ? "Starting…" : undefined} disabled={find.isPending || running || !url.trim()}>
          Find competitors
        </CostButton>
        <p className="w-full text-xs/inherit text-muted">One capture on {engine}. Every name returned comes from that answer, with the source that evidenced it.</p>
      </form>
      {find.error instanceof ApiError && <Refusal problem={find.error.problem} tz={tz} />}
      {running && !gaveUp && (
        <div role="status" aria-live="polite" className="space-y-2 rounded-xl border border-line bg-surface p-5 text-ui">
          <p className="font-medium text-fg">Asking {engine}…</p>
          <p className="text-fg-2">Charged {priceLabel(accepted!.credits_charged)}; a run that names nothing is refunded in full.</p>
          <Skeleton className="h-24 w-full" />
        </div>
      )}
      {running && gaveUp && (
        <p role="status" className="rounded-md bg-warn-bg px-3 py-2 text-ui text-warn">
          This run is taking longer than usual. It is still being answered — open it from{" "}
          <Link href="/tools" className="underline">
            History
          </Link>{" "}
          in a moment; reopening is free.
        </p>
      )}
      {poll.isError && running && <p role="alert" className="rounded-md bg-critical-bg px-3 py-2 text-ui text-critical">The result could not be read. It is saved: open it from History; reopening is free.</p>}
      {settled && <RunResult run={settled} tz={tz} />}
    </div>
  );
}
