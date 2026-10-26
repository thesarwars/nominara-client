"use client";

import * as Menu from "@radix-ui/react-dropdown-menu";
import Link from "next/link";
import type { Severity } from "@/lib/api/pending";
import type { ProjectSummaryRow } from "@/lib/api/contract";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { engineLabel } from "@/lib/engines";
import { fmtInt, fmtScore } from "@/lib/format";
import { PLAN_NAME, type Tier } from "@/lib/plans/snapshot";
import type { ProjectSort } from "@/lib/stores/useWorkspaceStore";
import { ConfidenceTag, DataSourceTag, Delta, MetricLabel, SentimentPill, type DataSource } from "@/components/metrics";
import { Sparkline } from "@/components/metrics/Sparkline";
import { Icon } from "@/components/ui/Icon";
import { Select } from "@/components/ui/Select";
import { cx } from "@/components/ui/cx";
import { scanRecency, ScanStatusLine } from "./ScanStatus";

export interface MatrixControls {
  sort: ProjectSort;
  engines: string[];
  timeframe: "7d" | "30d" | "90d";
  view: "grid" | "list";
}

/** Nothing measured yet (`confidence: null`) is treated as low, which suppresses every trend arrow. */
const confidenceOf = (r: ProjectSummaryRow): "low" | "medium" | "high" => r.confidence ?? "low";

/** `sparkline_30d` is `unknown | null` on the contract; anything that is not a number series is "no measurements". */
export function sparklineOf(v: unknown): (number | null)[] {
  return Array.isArray(v) ? v.map((x) => (typeof x === "number" ? x : null)) : [];
}

/** Best and worst are derived here from engine_scores (the API does not order or name them); with one engine there is no contrast. */
function bestWorst(r: ProjectSummaryRow, engines: string[]) {
  const xs = (r.engine_scores ?? []).filter((e) => engines.length === 0 || engines.includes(e.engine_key)).sort((a, b) => b.score - a.score || a.engine_key.localeCompare(b.engine_key));
  return xs.length > 1 ? { best: xs[0]!, worst: xs.at(-1)! } : { best: null, worst: null };
}

/**
 * Why a matrix figure is empty, in place of a bare dash. Each reason names the producer that has not run:
 * AUX needs an audit, source coverage publishes only once every cited domain is verified, rendering is
 * measured on the attribute-capable Google engines only, and best/worst needs two engines to compare.
 */
export const MISSING = {
  aux: { label: "no audit yet", title: "No AUX audit has run for this project yet." },
  sources: { label: "not verified", title: "Source coverage appears once presence on every cited domain is verified." },
  rendering: { label: "no Google AI data", title: "Rendering is measured on Google AI Mode and AI Overviews only; no answers from them mention the brand yet." },
  engines: { label: "needs 2+ engines", title: "Best and worst compare engines; this project has scores from fewer than two in the selected engines." },
} as const;

function Missing({ k }: { k: keyof typeof MISSING }) {
  return (
    <span className="text-[12px] text-muted" title={MISSING[k].title}>
      {MISSING[k].label}
    </span>
  );
}

export function sortRows(rows: ProjectSummaryRow[], sort: ProjectSort): ProjectSummaryRow[] {
  const tasks = (r: ProjectSummaryRow) => Object.values(r.open_tasks_by_severity).reduce((a, b) => a + b, 0);
  return [...rows].sort((a, b) =>
    sort === "name"
      ? a.name.localeCompare(b.name)
      : sort === "recency"
        ? (scanRecency(b) ?? -Infinity) - (scanRecency(a) ?? -Infinity) || b.created_at.localeCompare(a.created_at)
        : sort === "tasks"
          ? tasks(b) - tasks(a)
          : (b.visibility_blended ?? -1) - (a.visibility_blended ?? -1),
  );
}

/** FR-DASH-01: task counts BY SEVERITY — every severity named with its count, a zero included, so none reads as absent. */
function taskLine(t: Record<Severity, number>) {
  const total = t.critical + t.high + t.medium + t.low;
  return `${total} task${total === 1 ? "" : "s"} · ${t.critical} critical · ${t.high} high · ${t.medium} medium · ${t.low} low`;
}

export function MatrixToolbar({ c, set, engineOptions }: { c: MatrixControls; set: (p: Partial<MatrixControls>) => void; engineOptions: { engine_key: string; data_source?: DataSource }[] }) {
  const trigger = "inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-surface pl-3 pr-2.5 text-[12px] text-fg-2 hover:border-line-strong";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="sr-only" htmlFor="cc-sort">
        Sort
      </label>
      <Select id="cc-sort" value={c.sort} onChange={(e) => set({ sort: e.target.value as ProjectSort })}>
        <option value="visibility">Sort: Visibility</option>
        <option value="name">Sort: Name</option>
        <option value="recency">Sort: Recency</option>
        <option value="tasks">Sort: Pending tasks</option>
      </Select>
      <Menu.Root>
        <Menu.Trigger className={trigger}>
          Engines: {c.engines.length === 0 ? "all" : c.engines.length} <Icon name="chevronDown" size={14} className="text-muted" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content align="start" sideOffset={4} className="z-50 min-w-[200px] rounded-lg border border-line bg-surface p-1 shadow-pop">
            {engineOptions.map((o) => o.engine_key).map((e) => (
              <Menu.CheckboxItem
                key={e}
                checked={c.engines.length === 0 || c.engines.includes(e)}
                onSelect={(ev) => ev.preventDefault()}
                onCheckedChange={(on) => {
                  const base = c.engines.length === 0 ? engineOptions.map((o) => o.engine_key) : c.engines;
                  const next = on ? [...base, e] : base.filter((x) => x !== e);
                  set({ engines: next.length === engineOptions.length || next.length === 0 ? [] : next });
                }}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-fg outline-none data-[highlighted]:bg-surface-2"
              >
                <span className="grid size-4 place-items-center rounded border border-line-strong">
                  <Menu.ItemIndicator>
                    <Icon name="check" size={11} />
                  </Menu.ItemIndicator>
                </span>
                {engineLabel(e)}
                <DataSourceTag source={engineOptions.find((o) => o.engine_key === e)?.data_source} />
              </Menu.CheckboxItem>
            ))}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
      <label className="sr-only" htmlFor="cc-tf">
        Timeframe
      </label>
      {/* The summary payload is a fixed 30-day window (contract: window_days is the literal 30), so the control states that instead of offering windows it cannot honour. */}
      <Select id="cc-tf" value="30d" disabled title="The Command Center reads 30-day figures" onChange={() => undefined}>
        <option value="30d">30d</option>
      </Select>
      <div role="group" aria-label="View" className="ml-1 inline-flex rounded-md border border-line bg-surface p-0.5">
        {(["grid", "list"] as const).map((v) => (
          <button key={v} type="button" aria-pressed={c.view === v} onClick={() => set({ view: v })} className={cx("rounded px-2 py-1", c.view === v ? "bg-surface-2 text-fg" : "text-muted")} aria-label={`${v} view`}>
            <Icon name={v} size={14} />
          </button>
        ))}
      </div>
    </div>
  );
}

function EngineScore({ e }: { e: NonNullable<ProjectSummaryRow["engine_scores"]>[number] }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {engineLabel(e.engine_key)} {fmtScore(e.score)}
      <DataSourceTag source={e.data_source} />
    </span>
  );
}

/** A seeded (fabricated) project is marked wherever it is listed; a real one never is. */
function ProjectDemoBadge({ r }: { r: ProjectSummaryRow }) {
  if (!r.demo_seeded) return null;
  return (
    <span data-demo-project title={METRIC_COPY.data_source_demo} className="ml-2 inline-flex items-center gap-1 rounded-sm border border-accent-line bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-accent uppercase">
      <Icon name="dot" size={6} />
      Demo
    </span>
  );
}

function ProjectCard({ r, href, engines, tz, canRun }: { r: ProjectSummaryRow; href: string; engines: string[]; tz: string; canRun: boolean }) {
  const tf = "30d";
  return (
    <article className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4 transition-colors hover:border-line-strong">
      <Link href={href} className="text-[12px] font-semibold tracking-wide text-fg uppercase hover:text-primary-ink">
        {r.name}
      </Link>
      <ProjectDemoBadge r={r} />
      <ScanStatusLine r={r} href={href} tz={tz} canRun={canRun} />
      <div className="flex items-baseline gap-2">
        <span className="text-[13px] text-fg-2">
          <MetricLabel k="visibility_score" className="text-[13px]" />
        </span>
        <span className="tnum text-xl font-semibold text-fg">{fmtScore(r.visibility_blended)}</span>
        <Delta value={r.visibility_delta_30d} confidence={confidenceOf(r)} />
      </div>
      <ConfidenceTag confidence={confidenceOf(r)} />
      <div className="flex items-center gap-2">
        <Sparkline values={sparklineOf(r.sparkline_30d)} label={`${r.name} visibility, ${tf}`} />
        <span className="text-[11px] text-muted">{tf}</span>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
        <dt className="text-muted">AUX · Sources</dt>
        <dd className="tnum text-fg-2">
          {r.aux_score_current === null ? <Missing k="aux" /> : fmtInt(r.aux_score_current)} · {r.source_coverage === null ? <Missing k="sources" /> : `${fmtInt(r.source_coverage)}%`}
        </dd>
        <dt className="text-muted">Sentiment</dt>
        <dd className="flex items-center gap-2">
          <SentimentPill score={r.sentiment_score} />
        </dd>
        <dt className="text-muted">Rendering</dt>
        <dd className="flex items-center gap-2">
          {r.rendering_quality === null ? <Missing k="rendering" /> : <span className="tnum text-fg-2">{fmtInt(r.rendering_quality)}</span>}
          <Delta value={r.rendering_delta_30d} confidence={confidenceOf(r)} digits={0} />
        </dd>
        <dt className="text-muted">Best</dt>
        <dd className="tnum text-fg-2">{bestWorst(r, engines).best ? <EngineScore e={bestWorst(r, engines).best!} /> : <Missing k="engines" />}</dd>
        <dt className="text-muted">Worst</dt>
        <dd className="tnum flex items-center gap-1.5 text-fg-2">
          {bestWorst(r, engines).worst ? <EngineScore e={bestWorst(r, engines).worst!} /> : <Missing k="engines" />}
          {bestWorst(r, engines).worst && <Delta value={bestWorst(r, engines).worst!.delta_30d} confidence={confidenceOf(r)} />}
        </dd>
      </dl>
      <p className="mt-auto flex items-center gap-1.5 border-t border-line pt-2 text-[12px] text-fg-2">
        <Icon name="flag" size={12} className={r.open_tasks_by_severity.critical ? "text-critical" : "text-muted"} />
        {taskLine(r.open_tasks_by_severity)}
      </p>
    </article>
  );
}

export function NewProjectTile({ atLimit, used, max, unlockPlan }: { atLimit: boolean; used: number; max: number | null; unlockPlan: Tier | null }) {
  if (atLimit)
    return (
      <div className="flex min-h-[220px] flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line bg-surface-2 p-4 text-center" aria-disabled>
        <Icon name="plus" size={18} className="text-subtle" />
        <p className="text-[13px] font-medium text-subtle">New project</p>
        <p className="text-[12px] text-muted">
          {used} of {max} used · {unlockPlan ? `the ${PLAN_NAME[unlockPlan]} plan includes more` : "add a project"}
        </p>
        <Link href="/settings/plan" className="inline-flex items-center gap-1 text-[12px] font-medium text-primary-ink hover:underline">
          See plan comparison <Icon name="arrowRight" size={12} />
        </Link>
      </div>
    );
  return (
    <Link href="/onboarding/project" className="flex min-h-[220px] flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line-strong bg-surface text-fg-2 hover:bg-surface-2">
      <Icon name="plus" size={18} />
      <span className="text-[13px] font-medium">New project</span>
    </Link>
  );
}

export function ProjectGrid({ rows, hrefFor, tile, engines, tz = "UTC", canRun = false }: { rows: ProjectSummaryRow[]; hrefFor: (r: ProjectSummaryRow) => string; tile: React.ReactNode; engines: string[]; tz?: string; canRun?: boolean }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {rows.map((r) => (
        <ProjectCard key={r.id} r={r} href={hrefFor(r)} engines={engines} tz={tz} canRun={canRun} />
      ))}
      {tile}
    </div>
  );
}

export function ProjectTable({ rows, hrefFor, engines, tz = "UTC", canRun = false }: { rows: ProjectSummaryRow[]; hrefFor: (r: ProjectSummaryRow) => string; engines: string[]; tz?: string; canRun?: boolean }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-surface">
      <table className="w-full min-w-[900px] text-[13px]">
        <thead className="border-b border-line text-left text-[12px] text-muted">
          <tr>
            <th className="px-4 py-2 font-medium">Project</th>
            <th className="px-3 py-2 font-medium">
              <MetricLabel k="visibility_score" />
            </th>
            <th className="px-3 py-2 font-medium">Confidence</th>
            <th className="px-3 py-2 font-medium">30d</th>
            <th className="px-3 py-2 font-medium">AUX · Sources</th>
            <th className="px-3 py-2 font-medium">Sentiment</th>
            <th className="px-3 py-2 font-medium">Rendering</th>
            <th className="px-3 py-2 font-medium">Best / worst</th>
            <th className="px-3 py-2 font-medium">Tasks</th>
            <th className="px-3 py-2 font-medium">Last scan</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="px-4 py-2.5">
                <Link href={hrefFor(r)} className="font-medium text-fg hover:text-primary-ink">
                  {r.name}
                </Link>
                <ProjectDemoBadge r={r} />
              </td>
              <td className="tnum px-3 py-2.5">
                {fmtScore(r.visibility_blended)} <Delta value={r.visibility_delta_30d} confidence={confidenceOf(r)} />
              </td>
              <td className="px-3 py-2.5 text-muted">{r.confidence}</td>
              <td className="w-28 px-3 py-2.5">
                <Sparkline values={sparklineOf(r.sparkline_30d)} label={`${r.name} visibility, 30d`} />
              </td>
              <td className="tnum px-3 py-2.5 text-fg-2">
                {r.aux_score_current === null ? <Missing k="aux" /> : fmtInt(r.aux_score_current)} · {r.source_coverage === null ? <Missing k="sources" /> : `${fmtInt(r.source_coverage)}%`}
              </td>
              <td className="px-3 py-2.5">
                <SentimentPill score={r.sentiment_score} />
              </td>
              <td className="tnum px-3 py-2.5 text-fg-2">
                {r.rendering_quality === null ? <Missing k="rendering" /> : fmtInt(r.rendering_quality)} <Delta value={r.rendering_delta_30d} confidence={confidenceOf(r)} digits={0} />
              </td>
              <td className="tnum px-3 py-2.5 text-fg-2">
                {bestWorst(r, engines).best ? (
                  <>
                    <EngineScore e={bestWorst(r, engines).best!} /> / <EngineScore e={bestWorst(r, engines).worst!} />
                  </>
                ) : (
                  <Missing k="engines" />
                )}
              </td>
              <td className="px-3 py-2.5 text-fg-2">{taskLine(r.open_tasks_by_severity)}</td>
              <td className="px-3 py-2.5">
                <ScanStatusLine r={r} href={hrefFor(r)} tz={tz} canRun={canRun} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
