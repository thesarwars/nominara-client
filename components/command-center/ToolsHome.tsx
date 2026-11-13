"use client";

import { DemoDataBadge } from "@/components/ui/DemoDataBadge";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { unwrap } from "@/lib/api/errors";
import { listToolRuns, pinToolRun } from "@/lib/api/tools";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { fmtDate, fmtDateTime, fmtInt, fmtPct } from "@/lib/format";
import { PLAN_NAME, planValue } from "@/lib/plans/snapshot";
import { priceLabel, TOOL_SCHEDULE } from "@/lib/credits/schedule";
import { qk } from "@/lib/query/keys";
import { useWalletSink, useWorkspaceTimezone } from "@/lib/session";
import { useShell } from "@/components/shell/useShell";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { Select } from "@/components/ui/Select";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/States";
import { ToolsStrip } from "./ToolsStrip";
import { useToolCatalog } from "./useToolCatalog";

/**
 * /tools — the launcher and the shared history timeline. On a zero-project plan this IS the home
 * route, with one panel explaining what a paid plan unlocks (FR-DASH-07) — no empty grid.
 */
export function ToolsHome() {
  const { ws, wallet, ents, zeroProjectTier } = useShell();
  const workspaceTz = useWorkspaceTimezone();
  const catalog = useToolCatalog(ws);
  const sink = useWalletSink(ws);
  const qc = useQueryClient();
  const [toolKey, setToolKey] = useState("");
  const [brand, setBrand] = useState("");
  const [pinned, setPinned] = useState(false);
  const f = { tool_key: toolKey || undefined, brand: brand.trim() || undefined, pinned };
  const runs = useQuery({ queryKey: qk.toolRuns(ws ?? "", f), queryFn: async () => unwrap(await listToolRuns(f), sink), enabled: !!ws, placeholderData: (p) => p });
  const pin = useMutation({ mutationFn: async (v: { id: string; pinned: boolean }) => unwrap(await pinToolRun(v.id, v.pinned)), onSuccess: () => qc.invalidateQueries({ queryKey: qk.toolRuns(ws ?? "") }) });
  const starterProjects = planValue("starter", "projects.max");
  const starterPrice = planValue("starter", "price.monthly_usd");

  return (
    <div className="mx-auto w-full max-w-page space-y-4 px-6 py-6">
      <div className="flex items-center gap-2">
        <h1 className="text-xl font-semibold tracking-tight text-fg">Tools</h1>
        <DemoDataBadge data={runs.data} listed={["GET", "/v1/tools/runs"]} />
      </div>
      <ToolsStrip variant="launcher" available={wallet.data?.available ?? null} ents={ents.data} catalog={catalog} />
      <div className={zeroProjectTier ? "grid gap-4 lg:grid-cols-[1fr_360px]" : "grid gap-4"}>
        <Card title="History" subtitle="Every tool run you’ve made, in one timeline. Reopening one is always free." icon="calendar">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Select value={toolKey} onChange={(e) => setToolKey(e.target.value)} aria-label="Tool">
              <option value="">All tools</option>
              {TOOL_SCHEDULE.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.name}
                </option>
              ))}
            </Select>
            <input value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Search by brand" aria-label="Search by brand" className="h-8 min-w-40 flex-1 rounded-md border border-line-input bg-surface px-2.5 text-ui focus:border-primary focus:outline-none" />
            <label className="flex items-center gap-1.5 text-ui text-fg-2">
              <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} className="size-4 accent-[var(--n-primary)]" /> Pinned
            </label>
          </div>
          {runs.isLoading ? (
            <Skeleton className="h-32 w-full" />
          ) : runs.isError ? (
            <ErrorState message={runs.error.message} onRetry={() => runs.refetch()} />
          ) : (runs.data ?? []).length === 0 ? (
            <EmptyState title={toolKey || brand || pinned ? "Nothing matches" : "No tool runs yet"} body={toolKey || brand || pinned ? "Clear the filters to see every run." : "Run a Visibility Scan to see how AI answers about any brand."} />
          ) : (
            <ul className="divide-y divide-line">
              {runs.data!.map((r) =>
                r.expired ? (
                  <li key={r.tool_run_id} className="space-y-0.5 py-2.5 text-ui">
                    <p className="truncate text-fg">{r.title}</p>
                    <p className="text-xs/inherit text-fg-2">
                      <span className="font-medium">Result removed</span> {fmtDate(r.expired.removed_at, workspaceTz)} — {r.expired.summary}
                    </p>
                    <p className="tnum text-xs/inherit text-muted">
                      {fmtDateTime(r.created_at, workspaceTz)} · {priceLabel(r.credits_charged)}
                      {r.headline?.sov_estimate != null && ` · share of voice ≈ ${fmtPct(r.headline.sov_estimate, 1)}`}
                      {r.headline?.citation_count != null && ` · ${fmtInt(r.headline.citation_count)} citations`}
                      {r.headline?.aux_score != null && ` · AUX ${Math.round(r.headline.aux_score)}`}
                    </p>
                  </li>
                ) : (
                  <li key={r.tool_run_id} className="flex items-center justify-between gap-3 py-2.5 text-ui">
                    <div className="min-w-0">
                      <p className="truncate text-fg">{r.title}</p>
                      <p className="text-xs/inherit text-muted">
                        {fmtDateTime(r.created_at, workspaceTz)} · {priceLabel(r.credits_charged)} · <span className="italic">{METRIC_COPY.tools_not_tracked}</span>
                      </p>
                    </div>
                    <span className="flex shrink-0 items-center gap-2">
                      <button type="button" onClick={() => pin.mutate({ id: r.tool_run_id, pinned: !r.pinned })} aria-label={r.pinned ? "Unpin" : "Pin"} aria-pressed={r.pinned} className={`grid size-7 place-items-center rounded-md hover:bg-surface-2 ${r.pinned ? "text-primary" : "text-muted"}`}>
                        <Icon name="pin" size={13} />
                      </button>
                      <Link href={`/tools/runs/${r.tool_run_id}`} className="text-xs/inherit font-medium text-primary-ink hover:underline">
                        Open — free
                      </Link>
                    </span>
                  </li>
                ),
              )}
            </ul>
          )}
        </Card>
        {zeroProjectTier && (
          <Card title="Track a brand over time" subtitle={`What the ${PLAN_NAME.starter} plan adds`} icon="chart">
            <ul className="space-y-2 text-ui text-fg-2">
              <li className="flex gap-2">
                <Icon name="check" size={14} className="mt-0.5 text-ok" />
                {starterProjects} tracked project with scheduled scans, included at 0 credits
              </li>
              <li className="flex gap-2">
                <Icon name="check" size={14} className="mt-0.5 text-ok" />
                Visibility Score per engine, Growth Map and action plan
              </li>
              <li className="flex gap-2">
                <Icon name="check" size={14} className="mt-0.5 text-ok" />
                {fmtInt(Number(planValue("starter", "credits.included_per_cycle")))} credits per cycle
              </li>
            </ul>
            <Link href="/settings/plan" className="mt-4 inline-block">
              <Button variant="primary">See plans{typeof starterPrice === "number" ? ` — from $${starterPrice}/mo` : ""}</Button>
            </Link>
          </Card>
        )}
      </div>
    </div>
  );
}
