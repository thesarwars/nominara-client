"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Problem, PromptResearchAccepted, PromptResearchDiscover } from "@/lib/api/contract";
import type { ToolRunDetail } from "@/lib/api/pending";
import { ApiError, unwrap } from "@/lib/api/errors";
import { discoverPrompts, estimatePromptResearch, getToolRun, keepPrompts, startPromptResearch } from "@/lib/api/tools";
import { priceLabel } from "@/lib/credits/schedule";
import { engineLabel } from "@/lib/engines";
import { fmtInt } from "@/lib/format";
import { useProjectPrefill, useSeeded } from "@/lib/command/prefill";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { qk } from "@/lib/query/keys";
import { useWalletSink, useWorkspaceTimezone } from "@/lib/session";
import { useShell } from "@/components/shell/useShell";
import { CostButton } from "@/components/cost/CostButton";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { RunResult } from "./RunResult";
import { Refusal, ToolHeader } from "./shared";

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const input = "h-10 w-full rounded-lg border border-line-input bg-surface px-3 text-ui text-fg focus:border-primary focus:outline-none";
/** How long the screen keeps polling a running run before it stops and points to History (reopening is free). */
const POLL_GIVE_UP_MS = 180_000;

type Discovered = PromptResearchDiscover & { topic: string; brand: string | null };
const asProblem = (e: Error): Problem => (e instanceof ApiError ? e.problem : { code: "internal_error", message: e.message, request_id: "" });

/**
 * Prompt Research — /tools/prompt-research (FR-TL-01a…i). Discover writes the questions (free; nothing is stored), Keep charges per prompt
 * kept, Run asks the selected prompts of the plan's engine set. The run is accepted and answered by the worker, so the screen polls the
 * stored run (free) until it settles. Every price on screen comes from the paired estimate, recomputed for the current selection.
 */
export function PromptResearch({ pollMs = 2000 }: { pollMs?: number }) {
  const qc = useQueryClient();
  const { ws, wallet, projects } = useShell();
  const prefill = useProjectPrefill(projects?.data);
  const sink = useWalletSink(ws);
  const tz = useWorkspaceTimezone();
  const [topic, setTopic] = useSeeded(prefill.name);
  const [brand, setBrand] = useState("");
  const [disc, setDisc] = useState<Discovered | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [kept, setKept] = useState<string[]>([]);
  const [keptRun, setKeptRun] = useState<{ runId: string; count: number; charged: number; run: ToolRunDetail | null } | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [accepted, setAccepted] = useState<{ run: PromptResearchAccepted; startedAt: number } | null>(null);
  const keys = useRef(new Map<string, string>());

  /** One Idempotency-Key per user action: a retry of the same payload reuses it, a new selection gets a new one. */
  const keyFor = (sig: string, prefix: string) => {
    let k = keys.current.get(sig);
    if (!k) {
      k = `${prefix}-${crypto.randomUUID()}`;
      keys.current.set(sig, k);
    }
    return k;
  };

  const candidates = disc?.candidates ?? [];
  const toKeep = picked.filter((i) => !kept.includes(candidates[i]!.text));
  const keepEst = useQuery({
    queryKey: qk.promptResearchEstimate(ws ?? "", "keep", toKeep.length),
    queryFn: async () => unwrap(await estimatePromptResearch("keep", toKeep.length)),
    enabled: !!ws && candidates.length > 0,
    staleTime: 0,
  });
  const runEst = useQuery({
    queryKey: qk.promptResearchEstimate(ws ?? "", "run", picked.length),
    queryFn: async () => unwrap(await estimatePromptResearch("run", picked.length)),
    enabled: !!ws && candidates.length > 0,
    staleTime: 0,
  });
  const keepE = keepEst.data && !keepEst.isFetching ? keepEst.data : null;
  const runE = runEst.data && !runEst.isFetching ? runEst.data : null;
  const owned = projects.data?.[0];
  const refreshEstimates = () => ws && qc.invalidateQueries({ queryKey: ["ws", ws, "tool-prompt-research-estimate"] });

  const discover = useMutation({
    mutationFn: async () => unwrap(await discoverPrompts(topic.trim(), brand.trim() || null)),
    onSuccess: (d) => {
      setDisc({ ...d, topic: topic.trim(), brand: brand.trim() || null });
      setPicked([]);
      setKept([]);
      setKeptRun(null);
      setAccepted(null);
      setProblem(null);
    },
    onError: (e: Error) => setProblem(asProblem(e)),
  });

  const keep = useMutation({
    mutationFn: async () => {
      const prompts = toKeep.map((i) => candidates[i]!.text);
      const sig = `keep|${prompts.join("|")}|${keepE!.total_credits}`;
      const res = unwrap(await keepPrompts(prompts, { topic: disc!.topic, brand: disc!.brand }, keepE!.total_credits, keyFor(sig, "pr-keep")), sink);
      keys.current.delete(sig);
      return res;
    },
    onSuccess: async (res) => {
      setProblem(null);
      setKept((k) => [...k, ...res.prompts]);
      setKeptRun({ runId: res.tool_run_id, count: res.kept_count, charged: res.credits_charged, run: null });
      if (ws) {
        qc.invalidateQueries({ queryKey: qk.wallet(ws) });
        qc.invalidateQueries({ queryKey: qk.toolRuns(ws) });
      }
      const stored = await getToolRun(res.tool_run_id);
      if (stored.ok) setKeptRun({ runId: res.tool_run_id, count: res.kept_count, charged: res.credits_charged, run: stored.data });
    },
    onError: (e: Error) => {
      setProblem(asProblem(e));
      refreshEstimates();
    },
  });

  const start = useMutation({
    mutationFn: async () => {
      const texts = picked.map((i) => candidates[i]!.text);
      const sig = `run|${texts.join("|")}|${runE!.total_credits}`;
      const res = unwrap(await startPromptResearch(texts, runE!.total_credits, keyFor(sig, "pr-run")), sink);
      keys.current.delete(sig);
      return res;
    },
    onSuccess: (res) => {
      setProblem(null);
      setAccepted({ run: res, startedAt: Date.now() });
      if (ws) {
        qc.invalidateQueries({ queryKey: qk.wallet(ws) });
        qc.invalidateQueries({ queryKey: qk.toolRuns(ws) });
      }
    },
    onError: (e: Error) => {
      setProblem(asProblem(e));
      refreshEstimates();
    },
  });

  const runId = accepted?.run.tool_run_id ?? null;
  const poll = useQuery({
    queryKey: qk.toolRun(ws ?? "", runId ?? ""),
    queryFn: async () => unwrap(await getToolRun(runId!)),
    enabled: !!ws && !!runId,
    retry: false,
    staleTime: 0,
    refetchInterval: (q) => ((!q.state.data || q.state.data.status === "running") && accepted && Date.now() - accepted.startedAt < POLL_GIVE_UP_MS ? pollMs : false),
  });
  const settled = poll.data && poll.data.status !== "running" ? poll.data : null;
  const running = !!accepted && !settled;
  const [gaveUpFor, setGaveUpFor] = useState<string | null>(null);
  const gaveUp = !!runId && gaveUpFor === runId;
  useEffect(() => {
    if (!runId) return;
    const t = setTimeout(() => setGaveUpFor(runId), POLL_GIVE_UP_MS);
    return () => clearTimeout(t);
  }, [runId]);

  // The charge settles when the run does (a failed run is refunded), so the balance is read again once, never polled.
  useEffect(() => {
    if (settled && ws) {
      qc.invalidateQueries({ queryKey: qk.wallet(ws) });
      qc.invalidateQueries({ queryKey: qk.toolRuns(ws) });
    }
  }, [settled?.tool_run_id, settled?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (i: number) => setPicked((x) => (x.includes(i) ? x.filter((y) => y !== i) : [...x, i]));
  const discard = () => {
    setDisc(null);
    setPicked([]);
    setKept([]);
    setKeptRun(null);
    setAccepted(null);
    setProblem(null);
  };
  const exportKept = () => {
    const a = document.createElement("a");
    a.href = `data:text/plain;charset=utf-8,${encodeURIComponent(kept.join("\n"))}`;
    a.download = "prompts.txt";
    a.click();
  };

  const keepShort = keepE ? keepE.wallet.shortfall > 0 : false;
  const runShort = runE ? runE.wallet.shortfall > 0 : false;
  const overCap = runE ? !runE.within_cap : false;
  const keepUnavailable = disc ? disc.keep.credits_per_prompt === null : false;
  const runEngines = runE?.engines ?? runEst.data?.engines ?? [];

  // The price is read by CostButton; only what is said while there is no price is decided here.
  const runAction = runE ? `Run ${plural(picked.length, "prompt")} on ${plural(runE.engines.length, "engine")}` : "Run";
  const runUnpriced = !picked.length ? "pick prompts first" : "calculating price…";
  const keepAction = `Keep${keepE && toKeep.length ? ` ${toKeep.length}` : ""}`;
  const keepUnpriced = keepUnavailable ? "price not published yet" : "calculating price…";

  return (
    <div className="mx-auto w-full max-w-page space-y-4 px-6 py-6">
      <ToolHeader title="Prompt Research" question="Which questions matter, and who wins them?" />
      <form
        className="grid gap-3 rounded-xl border border-line bg-surface p-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          discover.mutate();
        }}
      >
        <label className="block text-ui">
          <span className="mb-1 block font-medium text-fg-2">Brand or topic</span>
          <input value={topic} onChange={(e) => setTopic(e.target.value)} required maxLength={120} placeholder="help desk software" className={input} />
        </label>
        <label className="block text-ui">
          <span className="mb-1 block font-medium text-fg-2">Your brand (optional)</span>
          <input value={brand} onChange={(e) => setBrand(e.target.value)} maxLength={120} className={input} />
        </label>
        <Button type="submit" variant="primary" disabled={discover.isPending || running || !topic.trim()}>
          Discover 15 prompts — free
        </Button>
      </form>

      {candidates.length > 0 && (
        <section className="space-y-3 rounded-xl border border-line bg-surface p-5">
          <header className="flex flex-wrap items-center gap-2">
            <h2 className="font-mono text-ui font-medium tracking-widest text-fg-2 uppercase">Candidates</h2>
            <span className="text-xs/inherit text-muted">Generated from buyer-intent patterns — not estimated search volume. Discarding is free.</span>
            <Button variant="ghost" size="sm" className="ml-auto" onClick={discard} disabled={running}>
              Discard these — free
            </Button>
          </header>
          {disc && disc.generated < disc.requested && (
            <p className="text-xs/inherit text-warn">
              {disc.generated} of {disc.requested} — not enough context to fill every archetype. Nothing is charged for the shortfall.
            </p>
          )}
          <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
            {candidates.map((c, i) => {
              const on = picked.includes(i);
              const isKept = kept.includes(c.text);
              return (
                <li key={c.text} className="flex items-center gap-3 px-4 py-1.5 text-ui">
                  <input type="checkbox" id={`c-${i}`} checked={on} disabled={running} onChange={() => toggle(i)} className="size-4 accent-[var(--n-primary)]" />
                  <label htmlFor={`c-${i}`} className="flex min-h-7 min-w-0 flex-1 items-center text-fg">
                    {c.text}
                  </label>
                  <span className="font-mono text-2xs text-muted">{c.archetype.replace(/_/g, " ")}</span>
                  {isKept && (
                    <span className="inline-flex items-center gap-1 text-xs/inherit text-ok">
                      <Icon name="check" size={12} /> kept
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            <CostButton credits={keepUnavailable || !keepE ? null : keepE.total_credits} separator=" — " icon={false} unpriced={keepUnpriced} onClick={() => keep.mutate()} disabled={!toKeep.length || !keepE || keepUnavailable || keep.isPending || running || keepShort}>
              {keepAction}
            </CostButton>
            <CostButton variant="primary" credits={!picked.length || !runE ? null : runE.total_credits} separator=" — " icon="play" unpriced={runUnpriced} busy={start.isPending ? "Starting…" : running ? "Asking…" : undefined} onClick={() => start.mutate()} disabled={!picked.length || !runE || overCap || runShort || start.isPending || running} aria-describedby={overCap || runShort ? "pr-run-note" : undefined}>
              {runAction}
            </CostButton>
            {kept.length > 0 && (
              <Button variant="ghost" onClick={exportKept}>
                <Icon name="download" size={13} /> Export kept prompts
              </Button>
            )}
            <span className="text-xs/inherit text-muted">{wallet.data?.available != null ? `${fmtInt(wallet.data.available)} available` : ""}</span>
          </div>
          <div className="space-y-0.5 text-xs/inherit text-fg-2">
            {keepE && (
              <p>
                Keep: {plural(keepE.prompt_count, "prompt")} × {plural(keepE.credits_per_unit, "credit")} = {priceLabel(keepE.total_credits)}
              </p>
            )}
            {runE && picked.length > 0 && (
              <p>
                Run: {plural(runE.prompt_count, "prompt")} × {plural(runE.engines.length, "engine")} × {plural(runE.credits_per_unit, "credit")} = {priceLabel(runE.total_credits)}
              </p>
            )}
            {(overCap || runShort) && (
              <p id="pr-run-note" className="text-warn">
                {overCap ? `A run asks at most ${runE!.max_prompts} prompts — clear ${picked.length - runE!.max_prompts} to run.` : `Short by ${plural(runE!.wallet.shortfall, "credit")} — this run needs ${priceLabel(runE!.total_credits)}. ${METRIC_COPY.scheduled_tracking_continues}`}
              </p>
            )}
            {keepShort && keepE && (
              <p className="text-warn">
                Short by {plural(keepE.wallet.shortfall, "credit")} to keep this selection. {METRIC_COPY.scheduled_tracking_continues}
              </p>
            )}
            {keepUnavailable && <p className="text-warn">The price for kept prompts has not been agreed for your plan yet. Discovering stays free.</p>}
            {(keepEst.isError || runEst.isError) && (
              <p role="alert" className="text-critical">
                The price for this selection could not be read, so nothing can be started.{" "}
                <button type="button" className="inline-flex min-h-6 items-center underline" onClick={() => void Promise.all([keepEst.refetch(), runEst.refetch()])}>
                  Retry
                </button>
              </p>
            )}
            <p className="text-muted">
              {runEngines.length > 0 ? `Engines: ${runEngines.map((e) => engineLabel(e.engine_key, e.display_name)).join(", ")}. ` : ""}
              Discovering and discarding are free; a prompt you already kept is never charged again.
            </p>
          </div>
          <p className="text-xs/inherit text-muted">
            Results are not scored into any project.
            {owned && (
              <>
                {" "}
                To refresh tracked numbers, run a deep scan on{" "}
                <Link href={`/p/${owned.slug}/overview`} className="text-primary-ink hover:underline">
                  {owned.name}
                </Link>
                .
              </>
            )}
          </p>
        </section>
      )}

      {problem && <Refusal problem={problem} tz={tz} />}

      {running && accepted && (
        <section role="status" aria-live="polite" className="space-y-2 rounded-xl border border-line bg-surface p-5 text-ui">
          <p className="font-semibold text-fg">
            Asking {accepted.run.answers} answers — {plural(accepted.run.prompts, "prompt")} × {plural(accepted.run.engines.length, "engine")} ({accepted.run.engines.map((e) => engineLabel(e)).join(", ")})
          </p>
          <p className="text-fg-2">
            {priceLabel(accepted.run.credits.charged)} charged. The engines answer in the background; this page reads the result as soon as it is stored. If every answer fails, the charge is refunded in full.
          </p>
          <div aria-hidden className="space-y-1.5">
            <div className="h-4 w-2/3 animate-pulse rounded bg-surface-2" />
            <div className="h-4 w-1/2 animate-pulse rounded bg-surface-2" />
            <div className="h-4 w-3/5 animate-pulse rounded bg-surface-2" />
          </div>
          {poll.isError && (
            <p role="alert" className="text-critical">
              The run could not be read just now. Reading it is free.{" "}
              <button type="button" className="inline-flex min-h-6 items-center underline" onClick={() => void poll.refetch()}>
                Retry
              </button>
            </p>
          )}
          {gaveUp && running && <p className="text-fg-2">This is taking longer than usual. The run keeps going; reopen it from History when you like — reopening is free and never asks the engines again.</p>}
        </section>
      )}

      {settled && <RunResult run={settled} tz={tz} />}
      {!accepted && keptRun &&
        (keptRun.run ? (
          <RunResult run={keptRun.run} tz={tz} />
        ) : (
          <p className="text-ui font-medium text-fg">
            Kept {plural(keptRun.count, "prompt")} — charged {priceLabel(keptRun.charged)}
          </p>
        ))}
    </div>
  );
}
