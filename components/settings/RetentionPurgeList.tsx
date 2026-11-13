"use client";

import { useQuery } from "@tanstack/react-query";
import { unwrap } from "@/lib/api/errors";
import { getRetentionPurge } from "@/lib/api/settings";
import type { RetentionPurgeSection } from "@/lib/api/contract";
import { RETENTION_PURGE_COPY } from "@/lib/copy/metrics";
import { fmtDate, fmtInt, fmtUtc } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { ErrorState, Skeleton } from "@/components/ui/States";

const days = (n: number | null) => (n === null ? RETENTION_PURGE_COPY.unlimitedBefore : `${fmtInt(n)} days`);

function Block({ kind, s, tz }: { kind: keyof typeof RETENTION_PURGE_COPY.sections; s: RetentionPurgeSection; tz: string }) {
  const copy = RETENTION_PURGE_COPY.sections[kind];
  return (
    <div data-purge-section={kind} className="rounded-md border border-line">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-3 py-2">
        <h4 className="text-ui font-semibold text-fg">{copy.title}</h4>
        <span className="text-xs/inherit text-muted">
          {days(s.from_days)} → {days(s.to_days)} · older than <span title={fmtUtc(s.cutoff)}>{fmtDate(s.cutoff, tz)}</span> is purged
        </span>
      </div>
      {s.projects.length === 0 ? (
        <p className="px-3 py-2 text-ui text-muted">Nothing in this window yet: 0 {copy.unit(0)}.</p>
      ) : (
        <ul className="divide-y divide-line text-ui">
          {s.projects.map((p, i) => (
            <li key={`${p.name}-${i}`} className="flex flex-wrap items-baseline gap-x-3 px-3 py-1.5">
              <span className="font-medium text-fg">{p.name}</span>
              <span className="tnum text-fg-2">
                {fmtInt(p.count)} {copy.unit(p.count)}
              </span>
              <span className="tnum ml-auto text-xs/inherit text-muted">
                {fmtDate(p.oldest, tz)} – {fmtDate(p.newest, tz)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="tnum border-t border-line px-3 py-1.5 text-xs/inherit text-fg-2">
        Total {fmtInt(s.total)} {copy.unit(s.total)}
      </p>
    </div>
  );
}

/** STORY-096 AC3: the per-project purge list of a pending shortening (GET /billing/retention-purge, owner and admin). */
export function RetentionPurgeList({ ws, tz }: { ws: string; tz: string }) {
  const q = useQuery({ queryKey: qk.retentionPurge(ws), queryFn: async () => unwrap(await getRetentionPurge()) });
  if (q.isPending) return <Skeleton className="h-40 w-full" />;
  if (q.isError) return <ErrorState message="We couldn’t load what will be purged." onRetry={() => void q.refetch()} />;
  const d = q.data;
  const blocks = [
    ["raw", d.raw],
    ["rollups", d.rollups],
    ["attribution", d.attribution],
  ] as const;
  const shown = blocks.filter((b): b is [typeof b[0], RetentionPurgeSection] => b[1] !== null);
  if (shown.length === 0) return <p className="text-ui text-muted">{RETENTION_PURGE_COPY.nothing}</p>;
  return (
    <div className="space-y-3" data-testid="retention-purge-list">
      <h4 className="text-ui font-semibold text-fg">{RETENTION_PURGE_COPY.listTitle}</h4>
      {shown.map(([k, s]) => (
        <Block key={k} kind={k} s={s} tz={tz} />
      ))}
      <p className="text-xs/inherit text-muted">{RETENTION_PURGE_COPY.asOf}</p>
    </div>
  );
}
