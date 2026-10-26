"use client";

import { useState } from "react";
import { GROWTH_MAP_TIMEFRAMES, type GrowthMap, type GrowthMapTimeframe } from "@/lib/api/contract";
import { GrowthMapChart } from "@/lib/charts/GrowthMapChart";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { DataSourceTag } from "@/components/metrics";
import { engineLabel } from "@/lib/engines";
import { fmtDate, fmtDateTime, fmtScore, fmtSigned } from "@/lib/format";
import type { Tier } from "@/lib/plans/snapshot";
import { EntitlementGate } from "@/components/cost/EntitlementGate";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Pop } from "@/components/ui/Overlay";
import { EmptyState, ErrorState, PartialBanner, Skeleton } from "@/components/ui/States";

export interface ExportFooter {
  dataThrough: string;
  engines: string;
  timeframe: string;
  sampleSize: number;
  liveRatio: number | null;
  scoringVersion: string;
}

/** CSV with the NON-REMOVABLE methodology footer (ui-ux §4 "methodology travels with the number"). */
export function growthMapCsv(gm: GrowthMap, f: ExportFooter): string {
  const head = ["date", ...gm.series.map((s) => s.label)];
  const rows = (gm.series[0]?.points ?? []).map((p, i) => [p.d, ...gm.series.map((s) => (s.points[i]?.visibility_score ?? "") + "")]);
  const footer = [
    [],
    ["# Data through", f.dataThrough],
    ["# Engines", f.engines],
    ["# Timeframe", f.timeframe],
    ["# Sample size (answers)", String(f.sampleSize)],
    ["# Live-capture ratio", f.liveRatio === null ? "—" : f.liveRatio.toFixed(2)],
    ["# Scoring version", f.scoringVersion],
    ["# Note", METRIC_COPY.milestone_caveat],
  ];
  return [head, ...rows, ...footer].map((r) => r.map((c) => (/[,"]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n");
}

/**
 * Growth Map (FR-OVW-05): brand, every tracked competitor and the competitor MEDIAN, with
 * milestone pins and gaps drawn as gaps. One payload, a table equivalent, and an export that
 * carries the methodology footer and is gated by `exports.csv`.
 */
export function GrowthMapPanel({
  gm,
  loading,
  error,
  onRetry,
  timeZone,
  canExport,
  exportPlan,
  footer,
  fileName,
  timeframe,
  onTimeframe,
}: {
  gm: GrowthMap | undefined;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  timeZone: string;
  canExport: boolean;
  exportPlan: Tier | null;
  footer: ExportFooter | null;
  fileName: string;
  /** STORY-066 — the Growth Map's own window: the contract's six timeframes, granularity chosen by the server. */
  timeframe: GrowthMapTimeframe;
  onTimeframe: (timeframe: GrowthMapTimeframe) => void;
}) {
  const hourly = gm?.granularity === "hour";
  /**
   * A bucket label. An hour is an instant, shown in the workspace timezone; a day or week label is already a
   * workspace-local CALENDAR date, so it is printed as-is (formatting it in a zone west of UTC would show the day before).
   */
  const fmtBucket = (d: string) => (hourly ? fmtDateTime(d, timeZone) : fmtDate(d));
  const [table, setTable] = useState(false);
  const hasData = gm?.series[0]?.points.some((p) => p.visibility_score !== null) ?? false;

  const download = () => {
    if (!gm || !footer) return;
    const blob = new Blob([growthMapCsv(gm, footer)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <section id="growth-map" aria-labelledby="gm-h" className="rounded-lg border border-line bg-surface">
      <header className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
        <div className="flex items-center gap-3">
          <span className="grid size-8 place-items-center rounded-md border border-line bg-surface-2 text-fg-2">
            <Icon name="chart" size={15} />
          </span>
          <div>
            <h2 id="gm-h" className="text-[13px] font-semibold text-fg">
              Growth Map
            </h2>
            <Pop trigger={<button className="inline-flex items-center gap-1 text-xs text-muted">
                  <Icon name="info" size={12} /> {METRIC_COPY.milestone_caveat}
                </button>}>
              Milestone impacts compare the 14 days before and after an event. {METRIC_COPY.milestone_caveat}
            </Pop>
          </div>
        </div>
        <div className="flex flex-wrap items-start gap-2">
          <div role="group" aria-label="Growth Map timeframe" className="inline-flex overflow-hidden rounded-md border border-line">
            {GROWTH_MAP_TIMEFRAMES.map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={t === timeframe}
                onClick={() => onTimeframe(t)}
                className={`h-7 px-2 text-[12px] font-medium ${t === timeframe ? "bg-surface-2 text-fg" : "text-fg-2 hover:bg-surface-2"}`}
              >
                {t}
              </button>
            ))}
          </div>
          <Button size="sm" aria-pressed={table} onClick={() => setTable((t) => !t)} disabled={!hasData}>
            <Icon name="table" size={13} /> {table ? "Chart" : "Table"}
          </Button>
          {canExport ? (
            <Button size="sm" onClick={download} disabled={!hasData}>
              <Icon name="download" size={13} /> Export — free
            </Button>
          ) : (
            <EntitlementGate plan={exportPlan}>
              <Icon name="download" size={13} /> Export
            </EntitlementGate>
          )}
        </div>
      </header>
      <div className="space-y-3 p-4">
        {loading ? (
          <Skeleton className="h-[300px] w-full" />
        ) : error ? (
          <ErrorState message={error} onRetry={onRetry} />
        ) : !gm || !hasData ? (
          <EmptyState title="No measurements yet" body="The Growth Map draws from the first completed scan. Days without a measurement stay empty — they are never filled in." />
        ) : (
          <>
            {gm.annotations.data_gaps.map((g) => (
              <PartialBanner key={`${g.from}-${g.to}`}>
                Gap {fmtBucket(g.from)}–{fmtBucket(g.to)}: {g.engines.map((e) => engineLabel(e)).join(", ")} {g.reason === "engine_unavailable" ? "unavailable" : "not captured"}. Shown as a gap, not filled in.
              </PartialBanner>
            ))}
            {/* STORY-066 AC5/AC12 — the two annotation layers, in words, beside the rules the chart draws. */}
            {gm.annotations.cadence_changes.map((c) => (
              <p key={`cadence-${c.at}`} role="note" className="text-[12px] text-fg-2">
                Capture cadence changed from {c.from.replace("_", " ")} to {c.to.replace("_", " ")} on {fmtBucket(c.at)}. More or fewer points from here is a change in how often we measure, not a trend.
              </p>
            ))}
            {gm.annotations.scoring_version_changes.map((v) => (
              <p key={`version-${v.at}`} role="note" className="text-[12px] text-fg-2">
                Scoring version changed from {v.from} to {v.to} on {fmtBucket(v.at)}. Values either side of the line were scored by different versions.
              </p>
            ))}
            <p id="gm-desc" className="sr-only">
              {gm.series[0]?.label}: {fmtScore(gm.summary.visibility_start)} to {fmtScore(gm.summary.visibility_end)}
              {gm.summary.visibility_delta !== null ? ` (${fmtSigned(gm.summary.visibility_delta)})` : ""} from {gm.timeframe.from} to {gm.timeframe.to}. Use the Table button for every value.
            </p>
            {table ? (
              <div className="max-h-[340px] overflow-auto rounded-md border border-line">
                <table className="w-full text-[12px]" aria-describedby="gm-desc">
                  <caption className="sr-only">Growth Map values by {gm.granularity}</caption>
                  <thead className="sticky top-0 bg-surface text-left text-muted">
                    <tr>
                      <th className="px-3 py-1.5 font-medium">Date</th>
                      {gm.series.map((s) => (
                        <th key={s.series_id} className="px-3 py-1.5 font-medium">
                          {s.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="tnum divide-y divide-line">
                    {gm.series[0]!.points.map((p, i) => (
                      <tr key={p.d}>
                        <td className="px-3 py-1">{fmtBucket(p.d)}</td>
                        {gm.series.map((s) => (
                          <td key={s.series_id} className="px-3 py-1">
                            {fmtScore(s.points[i]?.visibility_score)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <GrowthMapChart data={gm} describedBy="gm-desc" timeZone={timeZone} />
            )}
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-fg-2" aria-label="Legend">
              {gm.series.map((s) => (
                <li key={s.series_id} className="inline-flex items-center gap-1.5">
                  <svg width="18" height="6" aria-hidden>
                    <line x1="0" y1="3" x2="18" y2="3" stroke="currentColor" strokeWidth={s.color_role === "primary" ? 2.4 : 1.6} strokeDasharray={s.color_role === "comparison" ? "5 3" : s.color_role === "baseline" ? "2 2" : undefined} />
                  </svg>
                  {s.label}
                  {s.entity_type === "brand" && " (you)"}
                  <DataSourceTag source={s.data_source} />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
