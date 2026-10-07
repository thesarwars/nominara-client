"use client";

import { useEffect, useRef, useState } from "react";
import type uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import type { GrowthMap, Milestone } from "@/lib/api/contract";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { cssVar, rampColor } from "@/lib/design/ramp";
import { fmtDate, fmtScore, fmtSigned } from "@/lib/format";

/**
 * The ONLY place uPlot is called (ui-ux §7). Enforces the conventions: brand solid, competitors
 * dashed, the median baseline dotted; null days are gaps — never bridged — with a dashed marker and
 * the documented reason; milestone pins open their measured impact WITH the caveat.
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
      const xs = data.series[0]?.points.map((p) => Date.parse(`${p.d}T00:00:00Z`) / 1000) ?? [];
      const ys = data.series.map((s) => s.points.map((p) => p.visibility_score));
      const from = Date.parse(`${data.timeframe.from}T00:00:00Z`) / 1000;
      const to = Date.parse(`${data.timeframe.to}T00:00:00Z`) / 1000;
      const xRange: [number, number] = to - from < 86400 ? [from - 3 * 86400, to + 86400] : [from, to];
      const sparse = (ys[0] ?? []).filter((v) => v !== null).length < 3;
      let comp = 0;
      const series: uPlot.Series[] = [
        { value: (_u, v) => (v === null || v === undefined ? "—" : fmtDate(new Date(v * 1000).toISOString(), timeZone)) },
        ...data.series.map((s): uPlot.Series => {
          const color = s.color_role === "primary" ? rampColor(0) : s.color_role === "baseline" ? rampColor(7) : rampColor(1 + (comp++ % 6));
          return {
            label: s.label,
            stroke: color,
            width: s.color_role === "primary" ? 2.2 : 1.4,
            dash: s.color_role === "comparison" ? [6, 4] : s.color_role === "baseline" ? [2, 3] : undefined,
            spanGaps: false,
            points: { show: sparse, size: 6 },
            value: (_u, v) => (v === null || v === undefined ? "—" : fmtScore(v)),
          };
        }),
      ];
      const gapFill = cssVar("--n-warn-bg");
      const gapStroke = cssVar("--n-warn");
      const grid = cssVar("--n-line");
      const axis = cssVar("--n-muted");
      const opts: uPlot.Options = {
        // Dates are always formatted by our formatter in the workspace timezone, never the browser locale.
        fmtDate: () => (d: Date) => fmtDate(d.toISOString(), timeZone),
        width: host.current.clientWidth,
        height: 300,
        series,
        scales: {
          // The x range is the payload's own window (padded when it is a single day), never auto-fitted.
          x: { time: true, range: () => [xRange[0], xRange[1]] },
          y: { range: [0, 100] },
        },
        axes: [
          { stroke: axis, grid: { stroke: grid, width: 1 }, ticks: { stroke: grid }, values: (_u, vals) => vals.map((v) => fmtDate(new Date(v * 1000).toISOString(), timeZone)) },
          { stroke: axis, grid: { stroke: grid, width: 1 }, ticks: { stroke: grid }, size: 40 },
        ],
        legend: { show: false },
        cursor: { drag: { x: false, y: false } },
        hooks: {
          drawClear: [
            (u) => {
              // Data-gap bands with their reason (annotations.data_gaps).
              const ctx = u.ctx;
              for (const g of data.annotations.data_gaps) {
                const x0 = u.valToPos(Date.parse(`${g.from}T00:00:00Z`) / 1000 - 43200, "x", true);
                const x1 = u.valToPos(Date.parse(`${g.to}T00:00:00Z`) / 1000 + 43200, "x", true);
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
            },
          ],
          setCursor: [(u) => setHover(u.cursor.idx ?? null)],
          ready: [
            (u) =>
              setPins(
                data.milestones
                  .map((m) => ({ m, left: u.valToPos(Date.parse(m.occurred_at) / 1000, "x") + u.over.offsetLeft }))
                  .filter((p) => Number.isFinite(p.left)),
              ),
          ],
        },
      };
      plot.current = new UPlot(opts, [xs, ...ys] as uPlot.AlignedData, host.current);
      ro = new ResizeObserver(() => {
        if (host.current && plot.current) {
          plot.current.setSize({ width: host.current.clientWidth, height: 300 });
          const u = plot.current;
          setPins(data.milestones.map((m) => ({ m, left: u.valToPos(Date.parse(m.occurred_at) / 1000, "x") + u.over.offsetLeft })));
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
        <div key={m.milestone_id} className="absolute top-1" style={{ left: left - 8 }}>
          <button
            type="button"
            aria-label={`Milestone: ${m.title}`}
            onClick={() => setOpenPin((o) => (o === m.milestone_id ? null : m.milestone_id))}
            className={`grid size-4 place-items-center rounded-full border-2 border-surface ${m.severity === "positive" ? "bg-positive" : m.severity === "warning" ? "bg-warn" : "bg-info"}`}
          />
          {openPin === m.milestone_id && (
            <div role="dialog" className="absolute top-6 left-1/2 z-10 w-72 -translate-x-1/2 rounded-lg border border-line bg-surface p-3 text-[12px] shadow-pop">
              <p className="font-semibold text-fg">{m.title}</p>
              <p className="text-muted">
                {fmtDate(m.occurred_at, timeZone)}
                {m.detail ? ` · ${m.detail}` : ""}
              </p>
              {m.measured_impact ? (
                <>
                  <p className="tnum mt-2 text-fg-2">
                    {fmtScore(m.measured_impact.visibility_before)} → {fmtScore(m.measured_impact.visibility_after_14d)} ({fmtSigned(m.measured_impact.delta)} over {m.measured_impact.window_days}d, {m.measured_impact.confidence} confidence)
                  </p>
                  <p className="mt-1 text-muted italic">{m.measured_impact.caveat}</p>
                </>
              ) : (
                <p className="mt-2 text-muted">No measured impact for this event.</p>
              )}
            </div>
          )}
        </div>
      ))}
      <p className="tnum min-h-5 text-[12px] text-fg-2" aria-hidden>
        {hover !== null && data.series[0]?.points[hover] ? (
          <>
            <span className="font-medium text-fg">{fmtDate(data.series[0].points[hover]!.d, timeZone)}</span>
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
