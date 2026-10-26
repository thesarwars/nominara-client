"use client";

import { useId } from "react";
import { Line, LineChart, ResponsiveContainer, YAxis } from "recharts";
import { DASH, fmtScore } from "@/lib/format";
import { Pop } from "@/components/ui/Overlay";

/**
 * Recharts wrapper for the 30-day sparkline (ui-ux §7: components never call the chart library
 * directly). Null days stay gaps. The chart is described by a table of its values (NFR-UI-03), reachable from a
 * keyboard through the Values control: a gap is a dash, never 0.
 */
export function Sparkline({ values, label }: { values: (number | null)[]; label: string }) {
  const tableId = useId();
  const data = values.map((v, i) => ({ i, v }));
  const known = values.filter((v): v is number => v !== null);
  const desc = known.length ? `${label}: from ${known[0]} to ${known.at(-1)} over ${values.length} days` : `${label}: no measurements yet`;
  return (
    <div className="w-full">
      <div className="h-8 w-full" role="img" aria-label={desc} aria-describedby={tableId}>
        {known.length > 1 && (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 2, right: 0, bottom: 2, left: 0 }}>
              <YAxis hide domain={["dataMin - 2", "dataMax + 2"]} />
              <Line type="monotone" dataKey="v" stroke="var(--n-ramp-1)" strokeWidth={1.6} dot={false} connectNulls={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
      {/* Described to assistive technology by its values (aria-describedby) and, for a keyboard or low-vision user, openable as a real table. */}
      <ValuesTable id={tableId} values={values} hidden />
      <Pop
        trigger={
          <button type="button" aria-label={`Values: ${label}`} className="mt-0.5 text-xs text-muted underline decoration-dotted underline-offset-2 hover:text-fg">
            Values
          </button>
        }
      >
        <ValuesTable values={values} />
      </Pop>
    </div>
  );
}

/** The table equivalent (NFR-UI-03): one row per day, a gap is a dash, never 0. */
function ValuesTable({ values, id, hidden }: { values: (number | null)[]; id?: string; hidden?: boolean }) {
  return (
    <table id={id} hidden={hidden} className="tnum text-xs">
      <thead>
        <tr>
          <th scope="col" className="pr-4 text-left font-medium">Day</th>
          <th scope="col" className="text-right font-medium">Value</th>
        </tr>
      </thead>
      <tbody>
        {values.map((v, i) => (
          <tr key={i}>
            <td className="pr-4">Day {i + 1}</td>
            <td className="text-right">{v === null ? DASH : fmtScore(v)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
