"use client";

import * as Menu from "@radix-ui/react-dropdown-menu";
import { skipToken, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { ApiError, unwrap } from "@/lib/api/errors";
import { rangeToday, serverRangeProblems, serverTopicProblem } from "@/lib/filters/custom-range";
import { analyticsQuery } from "@/lib/query/analytics-query";
import { getTopics } from "@/lib/api/projects";
import { getWorkspaceSummary } from "@/lib/api/workspaces";
import { SECTIONS } from "@/lib/command/grammar";
import { engineLabel } from "@/lib/engines";
import { minPlanFor, PLAN_NAME, type Tier } from "@/lib/plans/snapshot";
import { qk, STALE } from "@/lib/query/keys";
import { ent, useWorkspaceTimezone } from "@/lib/session";
import { filtersToQuery, type Timeframe } from "@/lib/stores/useFilterStore";
import { Icon } from "@/components/ui/Icon";
import { Pop } from "@/components/ui/Overlay";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { pauseLabel, pausedByDowngrade } from "@/lib/billing/plan-change";
import { ENGINE_AVAILABILITY_LABEL, engineAvailabilityPipLabel } from "@/lib/copy/engine-status";
import { PLAN_CHANGE_COPY } from "@/lib/copy/metrics";
import { CustomRangePicker } from "./CustomRangePicker";
import { useDegradedEngines } from "./useDegradedEngines";
import { useProjectEngineHealth } from "./useProjectEngineHealth";
import { useProject, useProjectFilters } from "./useProject";

/**
 * Sections a plan does not include render as DISABLED tabs naming the tier (FR-NAV-02). The
 * section → entitlement mapping is not stated in the docs; this one is recorded in docs/decisions.md.
 */
const SECTION_GATE: Partial<Record<string, { key: string; ok: (v: unknown) => boolean }>> = {
  attribution: { key: "integrations.gsc", ok: (v) => v === true },
  reports: { key: "share_links.enabled", ok: (v) => v !== false && v !== null && v !== undefined },
};

/** The plan's rollup retention as the picker needs it: a number of days, "unlimited", or null while it is not known (never assumed). */
const retentionOf = (v: unknown): number | "unlimited" | null => (typeof v === "number" ? v : v === "unlimited" ? "unlimited" : null);

export function ProjectChrome({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const { slug, project, loading, ents, projects, ws } = useProject();
  const { filters, set } = useProjectFilters(slug);
  const availability = useDegradedEngines(ws);
  // STORY-090 AC7/AC8: the project's own engine health (null until read, or when the read fails: then the narrowed global read below stands).
  const health = useProjectEngineHealth(ws, project?.id);
  const tz = useWorkspaceTimezone();
  // The Overview asks the scorecards; if the API refuses a custom range (400 with the reason and the field), the reason is read from that same cache entry and shown
  // beside the field. No request of its own: skipToken observes, it never fetches.
  const scorecards = useQuery({ queryKey: qk.scorecards(ws ?? "", project?.id ?? "", analyticsQuery(filters)), queryFn: skipToken, staleTime: STALE.scorecards });
  const rangeProblems = filters.timeframe === "custom" && scorecards.error instanceof ApiError && scorecards.error.status === 400 ? serverRangeProblems(scorecards.error.problem.details) : undefined;
  const topicProblem = scorecards.error instanceof ApiError && scorecards.error.status === 400 ? serverTopicProblem(scorecards.error.problem.details) : undefined;
  // The project's topic clusters (filter options): the same read and cache entry as the prompt matrix's topic chips.
  const topicOptions = useQuery({
    queryKey: qk.topics(ws ?? "", project?.id ?? ""),
    queryFn: async () => unwrap(await getTopics(project!.id)),
    enabled: !!ws && !!project,
    select: (d) => d.map((t) => ({ id: t.topic_id, label: t.label })),
  });
  // The plan's engine set (filter options) — the default Command Center summary, shared from cache.
  const planEngines = useQuery({
    queryKey: qk.summary(ws ?? ""),
    queryFn: async () => unwrap(await getWorkspaceSummary(ws!)),
    enabled: !!ws,
    staleTime: 60_000,
    select: (d) => d.engines.map((e) => e.engine_key),
  });

  if (loading) return <Skeleton className="m-6 h-24" />;
  if (!project)
    return (
      <div className="px-6 py-6">
        <ErrorState message="This project doesn’t exist in this workspace, or you don’t have access to it." />
      </div>
    );

  // The project's own health (GET /v1/projects/{id}/engine-health) is the authority when it has been read. Until then (or if the read fails) the global engine
  // status is narrowed to the engines this project can run (the plan's set); while that set is not known nothing is filtered, so a warning is never hidden on a guess.
  const runs = planEngines.data?.length ? new Set(planEngines.data) : null;
  const unavailableHere = health ? Object.keys(health.unavailable) : [];
  const degradedHere = health ? Object.keys(health.degraded) : Object.keys(availability.degraded).filter((e) => !runs || runs.has(e));
  const delayedHere = health ? [] : Object.keys(availability.delayed).filter((e) => !runs || runs.has(e));
  const status: { label: string; tone: string } =
    project.discovery_status === "running" || project.discovery_status === "pending"
      ? { label: "discovering", tone: "bg-info" }
      : project.status === "paused"
        ? { label: pauseLabel(project) ?? PLAN_CHANGE_COPY.pausedByPersonLabel, tone: "bg-subtle" }
        : unavailableHere.length
          ? { label: engineAvailabilityPipLabel("unavailable", unavailableHere.map((e) => engineLabel(e))), tone: "bg-critical" }
        : degradedHere.length
          ? { label: engineAvailabilityPipLabel("degraded", degradedHere.map((e) => engineLabel(e))), tone: "bg-warn" }
          : delayedHere.length
            ? { label: engineAvailabilityPipLabel("delayed", delayedHere.map((e) => engineLabel(e))), tone: "bg-warn" }
            : { label: "tracking", tone: "bg-positive" };
  const runId = search.get("run");
  const qs = filtersToQuery(filters);

  return (
    <div className="flex flex-col">
      <div className="border-b border-line bg-surface px-6 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <Menu.Root>
            <Menu.Trigger className="inline-flex items-center gap-1 text-ui text-muted hover:text-fg">
              Projects <Icon name="chevronDown" size={12} />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Content align="start" sideOffset={4} className="z-50 min-w-55 rounded-lg border border-line bg-surface p-1 shadow-pop">
                {projects.data?.map((p) => (
                  <Menu.Item key={p.id} asChild>
                    <Link href={`/p/${p.slug}/${pathname.split("/")[3] ?? "overview"}?${qs}`} className="block rounded-md px-2 py-1.5 text-ui text-fg outline-none data-[highlighted]:bg-surface-2">
                      {p.name}
                      {pausedByDowngrade(p) && <span className="ml-1 text-xs/inherit text-muted">· {PLAN_CHANGE_COPY.pausedByPlanLabel}</span>}
                    </Link>
                  </Menu.Item>
                ))}
              </Menu.Content>
            </Menu.Portal>
          </Menu.Root>
          <h1 className="text-lg font-semibold tracking-tight text-fg">{project.name}</h1>
          <Link
            href={runId ? `/p/${project.slug}/overview?${qs}&run=${runId}` : `/p/${project.slug}/overview?${qs}#scan-schedule`}
            className="inline-flex items-center gap-1.5 rounded-full border border-line px-2 py-0.5 text-xs/inherit text-fg-2 hover:bg-surface-2"
            title="Run detail"
          >
            <span className={cx("size-2 rounded-full", status.tone)} aria-hidden />
            {status.label}
          </Link>
          <span className="text-xs/inherit text-muted">{project.root_domain}</span>
        </div>
      </div>
      <div className="border-b border-line bg-surface-2 px-6">
        <nav aria-label="Project sections" className="-mb-px flex gap-0.5 overflow-x-auto">
          {SECTIONS.map((s) => {
            const gate = SECTION_GATE[s.key];
            const blocked = gate && !gate.ok(ent(ents.data, gate.key));
            const active = pathname.startsWith(`/p/${project.slug}/${s.key}`);
            if (blocked) {
              const plan = minPlanFor(gate!.key, gate!.ok as (v: unknown) => boolean) as Tier | null;
              return (
                <span key={s.key} aria-disabled className="inline-flex h-11 cursor-not-allowed items-center gap-1.5 border-b-2 border-transparent px-3 text-ui whitespace-nowrap text-subtle" title={plan ? `Requires the ${PLAN_NAME[plan]} plan` : "Not on your plan"}>
                  {s.label} <span className="text-2xs">· {plan ? PLAN_NAME[plan] : "upgrade"}</span>
                </span>
              );
            }
            return (
              <Link
                key={s.key}
                href={`/p/${project.slug}/${s.key}?${qs}`}
                aria-current={active ? "page" : undefined}
                className={cx("inline-flex h-11 items-center border-b-2 px-3 text-ui whitespace-nowrap", active ? "border-accent font-semibold text-fg" : "border-transparent font-medium text-fg-2 hover:text-fg")}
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
        engineOptions={planEngines.data}
        topics={filters.topics}
        topicOptions={topicOptions.data}
        topicProblem={topicProblem}
        degraded={health ? Object.fromEntries(Object.entries(health.degraded).map(([k, v]) => [k, v ?? ""])) : availability.degraded}
        delayed={health ? {} : availability.delayed}
        unavailable={health ? health.unavailable : {}}
        retentionDays={retentionOf(ent(ents.data, "retention.rollups_days"))}
        customRange
        today={rangeToday(tz)}
        serverProblems={rangeProblems}
        from={filters.from}
        to={filters.to}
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

/** Filter bar (FR-OVW-03, FR-NAV-01): timeframe · engines with health · topic clusters (STORY-090 AC8; no control while the project has none). One refetch updates every widget. */
export function FilterBar({
  timeframe,
  engines,
  engineOptions,
  topics = [],
  topicOptions,
  topicProblem,
  degraded,
  delayed = {},
  unavailable = {},
  serverProblems,
  retentionDays,
  customRange = false,
  from = "",
  to = "",
  today = new Date().toISOString().slice(0, 10),
  onChange,
}: {
  timeframe: Timeframe;
  engines: string[];
  engineOptions?: string[];
  /** STORY-090 AC8: the chosen topic-cluster ids; empty = all. */
  topics?: string[];
  /** The project's topic clusters; no control while there are none. */
  topicOptions?: { id: string; label: string }[];
  /** The API's 400 reason for the topic selection last applied, shown beside the field. */
  topicProblem?: string;
  degraded: Record<string, string>;
  /** EC-06 stage 4: the breaker is open while the catalog still says `active` (useDegradedEngines). */
  delayed?: Record<string, string>;
  /** STORY-090: engines the project's health read calls unavailable (the breaker is open, or the catalog disabled them), engine key -> since or null. */
  unavailable?: Record<string, string | null>;
  /** The API's 400 reasons for the range last applied, by the field each names (shown beside that field). */
  serverProblems?: { from?: string; to?: string; range?: string };
  retentionDays: number | "unlimited" | null;
  /** STORY-090 AC8/AC9: true only where the API accepts a date range (lib/api/availability `pendingContract`). Until then the item stays disabled and says so. */
  customRange?: boolean;
  from?: string;
  to?: string;
  /** The workspace's current day, `YYYY-MM-DD`: the latest selectable date, and the anchor of the retention window. */
  today?: string;
  onChange: (p: { timeframe?: Timeframe; engines?: string[]; topics?: string[]; from?: string; to?: string }) => void;
}) {
  const allEngines = engineOptions?.length ? engineOptions : ["perplexity", "google_aio", "chatgpt", "google_ai_mode", "gemini", "claude"];
  const btn = "inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-xs/inherit font-medium text-fg-2 hover:bg-surface-2";
  const toggle = (list: string[], all: string[], v: string, on: boolean) => {
    const base = list.length === 0 ? all : list;
    const next = on ? [...new Set([...base, v])] : base.filter((x) => x !== v);
    return next.length === all.length || next.length === 0 ? [] : next;
  };
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line bg-canvas px-6 py-2.5">
      <Menu.Root>
        <Menu.Trigger className={btn}>
          <Icon name="calendar" size={13} /> {TIMEFRAMES.find((t) => t.key === timeframe)?.label} <Icon name="chevronDown" size={12} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content align="start" sideOffset={4} className="z-50 w-64 rounded-lg border border-line bg-surface p-1 shadow-pop">
            {TIMEFRAMES.map((t) => (
              <Menu.Item
                key={t.key}
                disabled={t.key === "custom" ? !customRange : !t.supported}
                onSelect={() => onChange({ timeframe: t.key })}
                className="flex cursor-pointer flex-col rounded-md px-2 py-1.5 text-ui text-fg outline-none data-[disabled]:cursor-not-allowed data-[disabled]:text-subtle data-[highlighted]:bg-surface-2"
              >
                {t.label}
                {(t.key === "custom" ? !customRange : !t.supported) && (
                  <span className="text-2xs text-muted">
                    {t.key === "custom" ? `Not available yet. Will be limited to your plan’s ${retentionDays ?? "—"}${typeof retentionDays === "number" ? "-day" : ""} retention.` : "Not available yet — the API serves 7, 30 and 90 days."}
                  </span>
                )}
              </Menu.Item>
            ))}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>

      {customRange && timeframe === "custom" && (
        <CustomRangePicker key={`${from}|${to}`} from={from} to={to} retentionDays={retentionDays} today={today} serverProblems={serverProblems} onApply={(r) => onChange({ timeframe: "custom", from: r.from, to: r.to })} />
      )}

      <Menu.Root>
        <Menu.Trigger className={btn}>
          <Icon name="engine" size={13} /> Engines: {engines.length === 0 ? (engineOptions?.length ? `all ${allEngines.length}` : "all") : engines.length} <Icon name="chevronDown" size={12} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content align="start" sideOffset={4} className="z-50 min-w-60 rounded-lg border border-line bg-surface p-1 shadow-pop">
            {allEngines.map((e) => (
              <Menu.CheckboxItem
                key={e}
                checked={engines.length === 0 || engines.includes(e)}
                onSelect={(ev) => ev.preventDefault()}
                onCheckedChange={(on) => onChange({ engines: toggle(engines, allEngines, e, on) })}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-ui text-fg outline-none data-[highlighted]:bg-surface-2"
              >
                <span className="grid size-4 place-items-center rounded border border-line-strong">
                  <Menu.ItemIndicator>
                    <Icon name="check" size={11} />
                  </Menu.ItemIndicator>
                </span>
                <span className="flex-1">{engineLabel(e)}</span>
                <span className={cx("inline-flex items-center gap-1 text-2xs", e in unavailable ? "text-critical" : e in degraded || e in delayed ? "text-warn" : "text-ok")}>
                  <Icon name={e in unavailable || e in degraded || e in delayed ? "alert" : "check"} size={11} />
                  {ENGINE_AVAILABILITY_LABEL[e in unavailable ? "unavailable" : e in degraded ? "degraded" : e in delayed ? "delayed" : "healthy"]}
                  {e in unavailable && unavailable[e] && <span className="sr-only"> since {unavailable[e]}</span>}
                </span>
              </Menu.CheckboxItem>
            ))}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>

      {topicOptions && topicOptions.length > 0 && (
        <>
          <Menu.Root>
            <Menu.Trigger className={btn} aria-invalid={topicProblem ? true : undefined} aria-describedby={topicProblem ? "topic-problem" : undefined}>
              <Icon name="filter" size={13} /> Topics: {topics.length === 0 ? `all ${topicOptions.length}` : topics.length} <Icon name="chevronDown" size={12} />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Content align="start" sideOffset={4} className="z-50 min-w-60 rounded-lg border border-line bg-surface p-1 shadow-pop">
                {topicOptions.map((t) => (
                  <Menu.CheckboxItem
                    key={t.id}
                    checked={topics.length === 0 || topics.includes(t.id)}
                    onSelect={(ev) => ev.preventDefault()}
                    onCheckedChange={(on) => onChange({ topics: toggle(topics, topicOptions.map((o) => o.id), t.id, on) })}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-ui text-fg outline-none data-[highlighted]:bg-surface-2"
                  >
                    <span className="grid size-4 place-items-center rounded border border-line-strong">
                      <Menu.ItemIndicator>
                        <Icon name="check" size={11} />
                      </Menu.ItemIndicator>
                    </span>
                    <span className="flex-1">{t.label}</span>
                  </Menu.CheckboxItem>
                ))}
              </Menu.Content>
            </Menu.Portal>
          </Menu.Root>
          {topicProblem && (
            <p id="topic-problem" className="text-xs/inherit text-critical">
              {topicProblem}
            </p>
          )}
        </>
      )}

      <Pop trigger={<button className="ml-auto text-xs/inherit text-muted underline decoration-dotted underline-offset-4">Filters apply to every section</button>} align="end">
        Timeframe, engines and topics apply to every section of this project and are kept in the address, so a copied link opens the exact same view.
      </Pop>
    </div>
  );
}
