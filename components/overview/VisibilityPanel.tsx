import Link from "next/link";
import type { Scorecards } from "@/lib/api/contract";
import { cadenceLabel, engineLabel } from "@/lib/engines";
import { fmtDateTime, fmtInt, fmtScore, fmtUtc } from "@/lib/format";
import { BlendDisclosure, ConfidenceTag, DataSourceTag, Delta, MetricLabel } from "@/components/metrics";
import { cx } from "@/components/ui/cx";

/**
 * Visibility Score (FR-OVW-01): per-engine scores are primary and the blend renders BESIDE them —
 * never alone. Each engine row shows score, delta, confidence and the ACTUAL cadence from
 * `cadence_runs_per_cycle`, plus its own last scan (FR-OVW-07).
 */
export function VisibilityPanel({ sc, timeZone, promptsHref }: { sc: Scorecards; timeZone: string; promptsHref: string }) {
  const b = sc.blended;
  const latest = sc.engines.map((e) => e.last_captured_at).filter((x): x is string => !!x).sort().at(-1) ?? null;
  return (
    <section id="visibility" aria-labelledby="vis-h" className="rounded-lg border border-line bg-surface">
      <header className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4">
        <h2 id="vis-h" className="text-[12px] font-semibold tracking-wide text-fg uppercase">
          <MetricLabel k="visibility_score" />
        </h2>
        <p className="text-[12px] text-muted" title={fmtUtc(latest)}>
          Last scan {fmtDateTime(latest, timeZone)}
        </p>
      </header>
      <div className="grid gap-4 p-4 md:grid-cols-[220px_1fr]">
        <div className="rounded-md border border-line p-4">
          <p className="flex items-center gap-2 text-[11px] font-semibold tracking-wide text-muted uppercase">
            Blended <DataSourceTag source={b.data_source} />
          </p>
          <p className={cx("tnum mt-2 text-4xl font-semibold tracking-tight", b.confidence === "low" ? "text-subtle" : "text-fg")}>{fmtScore(b.visibility_score)}</p>
          <div className="mt-1 flex items-center gap-1.5">
            <Delta value={b.visibility_delta} confidence={b.confidence} />
            {b.visibility_delta !== null && b.confidence !== "low" && <span className="text-[12px] text-muted">({sc.timeframe})</span>}
          </div>
          <div className="mt-3 space-y-0.5">
            <ConfidenceTag confidence={b.confidence} />
            {sc.blend ? <BlendDisclosure blend={sc.blend} /> : null}
            <p className="tnum text-[12px] text-muted">n = {fmtInt(b.measured_cells)} cells</p>
            {b.confidence === "low" && (
              <Link href={promptsHref} className="text-[12px] font-medium text-primary-ink hover:underline">
                Needs more answers — add prompts
              </Link>
            )}
          </div>
        </div>
        <div className="overflow-x-auto">
          <p className="mb-1 text-[11px] font-semibold tracking-wide text-muted uppercase">Per engine</p>
          <table className="w-full min-w-[560px] text-[13px]" aria-label="Per engine Visibility Score">
            <caption className="sr-only">Visibility Score per engine with delta, confidence, cadence and last scan</caption>
            <thead className="text-left text-[11px] text-muted">
              <tr>
                <th className="py-1 font-medium">Engine</th>
                <th className="py-1 text-right font-medium">Score</th>
                <th className="py-1 pl-3 font-medium">Δ</th>
                <th className="py-1 font-medium" aria-hidden />
                <th className="py-1 font-medium">Confidence</th>
                <th className="py-1 font-medium">Cadence</th>
                <th className="py-1 font-medium">Last scan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {sc.engines.map((e) => (
                <tr key={e.engine_key}>
                  <td className="py-2 font-medium text-fg"><span className="mr-2">{engineLabel(e.engine_key, e.display_name)}</span>
                    <DataSourceTag source={e.data_source} />
                  </td>
                  <td className={cx("tnum py-2 text-right font-semibold", e.confidence === "low" ? "text-subtle" : "text-fg")}>{fmtScore(e.visibility_score)}</td>
                  <td className="py-2 pl-3">
                    <Delta value={e.visibility_delta} confidence={e.confidence} />
                  </td>
                  <td className="w-32 py-2 pr-3">
                    <div className="h-1.5 rounded-full bg-surface-2" aria-hidden>
                      <div className="h-1.5 rounded-full bg-primary" style={{ width: `${Math.max(0, Math.min(100, e.visibility_score ?? 0))}%` }} />
                    </div>
                  </td>
                  <td className={cx("py-2", e.confidence === "low" ? "text-warn" : "text-fg-2")}>{e.confidence}</td>
                  <td className="py-2 text-fg-2">{cadenceLabel(e.cadence_runs_per_cycle)}</td>
                  <td className="tnum py-2 text-[12px] text-muted" title={fmtUtc(e.last_captured_at)}>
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
