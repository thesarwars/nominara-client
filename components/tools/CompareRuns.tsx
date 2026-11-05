"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import type { ToolRun } from "@/lib/api/pending";
import { unwrap } from "@/lib/api/errors";
import { compareRuns, listToolRuns } from "@/lib/api/tools";
import { priceLabel, TOOL_SCHEDULE } from "@/lib/credits/schedule";
import { engineLabel } from "@/lib/engines";
import { fmtDate, fmtDateTime, fmtPct } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { useShell } from "@/components/shell/useShell";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { cx } from "@/components/ui/cx";
import { ToolHeader } from "./shared";
import { useWorkspaceTimezone } from "@/lib/session";

const pair = <T,>(v: [T, T], f: (x: T) => string) => (
  <span className="tnum">
    {f(v[0])} → <span className={cx(v[0] !== v[1] && "font-semibold text-fg")}>{f(v[1])}</span>
  </span>
);

/** Compare Runs — /tools/compare-runs (FR-TL-05a…d). Two stored snapshots, two reads, no capture path. */
export function CompareRuns() {
  const search = useSearchParams();
  const { ws } = useShell();
  const tz = useWorkspaceTimezone();
  const [tool, setTool] = useState<"visibility_scan" | "aux_audit">((search.get("tool") as "aux_audit") ?? "visibility_scan");
  const runs = useQuery({ queryKey: qk.toolRuns(ws ?? "", { tool_key: tool }), queryFn: async () => unwrap(await listToolRuns({ tool_key: tool })), enabled: !!ws });
  const groups = useMemo(() => {
    const m = new Map<string, ToolRun[]>();
    for (const r of runs.data ?? []) if (r.input_key) m.set(r.input_key, [...(m.get(r.input_key) ?? []), r]);
    return [...m.entries()];
  }, [runs.data]);
  const [a, setA] = useState(search.get("a") ?? "");
  const [b, setB] = useState(search.get("b") ?? "");
  const diff = useMutation({ mutationFn: async () => unwrap(await compareRuns(a, b)) });
  const comparable = groups.filter(([, list]) => list.length >= 2);
  const scanPrice = TOOL_SCHEDULE.find((t) => t.key === tool)!;

  return (
    <div className="mx-auto w-full max-w-tool space-y-4 px-6 py-6">
      <ToolHeader title="Compare Runs" question="What changed between two saved results?" />
      <section className="space-y-3 rounded-lg border border-line bg-surface p-4 text-ui">
        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="mb-1 block text-fg-2">Tool</span>
            <Select value={tool} onChange={(e) => {
                setTool(e.target.value as typeof tool);
                setA("");
                setB("");
              }}>
              <option value="visibility_scan">Visibility Scan</option>
              <option value="aux_audit">AUX Audit</option>
            </Select>
          </label>
          {comparable.length > 0 && (
            <>
              <label className="block min-w-56 flex-1">
                <span className="mb-1 block text-fg-2">First run</span>
                <Select value={a} onChange={(e) => {
                    setA(e.target.value);
                    setB("");
                  }} className="w-full">
                  <option value="">Choose…</option>
                  {comparable.flatMap(([, list]) =>
                    list.map((r) => (
                      <option key={r.tool_run_id} value={r.tool_run_id}>
                        {r.title} · {fmtDate(r.created_at, tz)}
                      </option>
                    )),
                  )}
                </Select>
              </label>
              <label className="block min-w-56 flex-1">
                <span className="mb-1 block text-fg-2">Second run (same input)</span>
                <Select value={b} onChange={(e) => setB(e.target.value)} className="w-full" disabled={!a}>
                  <option value="">Choose…</option>
                  {(comparable.find(([, list]) => list.some((r) => r.tool_run_id === a))?.[1] ?? [])
                    .filter((r) => r.tool_run_id !== a)
                    .map((r) => (
                      <option key={r.tool_run_id} value={r.tool_run_id}>
                        {fmtDateTime(r.created_at, tz)}
                      </option>
                    ))}
                </Select>
              </label>
              <Button variant="primary" onClick={() => diff.mutate()} disabled={!a || !b || diff.isPending}>
                Compare — free
              </Button>
            </>
          )}
        </div>
        {!runs.isLoading && comparable.length === 0 && (
          <p className="text-fg-2">
            You need two saved results of the same {tool === "visibility_scan" ? "scan" : "audit"} to compare, and there is not one pair yet.{" "}
            <Link href={scanPrice.href} className="font-medium text-primary-ink hover:underline">
              Run it again — {scanPrice.parts.map((p) => priceLabel(p.credits)).join(" or ")}
            </Link>{" "}
            at its normal price, then compare — comparing itself is free.
          </p>
        )}
      </section>

      {diff.data && (
        <section className="space-y-3 rounded-lg border border-line bg-surface p-4 text-ui">
          <p className="text-fg-2">
            {fmtDateTime(diff.data.older.created_at, tz)} → {fmtDateTime(diff.data.newer.created_at, tz)}. The older run is kept until {fmtDate(diff.data.older.expires_at, tz)} on your plan.
          </p>
          {diff.data.scan?.map((e) => (
            <div key={e.engine} className="rounded-md border border-line p-3">
              <p className="mb-1 font-medium text-fg">{engineLabel(e.engine)}</p>
              <div className="grid gap-x-6 gap-y-1 text-xs/inherit text-fg-2 sm:grid-cols-4">
                <span>Present {pair(e.presence, (v) => (v === null ? "—" : v ? "yes" : "no"))}</span>
                <span>Rank {pair(e.rank, (v) => (v === null ? "—" : `#${v}`))}</span>
                <span>SoV {pair(e.sov, (v) => (v === null ? "—" : `≈ ${fmtPct(v)}`))}</span>
                <span>Sentiment {pair(e.sentiment, (v) => v ?? "—")}</span>
              </div>
              {(e.citations_gained.length > 0 || e.citations_lost.length > 0) && (
                <p className="mt-1 text-xs/inherit">
                  {e.citations_gained.length > 0 && <span className="text-ok">+ {e.citations_gained.join(", ")} </span>}
                  {e.citations_lost.length > 0 && <span className="text-critical">− {e.citations_lost.join(", ")}</span>}
                </p>
              )}
              <p className="mt-2 leading-relaxed">
                {e.excerpt_diff.map((w, i) => (
                  <span key={i} className={cx(w.op === "add" && "rounded-sm bg-ok-bg text-ok", w.op === "del" && "rounded-sm bg-critical-bg text-critical line-through")}>
                    {w.text}{" "}
                  </span>
                ))}
              </p>
            </div>
          ))}
          {diff.data.audit && (
            <div className="space-y-1">
              <p>AUX {pair(diff.data.audit.score, (v) => (v === null ? "—" : String(Math.round(v))))}</p>
              <p className="text-ok">Resolved: {diff.data.audit.resolved.join(", ") || "none"}</p>
              <p className="text-critical">New: {diff.data.audit.new.join(", ") || "none"}</p>
              <p className="text-warn">Regressed: {diff.data.audit.regressed.join(", ") || "none"}</p>
            </div>
          )}
          <p className="text-2xs text-muted">Read from the two stored snapshots only — nothing was captured and nothing was charged.</p>
        </section>
      )}
    </div>
  );
}
