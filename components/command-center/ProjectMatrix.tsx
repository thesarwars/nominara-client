"use client";

import * as Menu from "@radix-ui/react-dropdown-menu";
import Link from "next/link";
import type { ProjectSummaryRow, Severity } from "@/lib/api/pending";
import { engineLabel } from "@/lib/engines";
import { fmtInt, fmtScore } from "@/lib/format";
import { PLAN_NAME, type Tier } from "@/lib/plans/snapshot";
import type { ProjectSort } from "@/lib/stores/useWorkspaceStore";
import { ConfidenceTag, Delta, MetricLabel, SentimentPill } from "@/components/metrics";
import { Sparkline } from "@/components/metrics/Sparkline";
import { Icon } from "@/components/ui/Icon";
import { Select } from "@/components/ui/Select";
import { cx } from "@/components/ui/cx";

export interface MatrixControls {
  sort: ProjectSort;
  engines: string[];
  timeframe: "7d" | "30d" | "90d";
  view: "grid" | "list";
}

export function sortRows(rows: ProjectSummaryRow[], sort: ProjectSort): ProjectSummaryRow[] {
  const tasks = (r: ProjectSummaryRow) => Object.values(r.open_tasks_by_severity).reduce((a, b) => a + b, 0);
  return [...rows].sort((a, b) =>
    sort === "name"
      ? a.name.localeCompare(b.name)
      : sort === "recency"
        ? (b.last_run_at ?? "").localeCompare(a.last_run_at ?? "")
        : sort === "tasks"
          ? tasks(b) - tasks(a)
          : (b.visibility_blended ?? -1) - (a.visibility_blended ?? -1),
  );
}

function taskLine(t: Record<Severity, number>) {
  const total = t.critical + t.high + t.medium + t.low;
  return `${total} task${total === 1 ? "" : "s"}${t.critical ? ` · ${t.critical} critical` : ""}`;
}

export function MatrixToolbar({ c, set, engineOptions }: { c: MatrixControls; set: (p: Partial<MatrixControls>) => void; engineOptions: string[] }) {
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
            {engineOptions.map((e) => (
              <Menu.CheckboxItem
                key={e}
                checked={c.engines.length === 0 || c.engines.includes(e)}
                onSelect={(ev) => ev.preventDefault()}
                onCheckedChange={(on) => {
                  const base = c.engines.length === 0 ? engineOptions : c.engines;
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
              </Menu.CheckboxItem>
            ))}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
      <label className="sr-only" htmlFor="cc-tf">
        Timeframe
      </label>
      <Select id="cc-tf" value={c.timeframe} onChange={(e) => set({ timeframe: e.target.value as MatrixControls["timeframe"] })}>
        <option value="7d">7d</option>
        <option value="30d">30d</option>
        <option value="90d">90d</option>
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

function ProjectCard({ r, href }: { r: ProjectSummaryRow; href: string }) {
  const tf = "30d";
  return (
    <article className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4 transition-colors hover:border-line-strong">
      <Link href={href} className="text-[12px] font-semibold tracking-wide text-fg uppercase hover:text-primary-ink">
        {r.name}
      </Link>
      <div className="flex items-baseline gap-2">
        <span className="text-[13px] text-fg-2">
          <MetricLabel k="visibility_score" className="text-[13px]" />
        </span>
        <span className="tnum text-xl font-semibold text-fg">{fmtScore(r.visibility_blended)}</span>
        <Delta value={r.visibility_delta_30d} confidence={r.confidence} />
      </div>
      <ConfidenceTag confidence={r.confidence} />
      <div className="flex items-center gap-2">
        <Sparkline values={r.sparkline_30d} label={`${r.name} visibility, ${tf}`} />
        <span className="text-[11px] text-muted">{tf}</span>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
        <dt className="text-muted">AUX · Sources</dt>
        <dd className="tnum text-fg-2">
          {r.aux_score_current === null ? "—" : fmtInt(r.aux_score_current)} · {r.source_coverage === null ? "—" : `${fmtInt(r.source_coverage)}%`}
        </dd>
        <dt className="text-muted">Sentiment</dt>
        <dd className="flex items-center gap-2">
          <SentimentPill score={r.sentiment_score} />
        </dd>
        <dt className="text-muted">Rendering</dt>
        <dd className="flex items-center gap-2">
          <span className="tnum text-fg-2">{r.rendering_quality === null ? "—" : fmtInt(r.rendering_quality)}</span>
          <Delta value={r.rendering_delta_30d} confidence={r.confidence} digits={0} />
        </dd>
        <dt className="text-muted">Best</dt>
        <dd className="tnum text-fg-2">{r.best_engine ? `${engineLabel(r.best_engine.engine_key)} ${fmtScore(r.best_engine.visibility_score)}` : "—"}</dd>
        <dt className="text-muted">Worst</dt>
        <dd className="tnum flex items-center gap-1.5 text-fg-2">
          {r.worst_engine ? `${engineLabel(r.worst_engine.engine_key)} ${fmtScore(r.worst_engine.visibility_score)}` : "—"}
          {r.worst_engine && <Delta value={r.worst_engine.delta} confidence={r.confidence} />}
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

export function ProjectGrid({ rows, hrefFor, tile }: { rows: ProjectSummaryRow[]; hrefFor: (r: ProjectSummaryRow) => string; tile: React.ReactNode }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {rows.map((r) => (
        <ProjectCard key={r.project_id} r={r} href={hrefFor(r)} />
      ))}
      {tile}
    </div>
  );
}

export function ProjectTable({ rows, hrefFor }: { rows: ProjectSummaryRow[]; hrefFor: (r: ProjectSummaryRow) => string }) {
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
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={r.project_id}>
              <td className="px-4 py-2.5">
                <Link href={hrefFor(r)} className="font-medium text-fg hover:text-primary-ink">
                  {r.name}
                </Link>
              </td>
              <td className="tnum px-3 py-2.5">
                {fmtScore(r.visibility_blended)} <Delta value={r.visibility_delta_30d} confidence={r.confidence} />
              </td>
              <td className="px-3 py-2.5 text-muted">{r.confidence}</td>
              <td className="w-28 px-3 py-2.5">
                <Sparkline values={r.sparkline_30d} label={`${r.name} visibility, 30d`} />
              </td>
              <td className="tnum px-3 py-2.5 text-fg-2">
                {r.aux_score_current ?? "—"} · {r.source_coverage === null ? "—" : `${r.source_coverage}%`}
              </td>
              <td className="px-3 py-2.5">
                <SentimentPill score={r.sentiment_score} />
              </td>
              <td className="tnum px-3 py-2.5 text-fg-2">
                {r.rendering_quality ?? "—"} <Delta value={r.rendering_delta_30d} confidence={r.confidence} digits={0} />
              </td>
              <td className="tnum px-3 py-2.5 text-fg-2">
                {r.best_engine ? `${engineLabel(r.best_engine.engine_key)} ${fmtScore(r.best_engine.visibility_score)}` : "—"} /{" "}
                {r.worst_engine ? `${engineLabel(r.worst_engine.engine_key)} ${fmtScore(r.worst_engine.visibility_score)}` : "—"}
              </td>
              <td className="px-3 py-2.5 text-fg-2">{taskLine(r.open_tasks_by_severity)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
