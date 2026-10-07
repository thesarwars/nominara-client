"use client";

import { Line, LineChart, ResponsiveContainer, YAxis } from "recharts";

/**
 * Recharts wrapper for the 30-day sparkline (ui-ux §7: components never call the chart library
 * directly). Null days stay gaps. The text alternative carries first and last values.
 */
export function Sparkline({ values, label }: { values: (number | null)[]; label: string }) {
  const data = values.map((v, i) => ({ i, v }));
  const known = values.filter((v): v is number => v !== null);
  const desc = known.length ? `${label}: from ${known[0]} to ${known.at(-1)} over ${values.length} days` : `${label}: no measurements yet`;
  return (
    <div className="h-8 w-full" role="img" aria-label={desc}>
      {known.length > 1 && (
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 2, right: 0, bottom: 2, left: 0 }}>
            <YAxis hide domain={["dataMin - 2", "dataMax + 2"]} />
            <Line type="monotone" dataKey="v" stroke="var(--n-ramp-1)" strokeWidth={1.6} dot={false} connectNulls={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
