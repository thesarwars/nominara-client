"use client";

import * as Menu from "@radix-ui/react-dropdown-menu";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { unwrap } from "@/lib/api/errors";
import { getTopics } from "@/lib/api/projects";
import { getWorkspaceSummary } from "@/lib/api/workspaces";
import { SECTIONS } from "@/lib/command/grammar";
import { engineLabel } from "@/lib/engines";
import { minPlanFor, PLAN_NAME, type Tier } from "@/lib/plans/snapshot";
import { qk } from "@/lib/query/keys";
import { ent } from "@/lib/session";
import type { Timeframe } from "@/lib/stores/useFilterStore";
import { useLiveStore } from "@/lib/stores/useLiveStore";
import { Icon } from "@/components/ui/Icon";
import { Pop } from "@/components/ui/Overlay";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { useProject, useProjectFilters } from "./useProject";

/**
 * Sections a plan does not include render as DISABLED tabs naming the tier (FR-NAV-02). The
 * section → entitlement mapping is not stated in the docs; this one is recorded in docs/decisions.md.
 */
const SECTION_GATE: Partial<Record<string, { key: string; ok: (v: unknown) => boolean }>> = {
  attribution: { key: "integrations.gsc", ok: (v) => v === true },
  reports: { key: "share_links.enabled", ok: (v) => v !== false && v !== null && v !== undefined },
};

export function ProjectChrome({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const { slug, project, loading, ents, projects, ws } = useProject();
  const { filters, set } = useProjectFilters(slug);
  const degraded = useLiveStore((s) => s.degradedEngines);
  // The plan's engine set (filter options) — the default Command Center summary, shared from cache.
  const planEngines = useQuery({
    queryKey: qk.summary(ws ?? "", { timeframe: "30d", engines: "" }),
    queryFn: async () => unwrap(await getWorkspaceSummary(ws!, { timeframe: "30d", engines: "" })),
    enabled: !!ws,
    staleTime: 60_000,
    select: (d) => d.engines,
  });
  const topics = useQuery({ queryKey: qk.topics(project?.id ?? "", project?.id ?? ""), queryFn: async () => unwrap(await getTopics(project!.id)), enabled: !!project });

  if (loading) return <Skeleton className="m-6 h-24" />;
  if (!project)
    return (
      <div className="px-6 py-6">
        <ErrorState message="This project doesn’t exist in this workspace, or you don’t have access to it." />
      </div>
    );

  const degradedHere = Object.keys(degraded);
  const status: { label: string; tone: string } =
    project.discovery_status === "running" || project.discovery_status === "pending"
      ? { label: "discovering", tone: "bg-info" }
      : project.status === "paused"
        ? { label: "paused", tone: "bg-subtle" }
        : degradedHere.length
          ? { label: `degraded — ${degradedHere.map((e) => engineLabel(e)).join(", ")}`, tone: "bg-warn" }
          : { label: "tracking", tone: "bg-positive" };
  const runId = search.get("run");
  const qs = new URLSearchParams({ tf: filters.timeframe, ...(filters.engines.length ? { engines: filters.engines.join(",") } : {}), ...(filters.topics.length ? { topics: filters.topics.join(",") } : {}) });

  return (
    <div className="flex flex-col">
      <div className="border-b border-line bg-surface px-6 pt-4">
        <div className="flex flex-wrap items-center gap-3">
          <Menu.Root>
            <Menu.Trigger className="inline-flex items-center gap-1 text-[13px] text-muted hover:text-fg">
              Projects <Icon name="chevronDown" size={12} />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Content align="start" sideOffset={4} className="z-50 min-w-[220px] rounded-lg border border-line bg-surface p-1 shadow-pop">
                {projects.data?.map((p) => (
                  <Menu.Item key={p.id} asChild>
                    <Link href={`/p/${p.slug}/${pathname.split("/")[3] ?? "overview"}?${qs}`} className="block rounded-md px-2 py-1.5 text-[13px] text-fg outline-none data-[highlighted]:bg-surface-2">
                      {p.name}
                    </Link>
                  </Menu.Item>
                ))}
              </Menu.Content>
            </Menu.Portal>
          </Menu.Root>
          <h1 className="text-lg font-semibold tracking-tight text-fg">{project.name}</h1>
          <Link
            href={runId ? `/p/${project.slug}/overview?${qs}&run=${runId}` : `/p/${project.slug}/overview?${qs}#scan-schedule`}
            className="inline-flex items-center gap-1.5 rounded-full border border-line px-2 py-0.5 text-[12px] text-fg-2 hover:bg-surface-2"
            title="Run detail"
          >
            <span className={cx("size-2 rounded-full", status.tone)} aria-hidden />
            {status.label}
          </Link>
          <span className="text-[12px] text-muted">{project.root_domain}</span>
        </div>
        <nav aria-label="Project sections" className="-mb-px mt-3 flex gap-1 overflow-x-auto">
          {SECTIONS.map((s) => {
            const gate = SECTION_GATE[s.key];
            const blocked = gate && !gate.ok(ent(ents.data, gate.key));
            const active = pathname.startsWith(`/p/${project.slug}/${s.key}`);
            if (blocked) {
              const plan = minPlanFor(gate!.key, gate!.ok as (v: unknown) => boolean) as Tier | null;
              return (
                <span key={s.key} aria-disabled className="cursor-not-allowed border-b-2 border-transparent px-3 py-2 text-[13px] whitespace-nowrap text-subtle" title={plan ? `Requires the ${PLAN_NAME[plan]} plan` : "Not on your plan"}>
                  {s.label} <span className="text-[11px]">· {plan ? PLAN_NAME[plan] : "upgrade"}</span>
                </span>
              );
            }
            return (
              <Link
                key={s.key}
                href={`/p/${project.slug}/${s.key}?${qs}`}
                aria-current={active ? "page" : undefined}
                className={cx("border-b-2 px-3 py-2 text-[13px] font-medium whitespace-nowrap", active ? "border-primary text-primary-ink" : "border-transparent text-fg-2 hover:text-fg")}
              >
                {s.label}
              </Link>
            );
          })}
        </nav>
      </div>
      <FilterBar
        timeframe={filters.timeframe}
        engines={filters.engines}
        topics={filters.topics}
        engineOptions={planEngines.data}
        topicOptions={topics.data ?? []}
        degraded={degraded}
        retentionDays={typeof ent(ents.data, "retention.rollups_days") === "number" ? (ent(ents.data, "retention.rollups_days") as number) : null}
        onChange={set}
      />
      {children}
    </div>
  );
}

const TIMEFRAMES: { key: Timeframe; label: string; supported: boolean }[] = [
  { key: "24h", label: "Last 24 hours", supported: false },
  { key: "7d", label: "Last 7 days", supported: true },
  { key: "30d", label: "Last 30 days", supported: true },
  { key: "90d", label: "Last 90 days", supported: true },
  { key: "custom", label: "Custom range…", supported: false },
];

/** Filter bar (FR-OVW-03, FR-NAV-01): timeframe · engines with health · topics. One refetch updates every widget. */
function FilterBar({
  timeframe,
  engines,
  topics,
  engineOptions,
  topicOptions,
  degraded,
  retentionDays,
  onChange,
}: {
  timeframe: Timeframe;
  engines: string[];
  topics: string[];
  engineOptions?: string[];
  topicOptions: { topic_id: string; label: string; prompt_count: number }[];
  degraded: Record<string, string>;
  retentionDays: number | null;
  onChange: (p: { timeframe?: Timeframe; engines?: string[]; topics?: string[] }) => void;
}) {
  const allEngines = engineOptions ?? ["perplexity", "google_aio", "chatgpt", "google_ai_mode", "gemini", "claude"];
  const btn = "inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-[12px] font-medium text-fg-2 hover:bg-surface-2";
  const toggle = (list: string[], all: string[], v: string, on: boolean) => {
    const base = list.length === 0 ? all : list;
    const next = on ? [...new Set([...base, v])] : base.filter((x) => x !== v);
    return next.length === all.length || next.length === 0 ? [] : next;
  };
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-6 py-2">
      <Menu.Root>
        <Menu.Trigger className={btn}>
          <Icon name="calendar" size={13} /> {TIMEFRAMES.find((t) => t.key === timeframe)?.label} <Icon name="chevronDown" size={12} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content align="start" sideOffset={4} className="z-50 w-64 rounded-lg border border-line bg-surface p-1 shadow-pop">
            {TIMEFRAMES.map((t) => (
              <Menu.Item
                key={t.key}
                disabled={!t.supported}
                onSelect={() => onChange({ timeframe: t.key })}
                className="flex cursor-pointer flex-col rounded-md px-2 py-1.5 text-[13px] text-fg outline-none data-[disabled]:cursor-not-allowed data-[disabled]:text-subtle data-[highlighted]:bg-surface-2"
              >
                {t.label}
                {!t.supported && (
                  <span className="text-[11px] text-muted">
                    {t.key === "custom" ? `Not available yet. Will be limited to your plan’s ${retentionDays ?? "—"}-day retention.` : "Not available yet — the API serves 7, 30 and 90 days."}
                  </span>
                )}
              </Menu.Item>
            ))}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>

      <Menu.Root>
        <Menu.Trigger className={btn}>
          <Icon name="engine" size={13} /> Engines: {engines.length === 0 ? `all ${allEngines.length}` : engines.length} <Icon name="chevronDown" size={12} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content align="start" sideOffset={4} className="z-50 min-w-[240px] rounded-lg border border-line bg-surface p-1 shadow-pop">
            {allEngines.map((e) => (
              <Menu.CheckboxItem
                key={e}
                checked={engines.length === 0 || engines.includes(e)}
                onSelect={(ev) => ev.preventDefault()}
                onCheckedChange={(on) => onChange({ engines: toggle(engines, allEngines, e, on) })}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-fg outline-none data-[highlighted]:bg-surface-2"
              >
                <span className="grid size-4 place-items-center rounded border border-line-strong">
                  <Menu.ItemIndicator>
                    <Icon name="check" size={11} />
                  </Menu.ItemIndicator>
                </span>
                <span className="flex-1">{engineLabel(e)}</span>
                <span className={cx("inline-flex items-center gap-1 text-[11px]", degraded[e] ? "text-warn" : "text-ok")}>
                  <Icon name={degraded[e] ? "alert" : "check"} size={11} />
                  {degraded[e] ? "degraded" : "healthy"}
                </span>
              </Menu.CheckboxItem>
            ))}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>

      <Menu.Root>
        <Menu.Trigger className={btn} disabled={topicOptions.length === 0}>
          <Icon name="target" size={13} /> Topic: {topics.length === 0 ? "all" : topics.length} <Icon name="chevronDown" size={12} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content align="start" sideOffset={4} className="z-50 min-w-[260px] rounded-lg border border-line bg-surface p-1 shadow-pop">
            {topicOptions.map((t) => (
              <Menu.CheckboxItem
                key={t.topic_id}
                checked={topics.length === 0 || topics.includes(t.topic_id)}
                onSelect={(ev) => ev.preventDefault()}
                onCheckedChange={(on) =>
                  onChange({
                    topics: toggle(
                      topics,
                      topicOptions.map((x) => x.topic_id),
                      t.topic_id,
                      on,
                    ),
                  })
                }
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] text-fg outline-none data-[highlighted]:bg-surface-2"
              >
                <span className="grid size-4 place-items-center rounded border border-line-strong">
                  <Menu.ItemIndicator>
                    <Icon name="check" size={11} />
                  </Menu.ItemIndicator>
                </span>
                <span className="flex-1">{t.label}</span>
                <span className="tnum text-[11px] text-muted">{t.prompt_count}</span>
              </Menu.CheckboxItem>
            ))}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
      <Pop trigger={<button className="ml-auto text-[12px] text-muted underline decoration-dotted underline-offset-4">Filters apply to every section</button>} align="end">
        Timeframe, engines and topics apply to every section of this project and are kept in the address, so a copied link opens the exact same view.
      </Pop>
    </div>
  );
}
