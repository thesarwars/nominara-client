import type { Scorecards } from "@/lib/api/contract";
import { cadenceLabel, engineLabel } from "@/lib/engines";
import { fmtDateTime, fmtScore, fmtUtc } from "@/lib/format";
import { BlendedScore, DataSourceTag, Delta, MetricLabel } from "@/components/metrics";
import { cx } from "@/components/ui/cx";

/**
 * Visibility Score (FR-OVW-01): per-engine scores are primary and the blend renders BESIDE them —
 * never alone. Each engine row shows score, delta, confidence and the ACTUAL cadence from
 * `cadence_runs_per_cycle`, plus its own last scan (FR-OVW-07).
 */
export function VisibilityPanel({ sc, timeZone, promptsHref }: { sc: Scorecards; timeZone: string; promptsHref: string }) {
  const [first, ...rest] = sc.engines;
  const latest = sc.engines.map((e) => e.last_captured_at).filter((x): x is string => !!x).sort().at(-1) ?? null;
  return (
    <section id="visibility" aria-labelledby="vis-h" className="overflow-hidden rounded-lg border border-line bg-surface">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
        <h2 id="vis-h" className="font-mono text-2xs tracking-widest text-fg-2 uppercase">
          <MetricLabel k="visibility_score" />
        </h2>
        <p className="text-ui text-muted" title={fmtUtc(latest)}>
          Last scan {fmtDateTime(latest, timeZone)}
        </p>
      </header>
      <div className="grid md:grid-cols-[240px_1fr]">
        {first ? (
          <BlendedScore blended={sc.blended} engines={[first, ...rest]} timeframe={sc.timeframe} blend={sc.blend} promptsHref={promptsHref} />
        ) : (
          // No engine has produced a score, so there is nothing to blend: the blend is not shown on its own.
          <p className="bg-canvas p-5 text-ui text-muted">No engine has been measured yet, so there is no blended score.</p>
        )}
        <div className="overflow-x-auto px-3 pt-3 pb-2">
          <p className="mb-1 px-1 font-mono text-2xs tracking-widest text-muted uppercase">Per engine</p>
          <table className="w-full min-w-140 text-ui" aria-label="Per engine Visibility Score">
            <caption className="sr-only">Visibility Score per engine with delta, confidence, cadence and last scan</caption>
            <thead className="text-left font-mono text-3xs tracking-wider text-muted uppercase">
              <tr>
                <th className="py-1.5 font-medium">Engine</th>
                <th className="py-1.5 pr-2 text-right font-medium">Score</th>
                <th className="py-1 pl-3 font-medium">Δ</th>
                <th className="py-1.5 font-medium" aria-hidden />
                <th className="py-1.5 font-medium">Confidence</th>
                <th className="py-1.5 font-medium">Cadence</th>
                <th className="py-1.5 font-medium">Last scan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {sc.engines.map((e) => (
                <tr key={e.engine_key}>
                  <td className="py-2 font-medium text-fg"><span className="mr-2">{engineLabel(e.engine_key, e.display_name)}</span>
                    <DataSourceTag source={e.data_source} />
                  </td>
                  <td className={cx("tnum py-2 pr-2 text-right font-mono font-semibold", e.confidence === "low" ? "text-muted" : "text-fg")}>{fmtScore(e.visibility_score)}</td>
                  <td className="py-2 pl-3">
                    <Delta value={e.visibility_delta} confidence={e.confidence} />
                  </td>
                  <td className="w-32 py-2 pr-3">
                    <div className="h-2 rounded-full bg-neutral-bg" aria-hidden>
                      {e.visibility_score !== null && <div className="h-2 rounded-full bg-primary" style={{ width: `${Math.max(0, Math.min(100, e.visibility_score))}%` }} />}
                    </div>
                  </td>
                  <td className={cx("py-2", e.confidence === "low" ? "text-warn" : "text-fg-2")}>{e.confidence}</td>
                  <td className="py-2 text-fg-2">{cadenceLabel(e.cadence_runs_per_cycle)}</td>
                  <td className="tnum py-2 text-xs/inherit text-muted" title={fmtUtc(e.last_captured_at)}>
                    {fmtDateTime(e.last_captured_at, timeZone)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
