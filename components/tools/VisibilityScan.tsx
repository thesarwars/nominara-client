"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRef, useState } from "react";
import type { Problem } from "@/lib/api/contract";
import { unwrap } from "@/lib/api/errors";
import type { ScanAggregate, ScanEngineResult, ToolRunDetail } from "@/lib/api/pending";
import { estimateVisibilityScan, getToolRun } from "@/lib/api/tools";
import { TOOL_SCHEDULE } from "@/lib/credits/schedule";
import { useProjectPrefill, useSeeded } from "@/lib/command/prefill";
import { engineLabel } from "@/lib/engines";
import { fmtInt } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { entNumber, useWorkspaceTimezone } from "@/lib/session";
import { aggregateView, failedEngineView, scanEngineView, type WireScanCompleted, type WireScanEngine } from "@/lib/tools/scan-wire";
import { streamTool } from "@/lib/tools/sse";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { useDailyMeter } from "@/components/command-center/useToolCatalog";
import { useShell } from "@/components/shell/useShell";
import { CostButton } from "@/components/cost/CostButton";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { Aggregate, EngineRow, RunResult, ScanMoney } from "./RunResult";
import { dailyLine, NotTracked, Refusal, ToolHeader } from "./shared";

const input = "h-10 w-full rounded-lg border border-line-input bg-surface px-3 text-ui text-fg focus:border-primary focus:outline-none";

/** Competitor hints: comma- or line-separated, trimmed, empty dropped. The API takes up to 10, 120 characters each. */
const hints = (raw: string) => raw.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);

/** Visibility Scan — /tools/visibility-scan (FR-SCAN-01a…j): one question, asked once, streamed per engine. */
export function VisibilityScan() {
  const qc = useQueryClient();
  const { ws, wallet, ents, projects } = useShell();
  const prefill = useProjectPrefill(projects?.data);
  const tz = useWorkspaceTimezone();
  const [brand, setBrand] = useSeeded(prefill.name);
  const [url, setUrl] = useState("");
  const [query, setQuery] = useState("");
  const [competitors, setCompetitors] = useState("");
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<ScanEngineResult[]>([]);
  const [agg, setAgg] = useState<ScanAggregate | null>(null);
  const [completed, setCompleted] = useState<WireScanCompleted | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [done, setDone] = useState<ToolRunDetail | null>(null);
  const [startedAt, setStartedAt] = useState("");
  const abort = useRef<AbortController | null>(null);

  // The price and the engine set come from the API's free estimate (NFR-API-11), never from a constant: a plan whose engines cannot capture yet says so.
  const est = useQuery({ queryKey: qk.scanEstimate(ws ?? ""), queryFn: async () => unwrap(await estimateVisibilityScan()), enabled: !!ws, staleTime: 30_000 });
  const price = est.data?.credits ?? TOOL_SCHEDULE.find((t) => t.key === "visibility_scan")!.parts[0]!.credits;
  const engines = est.data?.engines ?? [];
  const noEngine = est.isSuccess && engines.length === 0;
  const available = wallet.data?.available ?? est.data?.wallet.available ?? null;
  const daily = useDailyMeter(ws);
  const dailyMax = entNumber(ents.data, "credits.lookups_per_day_max");
  const short = available !== null && available < price;
  const ready = est.isSuccess && !noEngine;

  const run = async () => {
    setBusy(true);
    setRows([]);
    setAgg(null);
    setCompleted(null);
    setProblem(null);
    setDone(null);
    setStartedAt(new Date().toISOString());
    abort.current = new AbortController();
    let settledId: string | null = null;
    const landed: ScanEngineResult[] = [];
    const names = hints(competitors);
    const r = await streamTool(
      "visibility-scan",
      { brand_name: brand.trim(), ...(url.trim() ? { brand_url: url.trim() } : {}), query_text: query.trim(), ...(names.length ? { competitors: names } : {}) },
      price,
      (e) => {
        if (e.event === "scan.engine_result") {
          const row = scanEngineView(e.data as WireScanEngine);
          landed.push(row);
          setRows((x) => [...x, row]);
        }
        if (e.event === "scan.completed") {
          const d = e.data as WireScanCompleted;
          // Only a settled terminal event has a stored result to swap in; otherwise the streamed rows and the not-settled message stay.
          if (d.settled && d.status !== "running") settledId = d.tool_run_id;
          setCompleted(d);
          setRows((x) => [...x, ...d.engine_failures.filter((f) => !x.some((y) => y.engine === f.engine)).map(failedEngineView)]);
          setAgg(aggregateView(d.aggregate, landed));
        }
      },
      abort.current.signal,
    ).catch(() => ({ ok: false as const, status: 0, problem: { code: "degraded", message: "The scan was interrupted.", request_id: "" } as Problem }));
    if (!r.ok) setProblem(r.problem);
    if (settledId) {
      const stored = await getToolRun(settledId);
      if (stored.ok) setDone(stored.data);
    }
    if (ws) {
      qc.invalidateQueries({ queryKey: qk.wallet(ws) });
      qc.invalidateQueries({ queryKey: qk.scanEstimate(ws) });
      qc.invalidateQueries({ queryKey: qk.toolRuns(ws) });
    }
    setBusy(false);
  };

  return (
    <div className="mx-auto w-full max-w-page space-y-4 px-6 py-6">
      <ToolHeader title="Visibility Scan" question="How does AI answer about my brand, right now?" />
      <form
        className="space-y-3 rounded-xl border border-line bg-surface p-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void run();
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-ui">
            <span className="mb-1 block font-medium text-fg-2">Brand or product</span>
            <input value={brand} onChange={(e) => setBrand(e.target.value)} required maxLength={120} placeholder="Stripe Billing" className={input} />
          </label>
          <label className="block text-ui">
            <span className="mb-1 block font-medium text-fg-2">URL (optional)</span>
            <input value={url} onChange={(e) => setUrl(e.target.value)} type="url" placeholder="https://stripe.com/billing" className={input} />
          </label>
        </div>
        <label className="block text-ui">
          <span className="mb-1 block font-medium text-fg-2">Conversational query</span>
          <input value={query} onChange={(e) => setQuery(e.target.value)} required maxLength={300} placeholder="best subscription billing engine for SaaS" className={input} />
        </label>
        <label className="block text-ui">
          <span className="mb-1 block font-medium text-fg-2">Competitors (optional, comma-separated — up to 10)</span>
          <input value={competitors} onChange={(e) => setCompetitors(e.target.value)} placeholder="Chargebee, Recurly" className={input} />
        </label>
        {est.isPending ? (
          <Skeleton className="h-4 w-64" />
        ) : est.isError ? (
          <ErrorState message="The scan's price and engines could not be loaded, so nothing can be run yet." onRetry={() => est.refetch()} />
        ) : noEngine ? (
          <p className="text-xs/inherit text-fg-2">No engine on your plan can capture a Visibility Scan yet. You are not charged and nothing is run.</p>
        ) : (
          <p className="text-xs/inherit text-fg-2">
            Engines: {engines.map((e) => engineLabel(e.engine_key, e.display_name)).join(" · ")} <span className="text-muted">(your plan&apos;s set — there is no picker)</span>
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <CostButton type="submit" variant="primary" credits={price} separator=" — " icon="play" busy={busy ? "Scanning…" : undefined} disabled={busy || short || !ready || !brand.trim() || !query.trim()}>
            Run Visibility Scan
          </CostButton>
          <span className="text-xs/inherit text-muted">
            Credits: {available !== null ? `${fmtInt(available)} available this cycle` : "balance unavailable"}
            {daily ? ` · ${dailyLine(daily, tz)}` : dailyMax !== null && ` · Daily scans: up to ${fmtInt(dailyMax)} per day, shared by every capture-backed tool; buying credits does not lift it`} · {METRIC_COPY.scheduled_tracking_continues}
          </span>
        </div>
        {short && (
          <p className="text-xs/inherit text-critical">
            Short by {fmtInt(price - (available ?? 0))} credits.{" "}
            <Link href="/settings/billing" className="font-medium text-primary-ink hover:underline">
              Buy a credit pack
            </Link>{" "}
            — {METRIC_COPY.scheduled_tracking_continues.toLowerCase()}
          </p>
        )}
      </form>

      {problem && <Refusal problem={problem} tz={tz} counters={{ available, daily: daily && daily.cap !== null ? { used: daily.used, limit: daily.cap } : undefined }} />}

      {done && !done.noResult ? (
        <RunResult run={done} tz={tz} />
      ) : (
        (busy || rows.length > 0 || done) && (
          <>
          <section aria-live="polite" className="space-y-3 rounded-xl border border-line bg-surface p-5">
            <header className="flex items-center gap-2 text-ui">
              <span className="font-mono font-medium tracking-widest text-fg-2 uppercase">Result</span>
              <span className="text-muted">
                {rows.length} of {engines.length} engines
              </span>
              <span className="ml-auto">
                <NotTracked />
              </span>
            </header>
            {completed && <ScanMoney credits={completed.credits} settled={completed.settled} />}
            {agg && completed && <Aggregate a={agg} />}
            <ul className="divide-y divide-line rounded-md border border-line">
              {rows.map((r) => (
                <EngineRow key={r.engine} r={r} at={startedAt} />
              ))}
              {!completed &&
                engines
                  .filter((e) => !rows.some((r) => r.engine === e.engine_key))
                  .map((e) => (
                    <li key={e.engine_key} className="flex items-center gap-3 px-3 py-2 text-ui text-muted">
                      <span className="w-28 font-medium text-fg-2">{engineLabel(e.engine_key, e.display_name)}</span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-1.5 animate-pulse rounded-full bg-primary" /> asking…
                      </span>
                    </li>
                  ))}
            </ul>
            {completed && <p className="text-xs/inherit text-fg-2">{completed.sample_statement}</p>}
          </section>
          {done && <RunResult run={done} tz={tz} />}
          </>
        )
      )}
      {done === null && !busy && rows.length === 0 && !problem && <p className="text-xs/inherit text-muted">Results are saved to your history and reopening them is free.</p>}
    </div>
  );
}
