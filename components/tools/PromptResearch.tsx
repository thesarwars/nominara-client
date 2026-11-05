"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import type { Problem } from "@/lib/api/contract";
import type { ToolRunDetail } from "@/lib/api/pending";
import { ApiError, unwrap } from "@/lib/api/errors";
import { discoverPrompts, getToolRun, keepPrompts } from "@/lib/api/tools";
import { priceLabel, TOOL_SCHEDULE } from "@/lib/credits/schedule";
import { engineLabel, TOOLS_ENGINE_ORDER } from "@/lib/engines";
import { fmtInt } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { entNumber, useWalletSink, useWorkspaceTimezone } from "@/lib/session";
import { streamTool } from "@/lib/tools/sse";
import { useShell } from "@/components/shell/useShell";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { RunResult } from "./RunResult";
import { Refusal, ToolHeader } from "./shared";

const MAX_RUN = 10;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const input = "h-9 w-full rounded-md border border-line bg-surface px-3 text-ui text-fg focus:border-primary focus:outline-none";

/** Prompt Research — /tools/prompt-research (FR-TL-01a…h): Discover writes the questions, Run asks them. */
export function PromptResearch() {
  const qc = useQueryClient();
  const { ws, ents, wallet, projects } = useShell();
  const sink = useWalletSink(ws);
  const tz = useWorkspaceTimezone();
  const [topic, setTopic] = useState("");
  const [brand, setBrand] = useState("");
  const [disc, setDisc] = useState<ToolRunDetail | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<ToolRunDetail | null>(null);

  const keepRate = entNumber(ents.data, "prompts.credits_per_generated") ?? 1;
  const answerRate = TOOL_SCHEDULE.find((t) => t.key === "prompt_research")!.parts[1]!.credits;
  const engines = TOOLS_ENGINE_ORDER.slice(0, entNumber(ents.data, "tools.engine_set") ?? 0);
  const candidates = disc?.result.tool_key === "prompt_research" && disc.result.mode === "discover" ? disc.result.candidates : [];
  const toKeep = candidates.filter((c) => picked.includes(c.id) && !c.kept);
  const keepCost = toKeep.length * keepRate;
  const runCost = picked.length * engines.length * answerRate;
  const available = wallet.data?.available ?? null;
  const owned = projects.data?.[0];

  const discover = useMutation({
    mutationFn: async () => unwrap(await discoverPrompts(topic.trim(), brand.trim() || null)),
    onSuccess: (d) => {
      setDisc(d);
      setPicked([]);
      setResult(null);
      if (ws) qc.invalidateQueries({ queryKey: qk.toolRuns(ws) });
    },
  });
  const keep = useMutation({
    mutationFn: async () => unwrap(await keepPrompts(disc!.tool_run_id, toKeep.map((c) => c.id), keepCost), sink),
    onSuccess: (d) => {
      setDisc(d);
      setProblem(null);
    },
    onError: (e: Error) => setProblem(e instanceof ApiError ? e.problem : { code: "internal_error", message: e.message, request_id: "" }),
  });

  const run = async () => {
    setRunning(true);
    setProblem(null);
    setResult(null);
    setProgress(0);
    let id: string | null = null;
    const texts = candidates.filter((c) => picked.includes(c.id)).map((c) => c.text);
    const r = await streamTool("prompt-research-run", { prompt_texts: texts }, runCost, (e) => {
      if (e.event === "scan.engine_result") setProgress((p) => p + 1);
      if (e.event === "scan.completed") id = (e.data as { tool_run_id: string }).tool_run_id;
    });
    if (!r.ok) setProblem(r.problem);
    if (id) {
      const stored = await getToolRun(id);
      if (stored.ok) setResult(stored.data);
    }
    if (ws) {
      qc.invalidateQueries({ queryKey: qk.wallet(ws) });
      qc.invalidateQueries({ queryKey: qk.toolRuns(ws) });
    }
    setRunning(false);
  };

  const toggle = (id: string) => setPicked((x) => (x.includes(id) ? x.filter((y) => y !== id) : x.length >= MAX_RUN ? x : [...x, id]));
  const exportKept = () => {
    const text = candidates.filter((c) => c.kept).map((c) => c.text).join("\n");
    const a = document.createElement("a");
    a.href = `data:text/plain;charset=utf-8,${encodeURIComponent(text)}`;
    a.download = "prompts.txt";
    a.click();
  };

  return (
    <div className="mx-auto w-full max-w-tool space-y-4 px-6 py-6">
      <ToolHeader title="Prompt Research" question="Which questions matter, and who wins them?" />
      <form
        className="grid gap-3 rounded-lg border border-line bg-surface p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          discover.mutate();
        }}
      >
        <label className="block text-ui">
          <span className="mb-1 block text-fg-2">Brand or topic</span>
          <input value={topic} onChange={(e) => setTopic(e.target.value)} required maxLength={120} placeholder="help desk software" className={input} />
        </label>
        <label className="block text-ui">
          <span className="mb-1 block text-fg-2">Your brand (optional)</span>
          <input value={brand} onChange={(e) => setBrand(e.target.value)} maxLength={120} className={input} />
        </label>
        <Button type="submit" variant="primary" disabled={discover.isPending || !topic.trim()}>
          Discover 15 prompts — free
        </Button>
      </form>

      {candidates.length > 0 && (
        <section className="space-y-3 rounded-lg border border-line bg-surface p-4">
          <header className="flex flex-wrap items-center gap-2">
            <h2 className="text-ui font-semibold text-fg">Candidates</h2>
            <span className="text-xs/inherit text-muted">Generated from buyer-intent patterns — not estimated search volume. Discarding is free.</span>
          </header>
          <ul className="divide-y divide-line rounded-md border border-line">
            {candidates.map((c) => {
              const on = picked.includes(c.id);
              const blocked = !on && picked.length >= MAX_RUN;
              return (
                <li key={c.id} className="flex items-center gap-3 px-3 py-2 text-ui">
                  <input type="checkbox" id={`c-${c.id}`} checked={on} disabled={blocked} aria-describedby={blocked ? "pr-cap" : undefined} onChange={() => toggle(c.id)} className="size-4 accent-[var(--n-primary)]" />
                  <label htmlFor={`c-${c.id}`} className="min-w-0 flex-1 text-fg">
                    {c.text}
                  </label>
                  <span className="text-2xs text-muted">{c.archetype.replace(/_/g, " ")}</span>
                  {c.kept && (
                    <span className="inline-flex items-center gap-1 text-xs/inherit text-ok">
                      <Icon name="check" size={12} /> kept
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          {picked.length >= MAX_RUN && <p id="pr-cap" className="text-xs/inherit text-warn">Up to {MAX_RUN} prompts per run — clear one to pick another.</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => keep.mutate()} disabled={!toKeep.length || keep.isPending || (available !== null && available < keepCost)}>
              Keep{toKeep.length ? ` ${toKeep.length}` : ""} — {priceLabel(keepCost)}
            </Button>
            <Button variant="primary" onClick={() => void run()} disabled={!picked.length || running || (available !== null && available < runCost)}>
              <Icon name="play" size={13} /> {running ? `Asking… ${progress}/${picked.length}` : picked.length ? `Run ${picked.length} on ${engines.length} engines — ${priceLabel(runCost)}` : `Run on ${engines.length} engines — pick prompts first`}
            </Button>
            {candidates.some((c) => c.kept) && (
              <Button variant="ghost" onClick={exportKept}>
                <Icon name="download" size={13} /> Export kept prompts
              </Button>
            )}
            <span className="text-xs/inherit text-muted">{available !== null ? `${fmtInt(available)} available` : ""}</span>
          </div>
          <div className="space-y-0.5 text-xs/inherit text-fg-2">
            <p>
              Keep: {plural(toKeep.length, "prompt")} × {plural(keepRate, "credit")} = {priceLabel(keepCost)}
            </p>
            {picked.length > 0 && (
              <p>
                Run: {plural(picked.length, "prompt")} × {plural(engines.length, "engine")} × {plural(answerRate, "credit")} = {priceLabel(runCost)}
              </p>
            )}
            <p className="text-muted">Engines: {engines.map((e) => engineLabel(e)).join(", ")}. Discovering and discarding are free; a prompt you already kept is never charged again.</p>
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
      {result && <RunResult run={result} tz={tz} />}
      {disc && !result && candidates.some((c) => c.kept) && <RunResult run={disc} tz={tz} />}
    </div>
  );
}
