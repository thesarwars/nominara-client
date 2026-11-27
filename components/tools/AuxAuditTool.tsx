"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { AuxAuditToolAccepted, Problem } from "@/lib/api/contract";
import { ApiError, unwrap } from "@/lib/api/errors";
import { auditSite, estimateAuxAudit, getToolRun } from "@/lib/api/tools";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { priceLabel } from "@/lib/credits/schedule";
import { qk } from "@/lib/query/keys";
import { useWalletSink, useWorkspaceTimezone } from "@/lib/session";
import { useProjectPrefill, useSeeded } from "@/lib/command/prefill";
import { useShell } from "@/components/shell/useShell";
import { CostButton } from "@/components/cost/CostButton";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/States";
import { RunResult } from "./RunResult";
import { Refusal, ToolHeader } from "./shared";

/** How long the screen keeps polling a running run before it stops and points to History (reopening is free). */
const POLL_GIVE_UP_MS = 180_000;

type Mode = "site_files" | "full";
const asProblem = (e: unknown): Problem | null => (e instanceof ApiError ? e.problem : null);
const planName = (key: unknown) => (typeof key === "string" && key ? key.charAt(0).toUpperCase() + key.slice(1) : null);
const hostOf = (url: string) => {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
};

/**
 * The rate-limit state, stated as it is (api-specification §12): an abuse control, independent of credits. A refused request fetched nothing and
 * debited nothing. Site files and the full audit sit in different rate classes, so the message names the one that was hit; no retry time is invented.
 */
function RateLimited({ problem, mode }: { problem: Problem; mode: Mode }) {
  const ms = Number((problem.details as { retry_after_ms?: number } | undefined)?.retry_after_ms);
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  const when = Number.isFinite(ms) && ms > 0 ? `Try again in about ${minutes} ${minutes === 1 ? "minute" : "minutes"}.` : "The service did not say when to retry; try again shortly.";
  return (
    <div role="alert" className="space-y-1 rounded-md bg-warn-bg px-3 py-2 text-ui text-warn">
      <p className="flex items-center gap-1.5 font-medium">
        <Icon name="alert" size={13} />
        {mode === "site_files" ? "Site-file checks are rate-limited right now." : "Full audits are rate-limited right now."} {when}
      </p>
      <p className="text-xs/inherit">
        Nothing was fetched and nothing was charged.{mode === "site_files" ? " The full audit has its own limit, separate from this one." : ""}
      </p>
    </div>
  );
}

/**
 * AUX Audit — /tools/aux-audit (FR-TL-03a…o). Site files are free and cached per host on every plan; the full audit is priced per page band from
 * the paired estimate, with site files and every patch included. Verification controls scope, never price. The run is accepted (202) and answered
 * by the worker, so the screen polls the stored run (free) until it settles.
 */
export function AuxAuditTool({ pollMs = 2000 }: { pollMs?: number }) {
  const qc = useQueryClient();
  const { ws, projects } = useShell();
  const prefill = useProjectPrefill(projects?.data);
  const sink = useWalletSink(ws);
  const tz = useWorkspaceTimezone();
  const [url, setUrl] = useSeeded(prefill.site);
  const [pagesText, setPagesText] = useState("");
  const [accepted, setAccepted] = useState<AuxAuditToolAccepted | null>(null);
  const keys = useRef(new Map<string, string>());

  const pages = /^\d+$/.test(pagesText.trim()) && Number(pagesText) >= 1 ? Number(pagesText) : null;
  const est = useQuery({
    queryKey: qk.auxAuditEstimate(ws ?? "", pages),
    queryFn: async () => unwrap(await estimateAuxAudit(pages)),
    enabled: !!ws,
    staleTime: 0,
    retry: false,
  });
  const gate = est.error instanceof ApiError && est.error.problem.code === "feature_not_in_plan" ? est.error.problem : null;
  const quote = est.data && !est.isFetching ? est.data : null;

  const audit = useMutation({
    mutationFn: async (v: { mode: Mode; credits: number; pages: number | null }) => {
      const target = url.trim();
      // One Idempotency-Key per user action: a retry of the same payload reuses it, a different one gets a new key.
      const sig = `${v.mode}|${target}|${v.credits}|${v.pages ?? ""}`;
      let key = keys.current.get(sig);
      if (!key) keys.current.set(sig, (key = `aux-tool-${crypto.randomUUID()}`));
      const res = unwrap(await auditSite(v.mode, target, v.credits, v.pages, key), sink);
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
    onError: (e) => {
      // A changed price was refused before any debit: read the estimate again so the control shows the new figure.
      if (asProblem(e)?.code === "price_changed" && ws) qc.invalidateQueries({ queryKey: ["ws", ws, "tool-aux-audit-estimate"] });
    },
  });

  const runId = accepted?.tool_run_id ?? null;
  const [gaveUpFor, setGaveUpFor] = useState<string | null>(null);
  const gaveUp = !!runId && gaveUpFor === runId;
  useEffect(() => {
    if (!runId) return;
    const timer = setTimeout(() => setGaveUpFor(runId), POLL_GIVE_UP_MS);
    return () => clearTimeout(timer);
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

  // A run that reached nothing is refunded when it settles, so the balance is read again once, never polled.
  useEffect(() => {
    if (settled && ws) {
      qc.invalidateQueries({ queryKey: qk.wallet(ws) });
      qc.invalidateQueries({ queryKey: qk.toolRuns(ws) });
    }
  }, [settled?.tool_run_id, settled?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const problem = asProblem(audit.error);
  const busy = audit.isPending || running;
  const needsUrl = !url.trim();
  const gateText = gate ? `The full audit needs the ${planName((gate.details as { min_plan?: string } | undefined)?.min_plan) ?? "a paid"} plan or above. Site files stay free on every plan.` : null;
  const lastMode: Mode = audit.variables?.mode ?? "full";

  return (
    <div className="mx-auto w-full max-w-tool space-y-4 px-6 py-6">
      <ToolHeader title="AUX Audit" question="Can AI agents fetch, parse, and fit this site?" />
      <form className="space-y-3 rounded-xl border border-line bg-surface p-5" onSubmit={(e) => e.preventDefault()}>
        <div className="flex flex-wrap items-end gap-3">
          <label className="block min-w-64 flex-1 text-ui">
            <span className="mb-1 block font-medium text-fg-2">URL</span>
            <input value={url} onChange={(e) => setUrl(e.target.value)} type="url" required placeholder="https://example.com/pricing" className="h-10 w-full rounded-lg border border-line-input bg-surface px-3 text-ui text-fg focus:border-primary focus:outline-none" />
          </label>
          <label className="block w-36 text-ui">
            <span className="mb-1 block font-medium text-fg-2">Pages to audit</span>
            <input
              value={pagesText}
              onChange={(e) => setPagesText(e.target.value)}
              inputMode="numeric"
              min={1}
              max={quote?.page_cap}
              type="number"
              placeholder={quote ? String(quote.page_cap) : "plan max"}
              className="h-10 w-full rounded-lg border border-line-input bg-surface px-3 text-ui text-fg focus:border-primary focus:outline-none"
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" onClick={() => audit.mutate({ mode: "site_files", credits: 0, pages: null })} disabled={busy || needsUrl}>
            Site files only — free
          </Button>
          <CostButton type="button" variant="primary" credits={quote?.credits ?? null} separator=" — " icon={false} suffix={quote?.band.label} unpriced={gate ? "not on your plan" : "pricing…"} onClick={() => audit.mutate({ mode: "full", credits: quote!.credits, pages })} disabled={busy || needsUrl || !quote} aria-describedby={gate ? "aux-gate-reason" : undefined}>
            Full audit
          </CostButton>
        </div>
        {gateText && (
          <p id="aux-gate-reason" className="flex flex-wrap items-center gap-1.5 text-xs/inherit text-fg-2">
            <Icon name="info" size={12} /> {gateText}{" "}
            <Link href="/settings/plan" className="inline-flex min-h-6 items-center text-primary-ink hover:underline">
              Compare plans
            </Link>
          </p>
        )}
        {est.isError && !gate && <p className="text-xs/inherit text-critical">The full-audit price could not be read, so it cannot be started. Site files still work.</p>}
        <p className="text-xs/inherit text-muted">{METRIC_COPY.aux_tool_site_files_included}</p>
        <p className="text-xs/inherit text-muted">{METRIC_COPY.aux_tool_patches_free}</p>
        <p className="text-xs/inherit text-muted">{METRIC_COPY.aux_tool_verification_scope}</p>
      </form>
      {problem?.code === "rate_limited" && <RateLimited problem={problem} mode={lastMode} />}
      {problem?.code === "price_changed" && <p role="alert" className="rounded-md bg-warn-bg px-3 py-2 text-ui text-warn">The price changed before anything was charged. Review the new figure on the button and confirm again.</p>}
      {problem && problem.code !== "rate_limited" && problem.code !== "price_changed" && <Refusal problem={problem} tz={tz} />}
      {accepted?.cached && (
        <p role="status" className="flex items-center gap-1.5 text-ui text-fg-2">
          <Icon name="check" size={13} className="text-ok" /> Served from the per-host cache — no fetch was made and nothing was charged.
        </p>
      )}
      {running && !gaveUp && (
        <div role="status" aria-live="polite" className="space-y-2 rounded-xl border border-line bg-surface p-5 text-ui">
          <p className="font-medium text-fg">Auditing {hostOf(url.trim())}…</p>
          <p className="text-fg-2">{accepted!.mode === "full" ? `Charged ${priceLabel(accepted!.credits_charged)}; an audit that reaches no page is refunded in full.` : "Checking the well-known site files. Free."}</p>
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
