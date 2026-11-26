"use client";

import { useId } from "react";
import { Area, ComposedChart, Line, ReferenceDot, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { DASH, fmtScore } from "@/lib/format";
import { Pop } from "@/components/ui/Overlay";

/**
 * Recharts wrapper for the 30-day sparkline (ui-ux §7: components never call the chart library
 * directly). Null days stay gaps. The chart is described by a table of its values (NFR-UI-03), reachable from a
 * keyboard through the Values control: a gap is a dash, never 0.
 */
export type SparkPin = { index: number; label: string };

export function Sparkline({ values, label, pins = [], area = false, corner }: { values: (number | null)[]; label: string; /** Navy-coral card style: a light area under a navy-blue line, on a taller plot. */ area?: boolean; /** Area style only: a short caption (the window) set in the plot's top-right corner. */ corner?: string; /** Milestones (STORY-099): a vertical pin on the point they fell on, named in the table equivalent. */ pins?: SparkPin[] }) {
  const tableId = useId();
  const data = values.map((v, i) => ({ i, v }));
  const known = values.filter((v): v is number => v !== null);
  const base = known.length ? `${label}: from ${known[0]} to ${known.at(-1)} over ${values.length} days` : `${label}: no measurements yet`;
  const desc = pins.length ? `${base}, ${pins.length} milestone${pins.length === 1 ? "" : "s"} marked` : base;
  return (
    <div className="w-full">
      {area && (
      <Pop
        trigger={
          <button type="button" aria-label={`Values: ${label}`} className="mb-1 inline-flex min-h-6 items-center text-xs text-muted underline decoration-dotted underline-offset-2 hover:text-fg">
            Values
          </button>
        }
      >
        <ValuesTable values={values} pins={pins} />
      </Pop>
      )}
      <div className={area ? "relative h-12 w-full" : "h-8 w-full"} role="img" aria-label={desc} aria-describedby={tableId}>
        {area && corner && <span aria-hidden="true" className="pointer-events-none absolute top-0 right-0 z-10 font-mono text-3xs text-muted">{corner}</span>}
        {known.length > 1 && (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: area && corner ? 14 : 2, right: 0, bottom: 2, left: 0 }}>
              {pins.length > 0 && <XAxis dataKey="i" type="number" hide domain={[0, Math.max(values.length - 1, 1)]} />}
              <YAxis hide domain={["dataMin - 2", "dataMax + 2"]} />
              {pins.map((p) => (
                <ReferenceLine key={`line-${p.index}-${p.label}`} x={p.index} className="nm-milestone-pin" stroke="var(--n-ramp-2)" strokeWidth={1.5} ifOverflow="visible" />
              ))}
              {/* The dot sits on the measured point; a day with no measurement keeps the rule only (a gap is not given a value). */}
              {pins.map((p) => (values[p.index] === null || values[p.index] === undefined ? null : <ReferenceDot key={`dot-${p.index}-${p.label}`} x={p.index} y={values[p.index]!} r={3.5} className="nm-milestone-dot" fill="var(--n-ramp-2)" stroke="var(--n-surface)" strokeWidth={1.5} ifOverflow="visible" />))}
              {area && <Area type="monotone" dataKey="v" stroke="none" fill="var(--n-info-bg)" fillOpacity={1} dot={false} activeDot={false} connectNulls={false} isAnimationActive={false} />}
              <Line type="monotone" dataKey="v" stroke={area ? "var(--n-info)" : "var(--n-ramp-1)"} strokeWidth={1.6} dot={false} connectNulls={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
      {/* Described to assistive technology by its values (aria-describedby) and, for a keyboard or low-vision user, openable as a real table. */}
      <ValuesTable id={tableId} values={values} pins={pins} hidden />
      {!area && (
      <Pop
        trigger={
          <button type="button" aria-label={`Values: ${label}`} className="mt-0.5 text-xs text-muted underline decoration-dotted underline-offset-2 hover:text-fg">
            Values
          </button>
        }
      >
        <ValuesTable values={values} pins={pins} />
      </Pop>
      )}
    </div>
  );
}

/** The table equivalent (NFR-UI-03): one row per day, a gap is a dash, never 0. */
function ValuesTable({ values, id, hidden, pins = [] }: { values: (number | null)[]; id?: string; hidden?: boolean; pins?: SparkPin[] }) {
  return (
    <table id={id} hidden={hidden} className="tnum text-xs">
      <thead>
        <tr>
          <th scope="col" className="pr-4 text-left font-medium">Day</th>
          <th scope="col" className="text-right font-medium">Value</th>
          {pins.length > 0 && <th scope="col" className="pl-4 text-left font-medium">Milestone</th>}
        </tr>
      </thead>
      <tbody>
        {values.map((v, i) => (
          <tr key={i}>
            <td className="pr-4">Day {i + 1}</td>
            <td className="text-right">{v === null ? DASH : fmtScore(v)}</td>
            {pins.length > 0 && <td className="pl-4">{pins.filter((p) => p.index === i).map((p) => p.label).join("; ")}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
