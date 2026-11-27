import type { ReactNode } from "react";
import type { AttributionReport } from "@/lib/api/contract";
import { ATTRIBUTION_COPY } from "@/lib/copy/metrics";
import { DASH, fmtDate, fmtInt, fmtPct, fmtSigned } from "@/lib/format";
import { Icon } from "@/components/ui/Icon";
import { MetricLabel } from "@/components/metrics";
import type { MetricKey } from "@/lib/copy/metrics";

type Totals = NonNullable<AttributionReport["totals"]>;
type Figure = Totals["ai_sessions"];

const DAY_MS = 86_400_000;
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

/** `current`, `prior`, `delta` and `delta_pct` can each be null; a null is a dash and never a zero. */
function Delta({ f }: { f: Figure }) {
  if (f.prior === null) return null;
  return (
    <span className="font-sans text-2xs text-muted">
      was {fmtInt(f.prior)} · {f.delta === null ? DASH : fmtSigned(f.delta, 0)} · {f.delta_pct === null ? DASH : fmtSigned(f.delta_pct * 100, 1, "%")}
    </span>
  );
}

/** `metric` makes the label open its definition from METRIC_COPY; the unattributed class has no metric definition and keeps a plain label. */
function Stat({ label, metric, children }: { label: string; metric?: MetricKey; children: ReactNode }) {
  return (
    <div className="space-y-0.5">
      <p className="font-mono text-2xs tracking-wider text-muted uppercase">{metric ? <MetricLabel k={metric} /> : label}</p>
      <p className="tnum flex flex-wrap items-baseline gap-x-2 text-ui text-fg">{children}</p>
    </div>
  );
}

function FigureStat({ label, metric, f }: { label: string; metric?: MetricKey; f: Figure }) {
  return (
    <Stat label={label} metric={metric}>
      <span className="font-mono text-2xl leading-tight font-semibold tracking-tight">{fmtInt(f.current)}</span>
      <Delta f={f} />
    </Stat>
  );
}

/**
 * STORY-116 F1/F2. The project-wide figures of the window the rows describe: AI-referred sessions and conversions with their prior-window
 * movement, per referrer class, and the unattributed class in its own region beside them. Nothing here adds the two groups or scales a count.
 * Coverage is said in words: `measured_from` after the window's start is a partly covered window, `measured_to` before its end is a stopped beacon.
 */
export function AttributionTotals({ totals: t, windowStart, windowDays }: { totals: Totals; windowStart: string | null; windowDays: number; tz: string }) {
  const windowEnd = windowStart ? addDays(windowStart, windowDays - 1) : null;
  const never = t.measured_from === null;
  const partly = !never && windowStart !== null && t.measured_from! > windowStart;
  const stopped = !never && windowEnd !== null && t.measured_to !== null && t.measured_to < windowEnd;
  const cvrDelta = t.conversion_rate !== null && t.conversion_rate_prior !== null ? (t.conversion_rate - t.conversion_rate_prior) * 100 : null;
  return (
    <div className="space-y-3">
      {never && (
        <p className="flex items-start gap-2 text-ui text-fg-2">
          <Icon name="info" size={14} className="mt-0.5" /> {ATTRIBUTION_COPY.neverReceived}
        </p>
      )}
      {partly && (
        <p className="flex items-start gap-2 text-ui text-warn">
          <Icon name="info" size={14} className="mt-0.5" /> {ATTRIBUTION_COPY.partlyCovered(fmtDate(t.measured_from, "UTC"))}
        </p>
      )}
      {stopped && (
        <p className="flex items-start gap-2 text-ui text-warn">
          <Icon name="info" size={14} className="mt-0.5" /> {ATTRIBUTION_COPY.stopped(fmtDate(t.measured_to, "UTC"))}
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <section aria-label={ATTRIBUTION_COPY.totalsAiHeading} className="space-y-4 rounded-xl border border-line bg-surface p-5">
          <h2 className="font-mono text-ui font-medium tracking-widest text-fg-2 uppercase">{ATTRIBUTION_COPY.totalsAiHeading}</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <FigureStat label="Sessions" metric="attribution_ai_sessions" f={t.ai_sessions} />
            <FigureStat label="Conversions" metric="attribution_conversions" f={t.conversions} />
            <Stat label="Conversion rate" metric="attribution_cvr">
              <span className="font-mono text-2xl leading-tight font-semibold tracking-tight">{fmtPct(t.conversion_rate, 1)}</span>
              {t.conversion_rate_prior !== null && (
                <span className="text-2xs text-muted">
                  was {fmtPct(t.conversion_rate_prior, 1)}
                  {cvrDelta !== null && ` · ${fmtSigned(cvrDelta, 1, " pts")}`}
                </span>
              )}
            </Stat>
          </div>
          {t.by_engine.length > 0 && (
            <div className="overflow-hidden rounded-lg border border-line">
            <table aria-label="Sessions and conversions by AI referrer class" className="w-full text-ui">
              <thead className="border-b border-line bg-canvas text-left font-mono text-2xs tracking-wider text-muted uppercase">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">Referrer class</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Sessions</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Conversions</th>
                </tr>
              </thead>
              <tbody className="tnum divide-y divide-line font-mono">
                {t.by_engine.map((e) => (
                  <tr key={e.referrer_class}>
                    <td className="px-3 py-2 font-sans text-fg">{e.referrer_class}</td>
                    <td className="px-3 py-2 text-right">
                      {fmtInt(e.sessions.current)} <Delta f={e.sessions} />
                    </td>
                    <td className="px-3 py-2 text-right">
                      {fmtInt(e.conversions.current)} <Delta f={e.conversions} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </section>
        <section aria-label={ATTRIBUTION_COPY.totalsUnattributedHeading} className="space-y-4 rounded-xl border border-dashed border-line-strong bg-canvas p-5">
          <h2 className="font-mono text-ui font-medium tracking-widest text-fg-2 uppercase">{ATTRIBUTION_COPY.totalsUnattributedHeading}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
            <FigureStat label="Sessions" f={t.unattributed.sessions} />
            <FigureStat label="Conversions" f={t.unattributed.conversions} />
          </div>
          <p className="text-2xs text-muted">{ATTRIBUTION_COPY.unattributedNote}</p>
        </section>
      </div>
    </div>
  );
}
