"use client";

import { useEffect, useRef, useState } from "react";
import type uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import type { GrowthMap, Milestone } from "@/lib/api/contract";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { cssVar, rampColor } from "@/lib/design/ramp";
import { fmtDate, fmtDateTime, fmtScore } from "@/lib/format";
import { gapBand, pinSeconds, pointLabel, pointSeconds } from "./growth-map-marks";
import { MilestonePin } from "./MilestonePin";
import { seriesStyle } from "./seriesStyle";

/**
 * The ONLY place uPlot is called (ui-ux §7). Enforces the conventions: brand solid, competitors
 * dashed, the median baseline dotted; null days are gaps — never bridged — with a dashed marker and
 * the documented reason; milestone pins open their measured impact WITH the caveat.
 *
 * STORY-066: the x axis follows the payload's granularity (an hour is an instant, a day or week a date); the three
 * configuration kinds are low-emphasis pins (MilestonePin); a cadence change and a scoring-version boundary are thin
 * vertical rules, so neither reads as a trend break.
 */
export function GrowthMapChart({ data, describedBy, timeZone }: { data: GrowthMap; describedBy: string; timeZone: string }) {
  const host = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  const [pins, setPins] = useState<{ m: Milestone; left: number }[]>([]);
  const [openPin, setOpenPin] = useState<string | null>(null);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    let ro: ResizeObserver | null = null;
    (async () => {
      const { default: UPlot } = await import("uplot");
      if (cancelled || !host.current) return;
      const g = data.granularity;
      const xs = data.series[0]?.points.map((p) => pointSeconds(p.d, g)) ?? [];
      const ys = data.series.map((s) => s.points.map((p) => p.visibility_score));
      const from = pointSeconds(data.timeframe.from, g);
      const to = pointSeconds(data.timeframe.to, g);
      // An hourly window is a day by construction (half an hour of margin); a single-DAY window is padded so its one point is not on the edge.
      const xRange: [number, number] = g === "hour" ? [from - 1800, to + 1800] : to - from < 86400 ? [from - 3 * 86400, to + 86400] : [from, to];
      const sparse = (ys[0] ?? []).filter((v) => v !== null).length < 3;
      // Dates in the workspace timezone, never the browser locale; an hourly chart shows the time as well.
      // A day or week tick is a calendar date, never shifted by the zone (`pointLabel`).
      const fmtX = (seconds: number) => (g === "hour" ? fmtDateTime(new Date(seconds * 1000).toISOString(), timeZone) : fmtDate(new Date(seconds * 1000).toISOString(), "UTC"));
      // A pin sits on the point of the workspace-local day (or week bucket) it happened in; an hourly pin at its instant.
      const buckets = data.series[0]?.points.map((p) => p.d) ?? [];
      const placePins = (u: uPlot) =>
        data.milestones
          .map((m) => ({ m, left: u.valToPos(pinSeconds(m.occurred_at, g, timeZone, buckets), "x") + u.over.offsetLeft }))
          .filter((p) => Number.isFinite(p.left));
      let comp = 0;
      const series: uPlot.Series[] = [
        { value: (_u, v) => (v === null || v === undefined ? "—" : fmtX(v)) },
        ...data.series.map((s): uPlot.Series => {
          const color = s.color_role === "primary" ? rampColor(0) : s.color_role === "baseline" ? rampColor(7) : rampColor(1 + (comp++ % 6));
          const style = seriesStyle(s.color_role);
          return {
            label: s.label,
            stroke: color,
            width: style.width,
            dash: style.dash,
            spanGaps: style.spanGaps,
            points: { show: sparse, size: 6 },
            value: (_u, v) => (v === null || v === undefined ? "—" : fmtScore(v)),
          };
        }),
      ];
      const gapFill = cssVar("--n-warn-bg");
      const gapStroke = cssVar("--n-warn");
      const grid = cssVar("--n-line");
      const axis = cssVar("--n-muted");
      const rule = cssVar("--n-muted");
      const opts: uPlot.Options = {
        // Dates are always formatted by our formatter in the workspace timezone, never the browser locale.
        fmtDate: () => (d: Date) => fmtX(d.getTime() / 1000),
        width: host.current.clientWidth,
        height: 300,
        series,
        scales: {
          // The x range is the payload's own window (padded when it is a single day), never auto-fitted.
          x: { time: true, range: () => [xRange[0], xRange[1]] },
          y: { range: [0, 100] },
        },
        axes: [
          { stroke: axis, grid: { stroke: grid, width: 1 }, ticks: { stroke: grid }, values: (_u, vals) => vals.map((v) => fmtX(v)) },
          { stroke: axis, grid: { stroke: grid, width: 1 }, ticks: { stroke: grid }, size: 40 },
        ],
        legend: { show: false },
        cursor: { drag: { x: false, y: false } },
        hooks: {
          drawClear: [
            (u) => {
              // Data-gap bands with their reason (annotations.data_gaps).
              const ctx = u.ctx;
              for (const gap of data.annotations.data_gaps) {
                const [b0, b1] = gapBand(gap, data.granularity);
                const x0 = u.valToPos(b0, "x", true);
                const x1 = u.valToPos(b1, "x", true);
                ctx.save();
                ctx.fillStyle = gapFill;
                ctx.fillRect(x0, u.bbox.top, Math.max(x1 - x0, 2), u.bbox.height);
                ctx.restore();
              }
            },
          ],
          draw: [
            (u) => {
              // A dashed marker across each gap in the brand series: visibly "not measured", never a line through it.
              const ctx = u.ctx;
              const brand = ys[0] ?? [];
              ctx.save();
              ctx.strokeStyle = gapStroke;
              ctx.setLineDash([3, 4]);
              ctx.lineWidth = 1.5;
              for (let i = 1; i < brand.length; i++) {
                if (brand[i] !== null || brand[i - 1] === null) continue;
                let j = i;
                while (j < brand.length && brand[j] === null) j++;
                if (j >= brand.length) break;
                ctx.beginPath();
                ctx.moveTo(u.valToPos(xs[i - 1]!, "x", true), u.valToPos(brand[i - 1]!, "y", true));
                ctx.lineTo(u.valToPos(xs[j]!, "x", true), u.valToPos(brand[j]!, "y", true));
                ctx.stroke();
              }
              ctx.restore();
              // STORY-066 AC5/AC12 — a thin dotted rule at each cadence change and scoring-version boundary.
              ctx.save();
              ctx.strokeStyle = rule;
              ctx.setLineDash([1, 3]);
              ctx.lineWidth = 1;
              for (const a of [...data.annotations.cadence_changes, ...data.annotations.scoring_version_changes]) {
                const x = u.valToPos(pointSeconds(a.at, data.granularity), "x", true);
                ctx.beginPath();
                ctx.moveTo(x, u.bbox.top);
                ctx.lineTo(x, u.bbox.top + u.bbox.height);
                ctx.stroke();
              }
              ctx.restore();
            },
          ],
          setCursor: [(u) => setHover(u.cursor.idx ?? null)],
          ready: [(u) => setPins(placePins(u))],
        },
      };
      plot.current = new UPlot(opts, [xs, ...ys] as uPlot.AlignedData, host.current);
      performance.mark("nm:growth-map:rendered");
      ro = new ResizeObserver(() => {
        if (host.current && plot.current) {
          plot.current.setSize({ width: host.current.clientWidth, height: 300 });
          const u = plot.current;
          setPins(placePins(u));
        }
      });
      ro.observe(host.current);
    })();
    return () => {
      cancelled = true;
      ro?.disconnect();
      plot.current?.destroy();
      plot.current = null;
    };
  }, [data, timeZone]);

  return (
    <div className="relative">
      <div ref={host} aria-describedby={describedBy} role="img" aria-label="Growth Map: Visibility Score over time for your brand, each tracked competitor and the competitor median" />
      {pins.map(({ m, left }) => (
        <MilestonePin key={m.milestone_id} m={m} left={left} timeZone={timeZone} granularity={data.granularity} open={openPin === m.milestone_id} onToggle={() => setOpenPin((o) => (o === m.milestone_id ? null : m.milestone_id))} />
      ))}
      <p className="tnum min-h-5 text-[12px] text-fg-2" aria-hidden>
        {hover !== null && data.series[0]?.points[hover] ? (
          <>
            <span className="font-medium text-fg">{pointLabel(data.series[0].points[hover]!.d, data.granularity, timeZone)}</span>
            {data.series.map((s) => (
              <span key={s.series_id}>
                {" · "}
                {s.label} {fmtScore(s.points[hover]?.visibility_score)}
              </span>
            ))}
          </>
        ) : (
          "Hover the chart for values, or open the table."
        )}
      </p>
      <p className="sr-only">{METRIC_COPY.milestone_caveat}</p>
    </div>
  );
}
