"use client";

import { useId } from "react";
import { Line, LineChart, ResponsiveContainer, YAxis } from "recharts";
import { DASH, fmtScore } from "@/lib/format";

/**
 * Recharts wrapper for the 30-day sparkline (ui-ux §7: components never call the chart library
 * directly). Null days stay gaps. The chart is described by a real table of its values (NFR-UI-03):
 * a gap is a dash, never 0.
 */
export function Sparkline({ values, label }: { values: (number | null)[]; label: string }) {
  const tableId = useId();
  const data = values.map((v, i) => ({ i, v }));
  const known = values.filter((v): v is number => v !== null);
  const desc = known.length ? `${label}: from ${known[0]} to ${known.at(-1)} over ${values.length} days` : `${label}: no measurements yet`;
  return (
    <div className="h-8 w-full">
      <div className="h-full w-full" role="img" aria-label={desc} aria-describedby={tableId}>
        {known.length > 1 && (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 2, right: 0, bottom: 2, left: 0 }}>
              <YAxis hide domain={["dataMin - 2", "dataMax + 2"]} />
              <Line type="monotone" dataKey="v" stroke="var(--n-ramp-1)" strokeWidth={1.6} dot={false} connectNulls={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
      {/*
        The table equivalent. It is `hidden` and referenced by aria-describedby, so assistive technology reads every value as the
        chart's description without adding a table landmark per sparkline: the Command Center holds one sparkline per project, and
        thirty one-column tables would bury the page's real project table for a screen-reader user's table navigation.
      */}
      <table id={tableId} hidden>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Value</th>
          </tr>
        </thead>
        <tbody>
          {values.map((v, i) => (
            <tr key={i}>
              <td>Day {i + 1}</td>
              <td>{v === null ? DASH : fmtScore(v)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
