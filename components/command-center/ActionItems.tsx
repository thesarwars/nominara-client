"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { ActionItem } from "@/lib/api/contract";
import type { Severity } from "@/lib/api/pending";
import { ROW_PAD, useDensity } from "@/lib/design/density";
import { DensityToggle } from "@/components/ui/DensityToggle";
import { Icon } from "@/components/ui/Icon";
import { Select } from "@/components/ui/Select";
import { EmptyState, ErrorState, PartialBanner, Skeleton } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";

const SEV: Record<Severity, { label: string; cls: string }> = {
  critical: { label: "Critical", cls: "bg-critical-bg text-critical" },
  high: { label: "High", cls: "bg-warn-bg text-warn" },
  medium: { label: "Medium", cls: "bg-info-bg text-info" },
  low: { label: "Low", cls: "bg-surface-2 text-fg-2" },
};

/** Where a primary action leads. `target` is a bare id whose meaning is fixed by `kind` (contract). */
function actionLink(i: ActionItem): { label: string; href: string } {
  const base = `/p/${i.project_slug}`;
  const t = encodeURIComponent(i.primary_action.target);
  switch (i.primary_action.kind) {
    case "open_playbook":
      // `target` is a playbook slug; the playbook route is keyed by DOMAIN, which the API carries on the action
      // (`primary_action.domain`, STORY-089). With it, open that playbook; without one (a task naming no source domain),
      // land on the Sources section rather than pass a slug where a domain goes.
      return i.primary_action.domain
        ? { label: "Open playbook", href: `${base}/sources?playbook=${encodeURIComponent(i.primary_action.domain)}` }
        : { label: "Sources & playbook", href: `${base}/sources` };
    case "diagnose":
      return { label: "Diagnose", href: `${base}/competitors?displacement=${t}` };
    case "copy_patch":
      return { label: "Copy patch", href: `${base}/aux?finding=${t}` };
    case "open_task":
      return { label: "Open task", href: `${base}/plan?task=${t}` };
  }
}

/** Cross-project action items (page-inventory §3): severity, project, rule, impact, effort, actions. */
export function ActionItems({
  items,
  loading,
  error,
  onRetry,
  limit,
  hasMore,
  loadingMore,
  onLoadMore,
}: {
  items: ActionItem[] | undefined;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  limit?: number;
  /** More pages exist behind the cursor; the count is then a lower bound. */
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
}) {
  const density = useDensity("tasks");
  const [sev, setSev] = useState<string>("");
  const [kind, setKind] = useState<string>("");
  const [project, setProject] = useState<string>("");
  // A row collapsed across projects (STORY-064) stands for every project in `projects`, so the project filter and its options use them all.
  const projects = useMemo(() => [...new Map((items ?? []).flatMap((i) => i.projects.map((p) => [p.slug, p.name] as const))).entries()], [items]);
  const filtered = (items ?? []).filter((i) => (!sev || i.severity === sev) && (!kind || i.kind === kind) && (!project || i.projects.some((p) => p.slug === project)));
  const shown = limit ? filtered.slice(0, limit) : filtered;

  return (
    <section aria-labelledby="ai-h" className="overflow-hidden rounded-xl border border-line bg-surface">
      <header className="flex flex-wrap items-center gap-2 border-b border-line bg-canvas px-4 py-3">
        <div className="mr-auto">
          <h2 id="ai-h" className="font-mono text-ui font-medium tracking-widest text-fg-2 uppercase">
            Cross-project action items <span className="tnum font-normal tracking-normal text-muted">({items ? `${items.length}${hasMore ? "+" : ""}` : "—"})</span>
          </h2>
          <p className="mt-0.5 text-xs text-muted">Ranked by impact, then severity, then age</p>
        </div>
        <label className="sr-only" htmlFor="ai-sev">
          Severity
        </label>
        <Select id="ai-sev" value={sev} onChange={(e) => setSev(e.target.value)}>
          <option value="">All severities</option>
          {(["critical", "high", "medium", "low"] as const).map((s) => (
            <option key={s} value={s}>
              {SEV[s].label}
            </option>
          ))}
        </Select>
        <label className="sr-only" htmlFor="ai-kind">
          Type
        </label>
        <Select id="ai-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">All types</option>
          <option value="technical">Technical</option>
          <option value="content">Content</option>
          <option value="authority">Authority</option>
          <option value="monitoring">Monitoring</option>
        </Select>
        <label className="sr-only" htmlFor="ai-proj">
          Project
        </label>
        <Select id="ai-proj" value={project} onChange={(e) => setProject(e.target.value)}>
          <option value="">All projects</option>
          {projects.map(([slug, name]) => (
            <option key={slug} value={slug}>
              {name}
            </option>
          ))}
        </Select>
        <DensityToggle surface="tasks" />
        {limit && (
          <Link href="/action-items" className="inline-flex min-h-6 items-center gap-1 text-xs/inherit font-medium text-primary-ink hover:underline">
            All items <Icon name="arrowRight" size={12} />
          </Link>
        )}
      </header>
      <div>
        {loading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        ) : error ? (
          <ErrorState message={error} onRetry={onRetry} />
        ) : shown.length === 0 ? (
          <EmptyState title="Nothing to act on" body="No open tasks in the projects you can see. Tasks you create by hand, and tasks raised from findings, appear here." />
        ) : (
          <>
          {limit && filtered.length > shown.length && (
            <div className="p-4 pb-0">
              <PartialBanner>
                Showing the top {shown.length} of {filtered.length}
                {hasMore ? "+" : ""} items — open all items for the rest.
              </PartialBanner>
            </div>
          )}
          <ul className="divide-y divide-line" data-density={density}>
            {shown.map((i) => {
              const act = actionLink(i);
              const sv = i.severity ? SEV[i.severity] : null;
              return (
                <li key={i.id} className={cx("flex flex-wrap items-center gap-x-3.5 gap-y-2 px-4", ROW_PAD[density])}>
                  {/* Absence is not a severity: an unrated task says so, it is never shown as "low". */}
                  <span className={cx("inline-flex min-h-6 w-24 shrink-0 items-center gap-1 rounded-md px-2 text-2xs font-bold tracking-wide uppercase", sv?.cls ?? "bg-surface-2 text-muted")}>
                    <Icon name={i.severity === "critical" || i.severity === "high" ? "alert" : "flag"} size={11} />
                    {sv?.label ?? "Unrated"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-ui font-medium text-fg">
                      <span className="mr-2 rounded-sm border border-line px-1.5 py-0.5 font-mono text-2xs font-semibold text-fg-2 uppercase">{i.project_name}</span>
                      {i.project_count > 1 && (
                        <span className="mr-2 text-2xs text-muted" title={i.projects.map((p) => p.name).join(", ")}>
                          +{i.project_count - 1} more {i.project_count === 2 ? "project" : "projects"}
                        </span>
                      )}
                      {i.title}
                    </p>
                    <p className="tnum mt-0.5 font-mono text-xs/inherit text-muted">
                      {i.code ?? "—"} · impact {i.impact ?? "—"} · effort {i.effort ? i.effort.toUpperCase() : "—"}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                    {i.primary_action.kind !== "open_task" && (
                      <Link href={`/p/${i.project_slug}/plan?task=${i.id}`} className="inline-flex h-8 items-center rounded-lg border border-line-input px-3 text-xs/inherit font-medium text-fg hover:bg-surface-2">
                        Open task
                      </Link>
                    )}
                    <Link href={act.href} className="inline-flex h-8 items-center gap-1 rounded-lg border border-primary bg-primary px-3 text-xs/inherit font-semibold text-on-primary hover:bg-primary-hover">
                      {act.label} <Icon name="arrowRight" size={12} />
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
          </>
        )}
        {!loading && !error && onLoadMore && hasMore && (
          <div className="space-y-2 border-t border-line bg-canvas p-4">
            <PartialBanner>More items exist beyond these — load more to see them.</PartialBanner>
            <button
              type="button"
              onClick={onLoadMore}
              disabled={loadingMore}
              className="inline-flex h-8 items-center rounded-lg border border-line-input px-3 text-xs/inherit font-medium text-fg hover:bg-surface-2 disabled:opacity-60"
            >
              {loadingMore ? "Loading…" : "Load more"}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
