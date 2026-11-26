"use client";

import * as Menu from "@radix-ui/react-dropdown-menu";
import Link from "next/link";
import type { Severity } from "@/lib/api/pending";
import type { ProjectSummaryRow } from "@/lib/api/contract";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { engineLabel } from "@/lib/engines";
import { blendRank, fmtInt, fmtScore } from "@/lib/format";
import { PLAN_NAME, type Tier } from "@/lib/plans/snapshot";
import type { ProjectSort } from "@/lib/stores/useWorkspaceStore";
import { ConfidenceTag, DataSourceTag, Delta, MetricLabel, ProjectBlend, SentimentPill, type DataSource } from "@/components/metrics";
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
    <span className="text-xs/inherit text-muted" title={MISSING[k].title}>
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
          : blendRank(b) - blendRank(a),
  );
}

/** FR-DASH-01: task counts BY SEVERITY — every severity named with its count, a zero included, so none reads as absent. */
function taskLine(t: Record<Severity, number>) {
  const total = t.critical + t.high + t.medium + t.low;
  return `${total} task${total === 1 ? "" : "s"} · ${t.critical} critical · ${t.high} high · ${t.medium} medium · ${t.low} low`;
}

export function MatrixToolbar({ c, set, engineOptions }: { c: MatrixControls; set: (p: Partial<MatrixControls>) => void; engineOptions: { engine_key: string; data_source?: DataSource }[] }) {
  const trigger = "inline-flex h-8 items-center gap-1.5 rounded-md border border-line-input bg-surface pl-3 pr-2.5 text-ui text-fg hover:border-muted focus-visible:ring-2 focus-visible:ring-primary-soft";
  const lab = "flex items-center gap-1.5 text-ui text-muted";
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className={lab}>
        <label htmlFor="cc-sort">Sort</label>
        <Select id="cc-sort" value={c.sort} onChange={(e) => set({ sort: e.target.value as ProjectSort })}>
          <option value="visibility">Visibility</option>
          <option value="name">Name</option>
          <option value="recency">Recency</option>
          <option value="tasks">Pending tasks</option>
        </Select>
      </div>
      <div className={lab}>
        <span aria-hidden="true">Engines</span>
        <Menu.Root>
          <Menu.Trigger aria-label={`Engines: ${c.engines.length === 0 ? "all" : c.engines.length}`} className={trigger}>
            {c.engines.length === 0 ? "All" : c.engines.length} <Icon name="chevronDown" size={14} className="text-muted" />
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Content align="start" sideOffset={4} className="z-50 min-w-50 rounded-lg border border-line bg-surface p-1 shadow-pop">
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
                  className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-ui text-fg outline-none data-[highlighted]:bg-surface-2"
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
      </div>
      <div className={lab}>
        <label htmlFor="cc-tf">Timeframe</label>
        {/* The summary payload is a fixed 30-day window (contract: window_days is the literal 30), so the control states that instead of offering windows it cannot honour. */}
        <Select id="cc-tf" value="30d" disabled title="The Command Center reads 30-day figures" onChange={() => undefined}>
          <option value="30d">30d</option>
        </Select>
      </div>
      <div role="group" aria-label="View" className="inline-flex gap-0.5 rounded-lg border border-line-strong bg-surface-2 p-0.5">
        {(["grid", "list"] as const).map((v) => (
          <button key={v} type="button" aria-pressed={c.view === v} onClick={() => set({ view: v })} className={cx("inline-flex h-7 min-w-14 items-center gap-1.5 rounded-md px-2.5 text-ui font-semibold", c.view === v ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg")} aria-label={`${v} view`}>
            <Icon name={v} size={14} />
            {v === "grid" ? "Grid" : "List"}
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
      <DataSourceTag source={e.data_source} className="border-0 bg-transparent px-0 py-0 tracking-normal normal-case" />
    </span>
  );
}

/** A seeded (fabricated) project is marked wherever it is listed; a real one never is. */
function ProjectDemoBadge({ r }: { r: ProjectSummaryRow }) {
  if (!r.demo_seeded) return null;
  return (
    <span data-demo-project title={METRIC_COPY.data_source_demo} className="ml-2 inline-flex items-center gap-1 rounded-sm border border-accent-line bg-accent-soft px-1 text-3xs font-semibold tracking-wide text-accent uppercase">
      <Icon name="dot" size={6} />
      Demo
    </span>
  );
}

/** The dot label beside a project's name: only what the row says. `status` is the project's own state; a plan pause is its own word. */
function ProjectStatus({ r }: { r: ProjectSummaryRow }) {
  const paused = !!r.paused_by_downgrade_at;
  const label = paused ? "paused by plan" : r.status === "active" ? "tracking" : r.status.replaceAll("_", " ");
  const tone = paused || r.status !== "active" ? "text-warn" : "text-ok";
  return (
    <span className={cx("inline-flex items-center gap-1.5 text-2xs font-semibold", tone)}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {label}
    </span>
  );
}

function ProjectCard({ r, href, engines, tz, canRun }: { r: ProjectSummaryRow; href: string; engines: string[]; tz: string; canRun: boolean }) {
  const tf = "30d";
  const bw = bestWorst(r, engines);
  const engineCount = (r.engine_scores ?? []).length;
  const tasks = Object.values(r.open_tasks_by_severity).reduce((a, b) => a + b, 0);
  const row = "flex items-baseline justify-between gap-3";
  return (
    <article className="flex flex-col gap-3.5 rounded-lg border border-line bg-surface p-5 transition-colors hover:border-line-strong">
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0">
          <Link href={href} className="font-mono text-xs/inherit font-semibold tracking-wider text-fg-2 uppercase hover:text-primary-ink">
            {r.name}
          </Link>
          <ProjectDemoBadge r={r} />
        </span>
        <ProjectStatus r={r} />
      </div>
      <ScanStatusLine r={r} href={href} tz={tz} canRun={canRun} />
      <div className="flex flex-col gap-1">
        <span className="text-xs/inherit text-muted">
          <MetricLabel k="visibility_score" className="text-xs/inherit" />
          {engineCount > 0 && ` · blended of ${engineCount} engine${engineCount === 1 ? "" : "s"}`}
        </span>
        <div className="flex flex-wrap items-baseline gap-x-2.5">
          <ProjectBlend row={r} className="flex flex-wrap items-baseline gap-x-2 font-mono text-5xl leading-none text-fg [&>span:first-child]:font-normal [&>span:last-child]:font-sans" />
          <Delta value={r.visibility_delta_30d} confidence={confidenceOf(r)} className="text-ui font-semibold" />
        </div>
        <ConfidenceTag confidence={confidenceOf(r)} />
      </div>
      <Sparkline area corner={tf} values={sparklineOf(r.sparkline_30d)} label={`${r.name} visibility, ${tf}`} />
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-ui">
        <div className={row}>
          <dt className="text-muted">AUX</dt>
          <dd className="tnum font-semibold text-fg">{r.aux_score_current === null ? <Missing k="aux" /> : fmtInt(r.aux_score_current)}</dd>
        </div>
        <div className={row}>
          <dt className="text-muted">Sources</dt>
          <dd className="tnum font-semibold text-fg">{r.source_coverage === null ? <Missing k="sources" /> : `${fmtInt(r.source_coverage)}%`}</dd>
        </div>
        <div className={cx(row, "col-span-2 items-center")}>
          <dt className="text-muted">Sentiment</dt>
          <dd>
            <SentimentPill score={r.sentiment_score} />
          </dd>
        </div>
        <div className={cx(row, "col-span-2")}>
          <dt className="text-muted">Rendering</dt>
          <dd className="flex items-baseline gap-1.5">
            {r.rendering_quality === null ? <Missing k="rendering" /> : <span className="tnum font-semibold text-fg">{fmtInt(r.rendering_quality)}</span>}
            <Delta value={r.rendering_delta_30d} confidence={confidenceOf(r)} digits={0} />
          </dd>
        </div>
      </dl>
      <dl className="flex flex-col gap-1 border-t border-line pt-3 text-ui">
        <div className={row}>
          <dt className="text-muted">Best</dt>
          <dd className="tnum text-fg-2">{bw.best ? <EngineScore e={bw.best} /> : <Missing k="engines" />}</dd>
        </div>
        <div className={row}>
          <dt className="text-muted">Worst</dt>
          <dd className="tnum flex items-center gap-1.5 text-fg-2">
            {bw.worst ? <EngineScore e={bw.worst} /> : <Missing k="engines" />}
            {bw.worst && <Delta value={bw.worst.delta_30d} confidence={confidenceOf(r)} />}
          </dd>
        </div>
      </dl>
      <div className="mt-auto flex flex-col gap-0.5">
        <div className="flex items-center gap-2 text-ui text-fg-2">
          <Link href={`/p/${r.slug}/plan`} aria-label={`${tasks} task${tasks === 1 ? "" : "s"}: open the action plan for ${r.name}`} className="inline-flex min-h-6 items-center gap-1.5 hover:text-primary-ink hover:underline">
            <Icon name="flag" size={12} className={r.open_tasks_by_severity.critical ? "text-critical" : "text-muted"} />
            {tasks} task{tasks === 1 ? "" : "s"}
          </Link>
          <Link href={href} className="ml-auto inline-flex min-h-6 items-center font-semibold text-info hover:underline">
            Open →
          </Link>
        </div>
        <p className="tnum text-2xs text-muted">
          {r.open_tasks_by_severity.critical > 0 ? <span className="font-semibold text-critical">▪ {r.open_tasks_by_severity.critical} critical</span> : "0 critical"} · {r.open_tasks_by_severity.high} high · {r.open_tasks_by_severity.medium} medium · {r.open_tasks_by_severity.low} low
        </p>
      </div>
    </article>
  );
}

export function NewProjectTile({ atLimit, used, max, unlockPlan }: { atLimit: boolean; used: number; max: number | null; unlockPlan: Tier | null }) {
  if (atLimit)
    return (
      <div className="flex min-h-65 flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-line bg-surface-2 p-5 text-center" aria-disabled>
        <Icon name="plus" size={18} className="text-subtle" />
        <p className="text-ui font-medium text-subtle">New project</p>
        <p className="text-xs/inherit text-muted">
          {used} of {max} used · {unlockPlan ? `the ${PLAN_NAME[unlockPlan]} plan includes more` : "add a project"}
        </p>
        <Link href="/settings/plan" className="inline-flex items-center gap-1 text-xs/inherit font-medium text-primary-ink hover:underline">
          See plan comparison <Icon name="arrowRight" size={12} />
        </Link>
      </div>
    );
  return (
    <Link href="/onboarding/project" className="flex min-h-65 flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-line-strong bg-canvas p-5 text-center text-fg-2 hover:border-muted hover:bg-surface">
      <Icon name="plus" size={22} className="text-muted" />
      <span className="text-ui font-semibold">New project</span>
      {max !== null && (
        <span className="text-xs/inherit text-muted">
          {Math.max(0, max - used)} slot{max - used === 1 ? "" : "s"} free
        </span>
      )}
    </Link>
  );
}

export function ProjectGrid({ rows, hrefFor, tile, engines, tz = "UTC", canRun = false }: { rows: ProjectSummaryRow[]; hrefFor: (r: ProjectSummaryRow) => string; tile: React.ReactNode; engines: string[]; tz?: string; canRun?: boolean }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(17.5rem,1fr))] gap-4">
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
      <table className="w-full min-w-225 text-ui">
        <thead className="border-b border-line text-left font-mono text-2xs tracking-wider text-muted uppercase">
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
                <ProjectBlend row={r} /> <Delta value={r.visibility_delta_30d} confidence={confidenceOf(r)} />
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
