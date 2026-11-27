"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import type { CompareRunsResult } from "@/lib/api/contract";
import { ApiError, unwrap } from "@/lib/api/errors";
import { comparableRuns, compareRuns, listToolRuns } from "@/lib/api/tools";
import { priceLabel, TOOL_SCHEDULE } from "@/lib/credits/schedule";
import { engineLabel } from "@/lib/engines";
import { fmtDate, fmtDateTime, fmtPct, fmtSigned } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { useShell } from "@/components/shell/useShell";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";
import { NotTracked, ToolHeader } from "./shared";
import { useRunCreatedAt } from "./useRunCreatedAt";
import { useWorkspaceTimezone } from "@/lib/session";

type Engine = NonNullable<CompareRunsResult["scan"]>["engines"][number];
type Finding = { rule_code: string; title: string; severity: string };
type Tool = "visibility_scan" | "aux_audit";

const TOOLS: Tool[] = ["visibility_scan", "aux_audit"];
const DASH = "—";

/** An absent figure is a dash, never a zero. */
const show = <T,>(v: T | null, f: (x: T) => string) => (v === null ? DASH : f(v));
const delta = (d: number | null | undefined, f: (x: number) => string) => (d === null || d === undefined || d === 0 ? null : <span className="text-muted"> ({f(d)})</span>);
const findings = (list: Finding[]) => list.map((f) => f.title || f.rule_code).join(", ") || "none";

const pair = <T,>(v: [T, T], f: (x: T) => string, d?: React.ReactNode) => (
  <span className="tnum">
    {f(v[0])} → <span className={cx(v[0] !== v[1] && "font-semibold text-fg")}>{f(v[1])}</span>
    {d}
  </span>
);

/** The server's refusal names its reason as a `reason_code: ` prefix; the sentence after it is what the operator reads. */
const refusal = (e: unknown) => (e instanceof ApiError ? e.message.replace(/^[a-z_]+: /, "") : "The comparison could not be run.");

function EngineCard({ e }: { e: Engine }) {
  const both = e.presence === "both";
  const one = e.base ?? e.compare;
  return (
    <div className="rounded-md border border-line p-3">
      <div className="mb-1 flex items-center gap-2">
        <p className="font-medium text-fg">{engineLabel(e.engine)}</p>
        {!both && (
          <span className="inline-flex items-center gap-1 rounded-sm border border-line bg-surface-2 px-1.5 py-0.5 text-2xs font-medium text-fg-2">
            <Icon name={e.presence === "added" ? "plus" : "x"} size={11} /> {e.presence === "added" ? "Added in the later run" : "Removed in the later run"}
          </span>
        )}
      </div>
      {both && e.base && e.compare ? (
        <div className="grid gap-x-6 gap-y-1 text-xs/inherit text-fg-2 sm:grid-cols-5">
          <span>Present {pair([e.base.brand_present, e.compare.brand_present], (v) => (v ? "yes" : "no"))}</span>
          <span>Rank {pair([e.base.rank_position, e.compare.rank_position], (v) => show(v, (n) => `#${n}`))}</span>
          <span>SoV {pair([e.base.sov, e.compare.sov], (v) => `≈ ${fmtPct(v)}`, delta(e.delta?.sov, (d) => `${fmtSigned(d * 100, 0)} pts`))}</span>
          <span>Sentiment {pair([e.base.sentiment_label, e.compare.sentiment_label], (v) => v)}</span>
          <span>Citations {pair([e.base.citation_count, e.compare.citation_count], String, delta(e.delta?.citation_count, (d) => fmtSigned(d, 0)))}</span>
        </div>
      ) : (
        one && (
          <div className="grid gap-x-6 gap-y-1 text-xs/inherit text-fg-2 sm:grid-cols-5">
            <span>Present <span className="tnum">{one.brand_present ? "yes" : "no"}</span></span>
            <span>Rank <span className="tnum">{show(one.rank_position, (n) => `#${n}`)}</span></span>
            <span>SoV <span className="tnum">≈ {fmtPct(one.sov)}</span></span>
            <span>Sentiment <span className="tnum">{one.sentiment_label}</span></span>
            <span>Citations <span className="tnum">{one.citation_count}</span></span>
          </div>
        )
      )}
      {!both && <p className="mt-1 text-xs/inherit text-muted">Only one of the two runs has this engine, so there is no change to show: a missing engine is not a score of nothing.</p>}
      {e.excerpt_diff && (
        <p className="mt-2 leading-relaxed">
          {e.excerpt_diff.map((w, i) => (
            <span key={i} className={cx(w.op === "insert" && "rounded-sm bg-ok-bg text-ok", w.op === "delete" && "rounded-sm bg-critical-bg text-critical line-through")}>
              {w.text}{" "}
            </span>
          ))}
          {e.excerpt_diff_truncated && <span className="text-xs/inherit text-muted">The excerpt was too long to compare in full; this covers its first words.</span>}
        </p>
      )}
    </div>
  );
}

/** The comparison a pair produced: shared by the Compare Runs screen and by a stored Compare Runs row reopened from the timeline. */
export function CompareResultView({ result, tz }: { result: CompareRunsResult; tz: string }) {
  return (
    <section className="space-y-3 rounded-xl border border-line bg-surface p-5 text-ui">
      <div className="flex flex-wrap items-center gap-2">
        <NotTracked />
        <p className="text-fg-2">{result.statement}</p>
      </div>
      {result.reopened && <p className="text-fg-2">Re-opened the stored comparison — free, and nothing was run again.</p>}
      <p className="text-fg-2">
        {fmtDateTime(result.base.created_at, tz)} → {fmtDateTime(result.compare.created_at, tz)}. The older run is kept until {fmtDate(result.base.expires_at, tz)} on your plan.
      </p>
      {result.scan?.engines.map((e) => <EngineCard key={e.engine} e={e} />)}
      {result.audit && (
        <div className="space-y-1">
          <p>
            AUX {pair([result.audit.score.base, result.audit.score.compare], (v) => show(v, (n) => String(Math.round(n))), delta(result.audit.score.delta, (d) => fmtSigned(d, 0)))}
          </p>
          <p className="text-ok">Resolved: {findings(result.audit.resolved)}</p>
          <p className="text-critical">New: {findings(result.audit.new)}</p>
          <p className="text-warn">
            Regressed: {result.audit.regressed.map((f) => `${f.title || f.rule_code} (${f.base_severity} → ${f.severity})`).join(", ") || "none"}
          </p>
          {(result.audit.undetermined.possibly_resolved.length > 0 || result.audit.undetermined.possibly_new.length > 0) && (
            <div className="rounded-md bg-surface-2 px-3 py-2 text-xs/inherit text-fg-2">
              <p>Possibly resolved: {findings(result.audit.undetermined.possibly_resolved)}</p>
              <p>Possibly new: {findings(result.audit.undetermined.possibly_new)}</p>
              <p className="text-muted">
                Some findings were omitted from a stored result (earlier run {result.audit.findings_omitted.base}, later run {result.audit.findings_omitted.compare}), so a finding missing from one side may have been cut rather than fixed.
              </p>
            </div>
          )}
        </div>
      )}
      <p className="text-2xs text-muted">{result.did_not_check} {result.not_tracked_note} Read from the two stored snapshots only — nothing was captured and nothing was charged.</p>
    </section>
  );
}

/** Compare Runs — /tools/compare-runs (FR-TL-05a…d). Two stored snapshots, free, and no path to a capture. */
export function CompareRuns() {
  const search = useSearchParams();
  const qc = useQueryClient();
  const { ws } = useShell();
  const tz = useWorkspaceTimezone();
  const asked = search.get("tool");
  const [tool, setTool] = useState<Tool>(TOOLS.find((t) => t === asked) ?? "visibility_scan");
  const runs = useQuery({ queryKey: qk.toolRuns(ws ?? "", { tool_key: tool }), queryFn: async () => unwrap(await listToolRuns({ tool_key: tool })), enabled: !!ws });
  const [a, setA] = useState(search.get("a") ?? "");
  const [b, setB] = useState(search.get("b") ?? "");
  const comparable = useQuery({ queryKey: qk.toolRuns(ws ?? "", { comparable: a }), queryFn: async () => unwrap(await comparableRuns(a)), enabled: !!ws && !!a });
  const finished = useMemo(() => (runs.data ?? []).filter((r) => (r.status === "completed" || r.status === "partial") && !r.expired), [runs.data]);
  const listed = new Map([...finished.map((r) => [r.tool_run_id, r.created_at] as const), ...(comparable.data?.comparable ?? []).map((r) => [r.id, r.created_at] as const)]);
  // The first run can sit outside the one page the list read; its own date is then read by id, so the earlier run is always the base.
  const created = new Map(listed);
  const firstAt = useRunCreatedAt(a, listed.get(a));
  if (a && firstAt) created.set(a, firstAt);
  const ordered = !!a && !!b && created.has(a) && created.has(b);
  const diff = useMutation({
    mutationFn: async () => {
      const [base, other] = [a, b].sort((x, y) => Date.parse(created.get(x)!) - Date.parse(created.get(y)!));
      return unwrap(await compareRuns(base!, other!));
    },
    // The comparison is a run on the timeline; the command bar's index follows the list.
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.toolRuns(ws ?? "") }),
  });
  const price = TOOL_SCHEDULE.find((t) => t.key === tool)!;
  const none = !runs.isLoading && !runs.isError && (finished.length < 2 || (!!a && comparable.isSuccess && comparable.data.comparable.length === 0));
  const result = diff.data;

  return (
    <div className="mx-auto w-full max-w-page space-y-4 px-6 py-6">
      <ToolHeader title="Compare Runs" question="What changed between two saved results?" />
      <section className="space-y-3 rounded-xl border border-line bg-surface p-5 text-ui">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="mb-1 block font-medium text-fg-2">Tool</span>
            <Select value={tool} onChange={(e) => {
                setTool(e.target.value as Tool);
                setA("");
                setB("");
                diff.reset();
              }}>
              <option value="visibility_scan">Visibility Scan</option>
              <option value="aux_audit">AUX Audit</option>
            </Select>
          </label>
          {finished.length >= 2 && (
            <>
              <label className="block min-w-56 flex-1">
                <span className="mb-1 block font-medium text-fg-2">First run</span>
                <Select value={a} onChange={(e) => {
                    setA(e.target.value);
                    setB("");
                    diff.reset();
                  }} className="w-full">
                  <option value="">Choose…</option>
                  {finished.map((r) => (
                    <option key={r.tool_run_id} value={r.tool_run_id}>
                      {r.title} · {fmtDate(r.created_at, tz)}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="block min-w-56 flex-1">
                <span className="mb-1 block font-medium text-fg-2">Second run (same input)</span>
                <Select value={b} onChange={(e) => {
                    setB(e.target.value);
                    diff.reset();
                  }} className="w-full" disabled={!a || !comparable.isSuccess}>
                  <option value="">{a && comparable.isLoading ? "Loading…" : "Choose…"}</option>
                  {(comparable.data?.comparable ?? []).map((r) => (
                    <option key={r.id} value={r.id}>
                      {fmtDateTime(r.created_at, tz)}
                    </option>
                  ))}
                </Select>
              </label>
              {!none && (
                <Button variant="primary" onClick={() => diff.mutate()} disabled={!ordered || diff.isPending}>
                  Compare — free
                </Button>
              )}
            </>
          )}
        </div>
        {runs.isLoading && <Skeleton className="h-9 w-full" />}
        {runs.isError && <ErrorState message={runs.error.message} onRetry={() => runs.refetch()} />}
        {comparable.isError && <ErrorState message={comparable.error.message} onRetry={() => comparable.refetch()} />}
        {none && (
          <p className="text-fg-2">
            You need two saved results of the same {tool === "visibility_scan" ? "scan" : "audit"} to compare, and there is not one pair yet.{" "}
            <Link href={price.href} className="font-medium text-primary-ink hover:underline">
              Run it again — {price.parts.map((p) => priceLabel(p.credits)).join(" or ")}
            </Link>{" "}
            at its normal price, then compare — comparing itself is free.
          </p>
        )}
        {diff.isError && (
          <p role="alert" className="flex items-start gap-1.5 rounded-md bg-critical-bg px-3 py-2 text-critical">
            <Icon name="alert" size={14} className="mt-0.5 shrink-0" /> <span>Not compared: {refusal(diff.error)}</span>
          </p>
        )}
      </section>

      {result && <CompareResultView result={result} tz={tz} />}
    </div>
  );
}
