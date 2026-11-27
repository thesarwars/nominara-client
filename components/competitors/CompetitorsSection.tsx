"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { Displacement } from "@/lib/api/contract";
import type { CompetitorRow } from "@/lib/api/contract";
import { createRecoveryPlan, dismissDisplacement, getCompetitorPanel, getDisplacementFeed, restoreDisplacement, trackCompetitor, untrackCompetitor, type DisplacementKind } from "@/lib/api/competitors";
import { unwrap } from "@/lib/api/errors";
import { listPrompts } from "@/lib/api/prompts";
import { engineLabel } from "@/lib/engines";
import { ROW_PAD, useDensity } from "@/lib/design/density";
import { fmtPct, fmtScore } from "@/lib/format";
import { minPlanFor, PLAN_NAME } from "@/lib/plans/snapshot";
import { qk } from "@/lib/query/keys";
import { useWalletSink, useWorkspaceTimezone } from "@/lib/session";
import { BlendedInline, DataSourceTag, MetricLabel, type BlendEngine, type NonEmpty } from "@/components/metrics";
import { useProject, useProjectFilters } from "@/components/project/useProject";
import { useToasts } from "@/components/feedback/toast";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { RowMenu } from "@/components/ui/RowMenu";
import { Select } from "@/components/ui/Select";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { AddCompetitor } from "./AddCompetitor";
import { DisplacementCard } from "./DisplacementCard";
import { SideBySide } from "./SideBySide";

const KIND_LABEL: Record<DisplacementKind, string> = { presence_lost: "Presence lost", position_lost: "Position lost", recommendation_lost: "Recommendation lost", render_downgraded: "Render downgraded" };

const NOT_MEASURED = "Not measured: this entity is detected but not tracked, so it has no tracked score.";

/** The per-engine set behind a blend; null when the panel has no engines, in which case no blend is shown. */
function blendEngines(engines: string[], per: Record<string, number | null | undefined>): NonEmpty<BlendEngine> | null {
  const [first, ...rest] = engines.map((e) => ({ key: e, name: engineLabel(e), score: per[e] ?? null }));
  return first ? [first, ...rest] : null;
}

type SortKey = "blended" | "sov" | "sentiment" | "citation_share" | "h2h_win_rate" | "label";

/**
 * Competitors & Displacement — /p/{project}/competitors (page-inventory §7, D1): who beats me — and
 * who took my slot, where, with what?
 */
export function CompetitorsSection() {
  const density = useDensity("general");
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const { slug, project, ws } = useProject();
  const { filters } = useProjectFilters(slug);
  const sink = useWalletSink(ws);
  const pid = project?.id ?? "";
  const enabled = !!ws && !!project;
  const tz = useWorkspaceTimezone();
  const q = { timeframe: ["7d", "30d", "90d"].includes(filters.timeframe) ? filters.timeframe : "30d", engines: filters.engines.join(","), ...(filters.topics.length ? { topics: filters.topics.join(",") } : {}) };

  const panel = useQuery({ queryKey: qk.competitors(ws ?? "", pid, q), queryFn: async () => unwrap(await getCompetitorPanel(pid, q), sink), enabled, placeholderData: (p) => p });
  const [kindF, setKindF] = useState<DisplacementKind | "">("");
  const [showDismissed, setShowDismissed] = useState(false);
  // Kind and dismissed are the API's filters, so they are part of the key; engine stays a view filter over the same payload.
  const disp = useQuery({
    queryKey: qk.displacements(ws ?? "", pid, { kind: kindF, includeDismissed: showDismissed }),
    queryFn: async () => unwrap(await getDisplacementFeed(pid, { ...(kindF ? { kind: kindF } : {}), includeDismissed: showDismissed })),
    enabled,
    placeholderData: (p) => p,
  });
  // The served displacement row names its prompt by id only; the words come from the prompt list.
  const promptList = useQuery({ queryKey: qk.prompts(ws ?? "", pid), queryFn: async () => unwrap(await listPrompts(pid)), enabled });
  const promptText = useMemo(() => new Map((promptList.data?.prompts ?? []).map((p) => [p.id, p.text])), [promptList.data]);

  const [view, setView] = useState<"engine" | "blended">("engine");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "blended", desc: true });
  const [engineF, setEngineF] = useState("");
  const [showRecovered, setShowRecovered] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const [compare, setCompare] = useState<Displacement | null>(null);
  const [planned, setPlanned] = useState<string[]>([]);
  const focus = search.get("displacement");

  useEffect(() => {
    if (focus && disp.data) document.getElementById(`disp-${focus}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [focus, disp.data]);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: qk.competitors(ws ?? "", pid) });
    qc.invalidateQueries({ queryKey: qk.growthMap(ws ?? "", pid) });
    qc.invalidateQueries({ queryKey: qk.scorecards(ws ?? "", pid) });
  };
  const track = useMutation({
    mutationFn: async (r: CompetitorRow) => unwrap(await trackCompetitor(pid, r.label, r.root_domain)),
    onSuccess: (res, r) => {
      invalidate();
      push({ title: `Now tracking ${r.label}`, body: `${res.backfilled_days} days backfilled from stored answers — free, no new captures. Noted on the Growth Map.` });
    },
    onError: (e: Error) => push({ title: "Couldn't track that competitor", body: e.message, tone: "critical" }),
  });
  const untrack = useMutation({ mutationFn: async (r: CompetitorRow) => unwrap(await untrackCompetitor(pid, r.entity_id!)), onSuccess: invalidate });
  const plan = useMutation({
    mutationFn: async (d: Displacement) => unwrap(await createRecoveryPlan(d.id)),
    onSuccess: (tasks, d) => {
      setPlanned((x) => [...x, d.id]);
      qc.invalidateQueries({ queryKey: qk.tasks(ws ?? "", pid) });
      qc.invalidateQueries({ queryKey: qk.actionItems(ws ?? "") });
      push({ title: `Recovery plan: ${tasks.length} tasks`, body: "Linked to this loss in the Action Plan.", href: `/p/${slug}/plan` });
    },
  });
  const dismiss = useMutation({ mutationFn: async (d: Displacement) => unwrap(await dismissDisplacement(d.id)), onSuccess: () => qc.invalidateQueries({ queryKey: qk.displacements(ws ?? "", pid) }) });
  const restore = useMutation({
    mutationFn: async (d: Displacement) => unwrap(await restoreDisplacement(d.id)),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.displacements(ws ?? "", pid) }),
    onError: (e: Error) => push({ title: "Couldn't restore that loss", body: e.message, tone: "critical" }),
  });

  const rows = useMemo(() => {
    const all = panel.data?.rows ?? [];
    const val = (r: CompetitorRow) => (sort.key === "label" ? r.label : (r[sort.key] as number | null));
    const tracked = all.filter((r) => r.tracked);
    tracked.sort((a, b) => {
      const x = val(a);
      const y = val(b);
      if (typeof x === "string" && typeof y === "string") return sort.desc ? y.localeCompare(x) : x.localeCompare(y);
      return (sort.desc ? -1 : 1) * (((x as number | null) ?? -1) - ((y as number | null) ?? -1));
    });
    return [...tracked, ...all.filter((r) => !r.tracked)];
  }, [panel.data, sort]);

  // A loss is only defensible as a stored capture: a row with no before or after capture reference is never drawn.
  const evidenced = (disp.data ?? []).filter((d) => !!d.before_result_id && !!d.after_result_id);
  const feed = evidenced.filter((d) => (!engineF || d.engine_key === engineF) && (showRecovered || !d.recovered_at)).sort((a, b) => b.impact_score - a.impact_score);
  const shown = showAll || focus ? feed : feed.slice(0, 3);
  const atCap = panel.data ? panel.data.competitors_cap !== null && panel.data.tracked_count >= panel.data.competitors_cap : false;
  const capPlan = minPlanFor("competitors.max_per_project", (v) => typeof v === "number" && v > (panel.data?.competitors_cap ?? 0));

  const th = (key: SortKey, label: React.ReactNode, name: string, cls = "") => (
    <th scope="col" className={cx("px-2 py-2.5 font-medium", cls)} aria-sort={sort.key === key ? (sort.desc ? "descending" : "ascending") : "none"}>
      <span className="inline-flex items-center gap-0.5">
        {label}
        <button
          type="button"
          aria-label={`Sort by ${name}`}
          onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : true }))}
          className={cx("grid size-6 place-items-center rounded hover:bg-surface-2 hover:text-fg", sort.key === key ? "text-fg" : "text-subtle")}
        >
          <Icon name="chevronDown" size={11} className={sort.key === key && !sort.desc ? "rotate-180" : ""} />
        </button>
      </span>
    </th>
  );

  if (!project || !ws) return <Skeleton className="m-6 h-96" />;

  return (
    <div className="mx-auto w-full max-w-page space-y-4 px-6 py-6">
      <section aria-labelledby="cp-h" className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <div className="flex flex-col gap-1.5">
          <p className="font-mono text-2xs tracking-widest text-muted uppercase">
            Competitors ·{" "}
            <span className="tnum">
              {panel.data ? (
                <>
                  <span className="font-semibold text-fg">{panel.data.tracked_count}</span> of {panel.data.competitors_cap ?? "—"} tracked
                </>
              ) : (
                "—"
              )}
            </span>
          </p>
          <h1 id="cp-h" className="text-3xl leading-tight font-semibold tracking-tight text-fg">
            Who beats you — and who took your slot
          </h1>
        </div>
        <Select aria-label="View" value={view} onChange={(e) => setView(e.target.value as "engine" | "blended")} className="ml-auto">
          <option value="engine">Per engine</option>
          <option value="blended">Blended only</option>
        </Select>
      </section>

      <section aria-label="Competitive position" className="overflow-hidden rounded-lg border border-line bg-surface">
        {panel.isLoading ? (
          <Skeleton className="m-4 h-48" />
        ) : panel.isError ? (
          <ErrorState message={panel.error.message} onRetry={() => panel.refetch()} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-215 text-ui" aria-label="Competitive position">
              <thead className="border-b border-line bg-canvas text-left font-mono text-2xs tracking-wider text-muted uppercase">
                <tr>
                  {th("label", "Entity", "entity")}
                  {th("blended", "Blended", "blended score", "text-right")}
                  {view === "engine" &&
                    panel.data!.engines.map((e) => (
                      <th key={e} scope="col" className="px-2 py-2.5 text-right font-medium">
                        {engineLabel(e)} <DataSourceTag source={panel.data!.engine_data_source[e]} />
                      </th>
                    ))}
                  {th("sov", <MetricLabel k="share_of_voice" />, "share of voice", "text-right")}
                  {th("sentiment", <MetricLabel k="sentiment" />, "sentiment", "text-right")}
                  {th("citation_share", "Citation share", "citation share", "text-right")}
                  {th("h2h_win_rate", "Head-to-head win", "head-to-head win rate", "text-right")}
                  <th className="w-28" aria-label="Actions" />
                </tr>
              </thead>
              <tbody className="tnum divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.label} className={cx(!r.tracked && "bg-canvas text-muted")}>
                    <td className={cx("px-2", ROW_PAD[density])}>
                      <span className={cx("font-semibold", r.is_brand ? "text-primary-ink" : r.tracked ? "text-fg" : "text-fg-2")}>{r.label}</span>
                      {r.is_brand && <span className="ml-1 text-muted">(you)</span>}
                      {!r.tracked && <span className="block font-mono text-2xs text-muted">detected, not tracked · {r.appearances} appearances</span>}
                    </td>
                    <td className={cx("min-w-44 px-3 text-right font-semibold text-fg", ROW_PAD[density])} title={r.tracked ? undefined : NOT_MEASURED}>
                      {(() => {
                        const set = blendEngines(panel.data!.engines, r.per_engine);
                        return set ? <BlendedInline score={r.blended} engines={set} /> : "—";
                      })()}
                    </td>
                    {view === "engine" &&
                      panel.data!.engines.map((e) => (
                        <td key={e} className={cx("px-2 text-right font-mono", ROW_PAD[density])} title={r.tracked ? undefined : NOT_MEASURED}>
                          {fmtScore(r.per_engine[e])}
                        </td>
                      ))}
                    <td className={cx("px-2 text-right font-mono", ROW_PAD[density])}>{fmtPct(r.sov, 1)}</td>
                    <td className={cx("px-2 text-right font-mono", ROW_PAD[density])}>{r.sentiment === null ? "—" : Math.round(r.sentiment)}</td>
                    <td className={cx("px-2 text-right font-mono", ROW_PAD[density])}>{fmtPct(r.citation_share, 1)}</td>
                    <td className={cx("px-2 text-right font-mono", ROW_PAD[density])}>{r.is_brand ? "—" : fmtPct(r.h2h_win_rate)}</td>
                    <td className="px-2 py-2 text-right">
                      {!r.tracked ? (
                        <Button size="sm" onClick={() => track.mutate(r)} disabled={atCap || track.isPending} title={atCap ? `Tracking limit reached${capPlan ? ` — the ${PLAN_NAME[capPlan]} plan allows more` : ""}` : "Backfills history from stored answers — free"}>
                          <Icon name="plus" size={13} /> Track — free
                        </Button>
                      ) : !r.is_brand ? (
                        <RowMenu label={`Actions for ${r.label}`} actions={[{ label: "Stop tracking", tone: "critical", onSelect: () => untrack.mutate(r) }]} />
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="px-4 pb-4">
          <AddCompetitor
            ws={ws}
            projectId={pid}
            tracked={(panel.data?.rows ?? []).filter((r) => r.tracked).map((r) => r.label)}
            onTracked={(name) => {
              invalidate();
              push({ title: `Now tracking ${name}`, body: "History is backfilled from stored answers — free, no new captures. Noted on the Growth Map." });
            }}
          />
        </div>
      </section>
      <p className="rounded-lg border border-line bg-info-bg px-2.5 py-2.5 text-ui text-info">ⓘ Adding or removing a tracked competitor changes the share-of-voice denominator, so it is marked on the Growth Map — a configuration change is never shown as performance.</p>

      <section aria-labelledby="df-h" className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="df-h" className="inline-flex items-center gap-1.5 font-mono text-ui font-medium tracking-widest text-fg-2 uppercase">
            <Icon name="flag" size={14} className="text-critical" /> Displacement feed
          </h2>
          <span className="text-ui text-muted">{disp.data ? `${evidenced.filter((d) => !d.recovered_at && !d.dismissed_at).length} open losses in the last 30 days, ranked by impact` : ""}</span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Select aria-label="Engine" value={engineF} onChange={(e) => setEngineF(e.target.value)}>
              <option value="">All engines</option>
              {[...new Set(evidenced.map((d) => d.engine_key))].map((e) => (
                <option key={e} value={e}>
                  {engineLabel(e)}
                </option>
              ))}
            </Select>
            <Select aria-label="Kind" value={kindF} onChange={(e) => setKindF(e.target.value as DisplacementKind | "")}>
              <option value="">All kinds</option>
              {(Object.keys(KIND_LABEL) as DisplacementKind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </Select>
            <label className="inline-flex items-center gap-1.5 text-xs/inherit text-fg-2">
              <input type="checkbox" checked={showRecovered} onChange={(e) => setShowRecovered(e.target.checked)} /> Show recovered
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs/inherit text-fg-2">
              <input type="checkbox" checked={showDismissed} onChange={(e) => setShowDismissed(e.target.checked)} /> Show dismissed
            </label>
          </div>
        </div>
        {disp.isLoading ? (
          <Skeleton className="h-56 w-full" />
        ) : disp.isError ? (
          <ErrorState message={disp.error.message} onRetry={() => disp.refetch()} />
        ) : feed.length === 0 ? (
          <div className="rounded-lg border border-line bg-surface">
            <EmptyState title="No losses in this window" body="When an engine stops recommending you, the loss lands here with who took the slot and why." />
          </div>
        ) : (
          <>
            {shown.map((d) => (
              <DisplacementCard
                key={d.id}
                d={d}
                promptText={promptText.get(d.prompt_id) ?? null}
                slug={slug}
                highlighted={focus === d.id}
                planCreated={planned.includes(d.id)}
                busy={plan.isPending || dismiss.isPending || restore.isPending}
                timeZone={tz}
                onPlan={() => plan.mutate(d)}
                onCompare={() => setCompare(d)}
                onDismiss={() => dismiss.mutate(d)}
                onRestore={() => restore.mutate(d)}
              />
            ))}
            {feed.length > shown.length && (
              <Button onClick={() => setShowAll(true)}>
                All {feed.length} losses <Icon name="arrowRight" size={13} />
              </Button>
            )}
            {focus && (
              <button type="button" className="text-xs/inherit text-muted hover:underline" onClick={() => router.replace(pathname)}>
                Clear selection
              </button>
            )}
          </>
        )}
      </section>
      <SideBySide ws={ws} d={compare} promptText={compare ? (promptText.get(compare.prompt_id) ?? null) : null} timeZone={tz} onClose={() => setCompare(null)} />
    </div>
  );
}
