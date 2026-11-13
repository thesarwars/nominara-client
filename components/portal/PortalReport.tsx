"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { PortalOverview, PortalTab } from "@/lib/api/contract";
import { ApiError, unwrap } from "@/lib/api/errors";
import { engineLabel } from "@/lib/engines";
import { fmtDate, fmtPct, fmtScore } from "@/lib/format";
import { DataSourceTag } from "@/components/metrics";
import { Sparkline } from "@/components/metrics/Sparkline";
import { milestonePinIndexes } from "@/lib/charts/growth-map-marks";
import { Select } from "@/components/ui/Select";
import { EmptyState } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { portalLogoSrc } from "@/lib/theme/assets";
import { PortalFrame, PortalKpis } from "./PortalFrame";
import { PortalPanel } from "./PortalPanel";
import { usePortalReads } from "./portal-reads";
import { usePortalBeats } from "./usePortalBeats";

const TAB_LABEL: Record<PortalTab, string> = { overview: "Overview", growth_map: "Growth", matrix: "By engine", sources: "Sources", tasks: "Work done" };
const SOURCE_CLASS: Record<string, string> = { community_forum: "community", review_marketplace: "review market", developer_platform: "developer platform", encyclopedic: "encyclopedic", news_media: "news", blog: "blog", vendor_owned: "competitor-owned", academic: "academic", government: "government", other: "other" };

/**
 * The opened client report: frame, project switcher, KPI row, tabs. The client portal renders it with the share token's reads; the theme
 * editor renders the same component with labelled sample reads and the pending theme (STORY-097: the preview is the real tree, not a mock).
 * `beats` is true only for a real visitor: a preview must not report a view.
 */
export function PortalReport({ overview: o, timeframe: tf, onTimeframe: setTf, onGone, onGate, beats = true, landmark = true, logoSrc = portalLogoSrc }: { overview: PortalOverview; timeframe: string | undefined; onTimeframe: (tf: string) => void; onGone: () => void; onGate: () => void; beats?: boolean; landmark?: boolean; /** What may go in the logo <img>: the portal accepts only a data: URL; the editor also accepts its own stored path. */ logoSrc?: (url: string | null | undefined) => string | null }) {
  const [projectId, setProjectId] = useState<string | null>(null);
  const [tab, setTab] = useState<PortalTab>("overview");
  const p = o.projects.find((x) => x.id === projectId) ?? o.projects[0];
  if (!p) return null;
  const tabs = o.tabs;
  const active = tabs.includes(tab) ? tab : tabs[0]!;
  const tz = "UTC";
  return (
    <PortalFrame landmark={landmark} theme={{ ...o.theme, logo_url: logoSrc(o.theme.logo_url) }} agency={o.agency} title={`${p.name} — AI visibility`} subtitle={`Prepared by ${o.agency} · last ${o.timeframe}`} footer={p.footer} tz={tz}>
      <div className="flex flex-wrap items-center gap-2">
        {o.projects.length > 1 &&
          o.projects.map((x) => (
            <button key={x.id} type="button" aria-pressed={x.id === p.id} onClick={() => setProjectId(x.id)} className={cx("h-8 rounded-md px-3 text-ui", x.id === p.id ? "font-semibold" : "opacity-70")} style={x.id === p.id ? { background: "color-mix(in oklab, var(--pt-primary) 14%, transparent)" } : undefined}>
              {x.name}
            </button>
          ))}
        {!o.timeframe_locked && (
          <Select value={tf ?? o.timeframe} onChange={(e) => setTf(e.target.value)} aria-label="Timeframe" className="ml-auto">
            <option value="30d">Last 30 days</option>
            <option value="90d">Last 90 days</option>
          </Select>
        )}
      </div>
      <KpiRow projectId={p.id} timeframe={tf ?? o.timeframe} shared={tabs.includes("matrix")} visibility={p.visibility} delta={p.confidence === "low" ? null : p.delta} sentiment={p.sentiment} citations={p.citations} label={o.timeframe} />
      <nav className="nm-nav flex gap-1 border-b" style={{ borderColor: "color-mix(in oklab, var(--pt-fg) 12%, transparent)" }}>
        {tabs.map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} aria-current={t === active ? "page" : undefined} className="nm-button h-9 px-3 text-ui" style={t === active ? { borderBottom: "2px solid var(--pt-primary)", fontWeight: 600 } : { opacity: 0.7 }}>
            {TAB_LABEL[t]}
          </button>
        ))}
      </nav>
      {beats && <TabBeats tab={active} />}
      <TabBody tab={active} projectId={p.id} timeframe={tf ?? o.timeframe} hideCompetitors={o.hide_competitors} onGone={onGone} onGate={onGate} />
    </PortalFrame>
  );
}

/**
 * The KPI row. The blend renders only beside the engines it blends (the portal matrix read, shared with the By-engine tab). When the
 * agency has not shared that tab there is no per-engine set to show, so the Visibility figure is a dash rather than a bare blend.
 */
function KpiRow({ projectId, timeframe, shared, visibility, delta, sentiment, citations, label }: { projectId: string; timeframe: string; shared: boolean; visibility: number | null; delta: number | null; sentiment: number | null; citations: number | null; label: string }) {
  const reads = usePortalReads();
  const matrix = useQuery({ queryKey: [reads.scope, "matrix", projectId, timeframe], queryFn: async () => unwrap(await reads.matrix(projectId, timeframe)), enabled: shared });
  const [first, ...rest] = (matrix.data?.engines ?? []).map((e) => ({ key: e.engine_key, name: engineLabel(e.engine_key), score: e.visibility_score }));
  // Not shared, still loading, failed and empty are four different reasons the blend has no engines beside it; none of them is "not measured".
  const withheld = !shared ? "not_shared" : matrix.isError ? "error" : matrix.isPending ? "loading" : "none";
  return <PortalKpis visibility={{ score: visibility, engines: first ? [first, ...rest] : null }} withheld={withheld} delta={delta} sentiment={sentiment} citations={citations} timeframe={label} />;
}

/** Reports the tab being read (decision 71(c)). Mounted only inside the opened report, so nothing is sent before the gate. */
function TabBeats({ tab }: { tab: PortalTab }) {
  usePortalBeats(tab);
  return null;
}

const SUB = "nm-card rounded-lg border p-4 text-ui";
const BORDER = { borderColor: "color-mix(in oklab, var(--pt-fg) 12%, transparent)" };
type Panel = { projectId: string; timeframe: string; onGone: () => void; onGate: () => void };

function TabBody({ tab, projectId, timeframe, hideCompetitors, onGone, onGate }: { tab: PortalTab; projectId: string; timeframe: string; hideCompetitors: boolean; onGone: () => void; onGate: () => void }) {
  const panel = { projectId, timeframe, onGone, onGate };
  if (tab === "overview" || tab === "growth_map") return <TrendTab {...panel} competitors={tab === "growth_map"} hideCompetitors={hideCompetitors} />;
  if (tab === "tasks") return <TasksTab {...panel} />;
  if (tab === "sources") return <SourcesTab {...panel} />;
  return <MatrixTab {...panel} />;
}

function TrendTab({ projectId, timeframe, competitors, hideCompetitors, onGone, onGate }: Panel & { competitors: boolean; hideCompetitors: boolean }) {
  const reads = usePortalReads();
  const gm = useQuery({ queryKey: [reads.scope, "gm", projectId, timeframe], queryFn: async () => unwrap(await reads.growthMap(projectId, timeframe)) });
  return (
    <PortalPanel
      query={gm}
      onGone={onGone}
      onGate={onGate}
      isEmpty={(d) => !d.series.some((s) => s.points.some((x) => x.visibility_score !== null)) && d.milestones.length === 0}
      emptyTitle="No measurements in this period yet"
      emptyBody="Visibility is measured on a schedule; the first results will appear here once a run has completed."
    >
      {(d) => {
        const brand = d.series.find((s) => s.entity_type === "brand");
        return (
          <div className={SUB} style={BORDER}>
            <p className="mb-2 font-semibold">Visibility over time</p>
            {brand && <span className="nm-chart block"><Sparkline values={brand.points.map((x) => x.visibility_score)} label="Visibility Score" pins={milestonePinIndexes(brand.points, d.milestones, d.granularity, d.timeframe.timezone).map((p) => ({ index: p.index, label: p.title }))} /></span>}
            {competitors && (
              <ul className="mt-3 space-y-1">
                {d.series
                  .filter((s) => s.entity_type === "competitor")
                  .map((s) => (
                    <li key={s.series_id} className="flex justify-between opacity-80">
                      <span>{s.label}</span>
                      <span className="tnum">{fmtScore(s.points.at(-1)?.visibility_score ?? null)}</span>
                    </li>
                  ))}
              </ul>
            )}
            <ul className="mt-3 space-y-1">
              {d.milestones.map((m) => (
                <li key={m.milestone_id} className="flex gap-2">
                  <span className="tnum w-20 shrink-0 opacity-60">{fmtDate(m.occurred_at)}</span>
                  <span>{m.title}</span>
                </li>
              ))}
            </ul>
            {hideCompetitors && <p className="mt-2 text-2xs opacity-60">Competitor names are hidden in this view.</p>}
          </div>
        );
      }}
    </PortalPanel>
  );
}

function TasksTab({ projectId, onGone, onGate }: Panel) {
  const reads = usePortalReads();
  const tasks = useQuery({ queryKey: [reads.scope, "tasks", projectId], queryFn: async () => unwrap(await reads.tasks(projectId)) });
  return (
    <PortalPanel query={tasks} onGone={onGone} onGate={onGate} isEmpty={(d) => d.completed.length === 0 && d.open.length === 0} emptyTitle="No work recorded for this period yet" emptyBody="Completed work and open priorities will be listed here as they are recorded.">
      {(d) => (
        <div className="grid gap-4 md:grid-cols-2">
          <div className={SUB} style={BORDER}>
            <p className="mb-2 font-semibold">Completed this period ({d.completed.length})</p>
            <ul className="space-y-1">
              {d.completed.map((t) => (
                <li key={t.title}>
                  {t.title}
                  {t.measured && <span className="block text-xs/inherit opacity-70">{t.measured.delta > 0 ? "+" : ""}{t.measured.delta} visibility over {t.measured.window_days} days · {t.measured.caveat}</span>}
                </li>
              ))}
            </ul>
          </div>
          <div className={SUB} style={BORDER}>
            <p className="mb-2 font-semibold">Open priorities ({d.open.length})</p>
            <ul className="space-y-1">
              {d.open.map((t) => (
                <li key={t.title}>{t.title}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </PortalPanel>
  );
}

function MatrixTab({ projectId, timeframe, onGone, onGate }: Panel) {
  const reads = usePortalReads();
  const matrix = useQuery({ queryKey: [reads.scope, "matrix", projectId, timeframe], queryFn: async () => unwrap(await reads.matrix(projectId, timeframe)) });
  return (
    <PortalPanel query={matrix} onGone={onGone} onGate={onGate} isEmpty={(d) => d.engines.length === 0} emptyTitle="No engine results for this period yet" emptyBody="Each engine's result will appear here once it has been measured.">
      {(d) => (
        <div className={SUB} style={BORDER}>
          <table className="nm-table w-full">
            <caption className="sr-only">Visibility by engine</caption>
            <tbody className="tnum">
              {d.engines.map((e) => (
                <tr key={e.engine_key}>
                  <th scope="row" className="py-1 text-left font-normal">
                    {engineLabel(e.engine_key)} <DataSourceTag source={e.data_source} />
                  </th>
                  <td className="py-1 text-right font-semibold">{fmtScore(e.visibility_score)}</td>
                  <td className="py-1 text-right opacity-70">presence {fmtPct(e.presence_rate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </PortalPanel>
  );
}

function SourcesTab({ projectId, timeframe, onGone, onGate }: Panel) {
  const reads = usePortalReads();
  const sources = useQuery({ queryKey: [reads.scope, "sources", projectId, timeframe], queryFn: async () => unwrap(await reads.sources(projectId, timeframe)), retry: false });
  // A link locked to 24 hours has no source window (the index is 7, 30 or 90 days): the API refuses with validation_failed. That is a
  // fact about this link, not an outage, so it is said plainly and there is nothing to retry.
  if (sources.error instanceof ApiError && sources.error.problem.code === "validation_failed") return <EmptyState title="Sources are not available for this link" body="Sources are measured over 7, 30 or 90 days, and this link is locked to a shorter period." />;
  return (
    <PortalPanel query={sources} onGone={onGone} onGate={onGate} isEmpty={(d) => d.domains.length === 0} emptyTitle="No sources in this period yet" emptyBody="The sites AI engines cite will be listed here once enough answers have been captured.">
      {(d) => {
        // hide_costs drops the counts from the payload: a column with no figures is left out, never filled with zeros.
        const counts = d.domains.some((x) => x.citations !== undefined);
        const prompts = d.domains.some((x) => x.prompts !== undefined);
        return (
          <div className={SUB} style={BORDER}>
            <p className="mb-2 font-semibold">
              Where AI engines look · {fmtDate(d.window.from)} to {fmtDate(d.window.to)}
              {d.source_coverage !== null && <span className="ml-2 font-normal opacity-70 tnum">Source coverage {d.source_coverage}%</span>}
            </p>
            <table className="nm-table w-full">
              <caption className="sr-only">Sources cited by AI engines</caption>
              <thead>
                <tr className="text-left opacity-70">
                  <th scope="col" className="py-1 font-normal">Domain</th>
                  <th scope="col" className="py-1 font-normal">Type</th>
                  <th scope="col" className="py-1 text-right font-normal">Influence</th>
                  {counts && <th scope="col" className="py-1 text-right font-normal">Citations</th>}
                  {prompts && <th scope="col" className="py-1 text-right font-normal">Prompts</th>}
                  <th scope="col" className="py-1 text-right font-normal">Your brand</th>
                </tr>
              </thead>
              <tbody className="tnum">
                {d.domains.map((x) => (
                  <tr key={x.domain}>
                    <th scope="row" className="py-1 text-left font-normal">{x.domain}</th>
                    <td className="py-1">{SOURCE_CLASS[x.source_class] ?? x.source_class}</td>
                    <td className="py-1 text-right">{fmtPct(x.influence)}</td>
                    {counts && <td className="py-1 text-right">{x.citations ?? "—"}</td>}
                    {prompts && <td className="py-1 text-right">{x.prompts ?? "—"}</td>}
                    <td className="py-1 text-right">{x.brand_present === null || !x.verified_at ? "not verified" : x.brand_present ? "present" : "absent"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }}
    </PortalPanel>
  );
}
