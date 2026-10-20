"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRef, useState } from "react";
import type { Problem } from "@/lib/api/contract";
import type { DailyLookups, ScanAggregate, ScanEngineResult, ToolRunDetail } from "@/lib/api/pending";
import { getToolRun } from "@/lib/api/tools";
import { priceLabel, TOOL_SCHEDULE } from "@/lib/credits/schedule";
import { engineLabel, TOOLS_ENGINE_ORDER } from "@/lib/engines";
import { fmtInt } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { entNumber, useWorkspaceTimezone } from "@/lib/session";
import { streamTool } from "@/lib/tools/sse";
import { useShell } from "@/components/shell/useShell";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Aggregate, EngineRow, RunResult } from "./RunResult";
import { NotTracked, Refusal, ToolHeader } from "./shared";

const input = "h-9 w-full rounded-md border border-line bg-surface px-3 text-[13px] text-fg focus:border-primary focus:outline-none";

/** Visibility Scan — /tools/visibility-scan (FR-SCAN-01a…j): one question, asked once, streamed per engine. */
export function VisibilityScan() {
  const qc = useQueryClient();
  const { ws, ents, wallet } = useShell();
  const tz = useWorkspaceTimezone();
  const [brand, setBrand] = useState("");
  const [url, setUrl] = useState("");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [rows, setRows] = useState<ScanEngineResult[]>([]);
  const [agg, setAgg] = useState<ScanAggregate | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [done, setDone] = useState<ToolRunDetail | null>(null);
  const [startedAt, setStartedAt] = useState("");
  const abort = useRef<AbortController | null>(null);

  const price = TOOL_SCHEDULE.find((t) => t.key === "visibility_scan")!.parts[0]!.credits;
  const engines = TOOLS_ENGINE_ORDER.slice(0, entNumber(ents.data, "tools.engine_set") ?? 0);
  const available = wallet.data?.available ?? null;
  const daily = (wallet.data as { daily_lookups?: DailyLookups | null } | undefined)?.daily_lookups ?? null;
  const short = available !== null && available < price;

  const run = async () => {
    setBusy(true);
    setRows([]);
    setAgg(null);
    setProblem(null);
    setDone(null);
    setStartedAt(new Date().toISOString());
    abort.current = new AbortController();
    let runId: string | null = null;
    const r = await streamTool(
      "visibility-scan",
      { brand_name: brand.trim(), url: url.trim() || null, query_text: query.trim() },
      price,
      (e) => {
        if (e.event === "scan.engine_result") setRows((x) => [...x, e.data as ScanEngineResult]);
        if (e.event === "scan.completed") {
          const d = e.data as { tool_run_id: string; aggregate?: ScanAggregate };
          runId = d.tool_run_id;
          if (d.aggregate) setAgg(d.aggregate);
        }
      },
      abort.current.signal,
    ).catch(() => ({ ok: false as const, status: 0, problem: { code: "degraded", message: "The scan was interrupted.", request_id: "" } as Problem }));
    if (!r.ok) setProblem(r.problem);
    if (runId) {
      const stored = await getToolRun(runId);
      if (stored.ok) setDone(stored.data);
    }
    if (ws) {
      qc.invalidateQueries({ queryKey: qk.wallet(ws) });
      qc.invalidateQueries({ queryKey: qk.toolRuns(ws) });
    }
    setBusy(false);
  };

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-4 px-6 py-6">
      <ToolHeader title="Visibility Scan" question="How does AI answer about my brand, right now?" />
      <form
        className="space-y-3 rounded-lg border border-line bg-surface p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) void run();
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-[13px]">
            <span className="mb-1 block text-fg-2">Brand or product</span>
            <input value={brand} onChange={(e) => setBrand(e.target.value)} required maxLength={120} placeholder="Stripe Billing" className={input} />
          </label>
          <label className="block text-[13px]">
            <span className="mb-1 block text-fg-2">URL (optional)</span>
            <input value={url} onChange={(e) => setUrl(e.target.value)} type="url" placeholder="https://stripe.com/billing" className={input} />
          </label>
        </div>
        <label className="block text-[13px]">
          <span className="mb-1 block text-fg-2">Conversational query</span>
          <input value={query} onChange={(e) => setQuery(e.target.value)} required maxLength={300} placeholder="best subscription billing engine for SaaS" className={input} />
        </label>
        <p className="text-[12px] text-fg-2">
          Engines: {engines.map((e) => engineLabel(e)).join(" · ")} <span className="text-muted">(your plan&apos;s set — there is no picker)</span>
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="primary" disabled={busy || short || !brand.trim() || !query.trim()}>
            <Icon name="play" size={13} /> {busy ? "Scanning…" : `Run Visibility Scan — ${priceLabel(price)}`}
          </Button>
          <span className="text-[12px] text-muted">
            {available !== null && `${fmtInt(available)} available this cycle`}
            {daily && ` · today ${daily.used} of ${daily.limit} scans (shared by every capture-backed tool)`} · scheduled tracking: unaffected
          </span>
        </div>
        {short && (
          <p className="text-[12px] text-critical">
            Short by {fmtInt(price - (available ?? 0))} credits.{" "}
            <Link href="/settings/billing" className="font-medium text-primary-ink hover:underline">
              Buy a credit pack
            </Link>{" "}
            — scheduled tracking is unaffected.
          </p>
        )}
      </form>

      {problem && <Refusal problem={problem} tz={tz} />}

      {done ? (
        <RunResult run={done} tz={tz} />
      ) : (
        (busy || rows.length > 0) && (
          <section aria-live="polite" className="space-y-3 rounded-lg border border-line bg-surface p-4">
            <header className="flex items-center gap-2 text-[13px]">
              <span className="font-semibold text-fg">Result</span>
              <span className="text-muted">
                {rows.length} of {engines.length} engines
              </span>
              <span className="ml-auto">
                <NotTracked />
              </span>
            </header>
            {agg && <Aggregate a={agg} />}
            <ul className="divide-y divide-line rounded-md border border-line">
              {rows.map((r) => (
                <EngineRow key={r.engine} r={r} at={startedAt} />
              ))}
              {engines
                .filter((e) => !rows.some((r) => r.engine === e))
                .map((e) => (
                  <li key={e} className="flex items-center gap-3 px-3 py-2 text-[13px] text-muted">
                    <span className="w-28 font-medium text-fg-2">{engineLabel(e)}</span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-1.5 animate-pulse rounded-full bg-primary" /> asking…
                    </span>
                  </li>
                ))}
            </ul>
          </section>
        )
      )}
      {done === null && !busy && rows.length === 0 && !problem && <p className="text-[12px] text-muted">One sample per engine. Results are saved to your history and reopening them is free.</p>}
    </div>
  );
}
