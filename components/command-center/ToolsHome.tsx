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
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <p className="font-mono text-2xs tracking-widest text-muted uppercase">Tools · one-off checks</p>
          <div className="flex items-center gap-2">
            <h1 className="text-3xl leading-tight font-semibold tracking-tight text-fg">Tools</h1>
            <DemoDataBadge data={runs.data} listed={["GET", "/v1/tools/runs"]} />
          </div>
          <p className="text-ui text-fg-2">One-off checks you can re-open any time. Nothing here is scored into a project, and your scheduled tracking is never touched.</p>
        </div>
        {wallet.data?.available != null && (
          <p className="tnum flex items-center gap-1.5 font-mono text-sm font-semibold text-fg">
            <Icon name="credit" size={13} className="text-accent" /> {fmtInt(wallet.data.available)} credits available
          </p>
        )}
      </header>
      {zeroProjectTier && (
        <section aria-labelledby="tools-up-h" className="flex flex-col gap-3 rounded-xl bg-primary p-5 text-on-primary">
          <div>
            <h2 id="tools-up-h" className="font-mono text-2xs font-medium tracking-widest uppercase">
              Track a brand over time
            </h2>
            <p className="mt-1 text-ui">What the {PLAN_NAME.starter} plan adds</p>
          </div>
          <ul className="space-y-2 text-ui">
            <li className="flex gap-2">
              <Icon name="check" size={14} className="mt-0.5" />
              {starterProjects} tracked project with scheduled scans, included at 0 credits
            </li>
            <li className="flex gap-2">
              <Icon name="check" size={14} className="mt-0.5" />
              Visibility Score per engine, Growth Map and action plan
            </li>
            <li className="flex gap-2">
              <Icon name="check" size={14} className="mt-0.5" />
              {fmtInt(Number(planValue("starter", "credits.included_per_cycle")))} credits per cycle
            </li>
          </ul>
          <Link href="/settings/plan" className="inline-flex h-9 w-fit items-center rounded-lg bg-surface px-3.5 text-ui font-semibold text-primary-ink hover:bg-canvas">
            See plans{typeof starterPrice === "number" ? ` — from $${starterPrice}/mo` : ""}
          </Link>
        </section>
      )}
      <ToolsStrip variant="launcher" available={wallet.data?.available ?? null} ents={ents.data} catalog={catalog} />
      <section aria-labelledby="th-h" className="overflow-hidden rounded-xl border border-line bg-surface">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-canvas px-4 py-3">
          <h2 id="th-h" className="font-mono text-ui font-medium tracking-widest text-fg-2 uppercase">
            History
          </h2>
          <span className="text-xs/inherit text-muted">Every tool run you’ve made, in one timeline. Reopening one is always free.</span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Select value={toolKey} onChange={(e) => setToolKey(e.target.value)} aria-label="Tool">
              <option value="">All tools</option>
              {TOOL_SCHEDULE.map((t) => (
                <option key={t.key} value={t.key}>
                  {t.name}
                </option>
              ))}
            </Select>
            <input value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Search by brand" aria-label="Search by brand" className="h-8 w-52 rounded-md border border-line-input bg-surface px-2.5 text-ui focus:border-primary focus:outline-none" />
            <label className="flex min-h-7 items-center gap-1.5 text-ui text-fg-2">
              <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} className="size-4 accent-[var(--n-primary)]" /> Pinned
            </label>
          </div>
        </header>
        {runs.isLoading ? (
          <Skeleton className="m-4 h-32" />
        ) : runs.isError ? (
          <ErrorState message={runs.error.message} onRetry={() => runs.refetch()} />
        ) : (runs.data ?? []).length === 0 ? (
          <EmptyState title={toolKey || brand || pinned ? "Nothing matches" : "No tool runs yet"} body={toolKey || brand || pinned ? "Clear the filters to see every run." : "Run a Visibility Scan to see how AI answers about any brand."} />
        ) : (
          <ul className="divide-y divide-line">
            {runs.data!.map((r) =>
              r.expired ? (
                <li key={r.tool_run_id} className="space-y-0.5 px-4 py-3 text-ui">
                  <p className="truncate font-medium text-fg">{r.title}</p>
                  <p className="text-xs/inherit text-fg-2">
                    <span className="font-medium">Result removed</span> {fmtDate(r.expired.removed_at, workspaceTz)} — {r.expired.summary}
                  </p>
                  <p className="tnum font-mono text-xs/inherit text-muted">
                    {fmtDateTime(r.created_at, workspaceTz)} · {priceLabel(r.credits_charged)}
                    {r.headline?.sov_estimate != null && ` · share of voice ≈ ${fmtPct(r.headline.sov_estimate, 1)}`}
                    {r.headline?.citation_count != null && ` · ${fmtInt(r.headline.citation_count)} citations`}
                    {r.headline?.aux_score != null && ` · AUX ${Math.round(r.headline.aux_score)}`}
                  </p>
                </li>
              ) : (
                <li key={r.tool_run_id} className="flex items-center justify-between gap-3 px-4 py-3 text-ui">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-fg">{r.title}</p>
                    <p className="tnum font-mono text-xs/inherit text-muted">
                      {fmtDateTime(r.created_at, workspaceTz)} · {priceLabel(r.credits_charged)} · <span className="font-sans italic">{METRIC_COPY.tools_not_tracked}</span>
                    </p>
                  </div>
                  <span className="flex shrink-0 items-center gap-2">
                    <button type="button" onClick={() => pin.mutate({ id: r.tool_run_id, pinned: !r.pinned })} aria-label={r.pinned ? "Unpin" : "Pin"} aria-pressed={r.pinned} className={`grid size-7 place-items-center rounded-md border border-line hover:bg-surface-2 ${r.pinned ? "text-primary" : "text-muted"}`}>
                      <Icon name="pin" size={13} />
                    </button>
                    <Link href={`/tools/runs/${r.tool_run_id}`} className="inline-flex h-7 items-center rounded-md border border-line-input px-2.5 text-xs/inherit font-semibold whitespace-nowrap text-fg hover:bg-surface-2">
                      Open — free
                    </Link>
                  </span>
                </li>
              ),
            )}
          </ul>
        )}
      </section>
    </div>
  );
}
