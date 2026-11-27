"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { getGscCorrelation } from "@/lib/api/gsc";
import { unwrap } from "@/lib/api/errors";
import { GSC_COPY } from "@/lib/copy/metrics";
import { minPlanFor } from "@/lib/plans/snapshot";
import { ent, useEntitlements } from "@/lib/session";
import { ApiError } from "@/lib/api/errors";
import { EntitlementGate } from "@/components/cost/EntitlementGate";
import { DASH, fmtDate, fmtInt } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { Icon } from "@/components/ui/Icon";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/States";

const path = (u: string) => {
  try {
    return new URL(u).pathname;
  } catch {
    return u;
  }
};

/**
 * Search Console beside Nominara's own data (STORY-115 X1-X4). Three independent measurements, each with its
 * source, frontier and limits; the API's own notes are shown as served. A figure the API does not have is a
 * dash with the reason (decision 84: AI-surface impressions are unknown, never 0). Correlation only.
 */
export function GscCorrelation({ projectId, ws, timeframe, tz }: { projectId: string; ws: string; timeframe: string; tz: string }) {
  const ents = useEntitlements(ws);
  const entitled = ent(ents.data, "integrations.gsc") === true;
  const q = useQuery({ queryKey: qk.gscCorrelation(ws, projectId, timeframe), queryFn: async () => unwrap(await getGscCorrelation(projectId, timeframe)), placeholderData: (p) => p, enabled: entitled });
  const c = q.data;
  // A plan limit is a state with its remedy, never an outage: the entitlement decides up front, and a stale read that still gets the refusal lands on the same gate.
  const gated = !ents.isPending && (!entitled || (q.error instanceof ApiError && q.error.problem.code === "feature_not_in_plan"));
  return (
    <section aria-labelledby="gsc-h" className="overflow-hidden rounded-xl border border-line bg-surface">
      <header className="border-b border-line bg-canvas px-4 py-3">
        <h2 id="gsc-h" className="font-mono text-ui font-medium tracking-widest text-fg-2 uppercase">
          Search Console beside our data
        </h2>
      </header>
      <div className="space-y-4 p-5">
        {ents.isPending ? (
          <Skeleton className="h-64 w-full" />
        ) : gated ? (
          <EntitlementGate plan={minPlanFor("integrations.gsc", (v) => v === true)}>
            <Icon name="link" size={13} /> Search Console beside our data
          </EntitlementGate>
        ) : q.isLoading ? (
          <Skeleton className="h-64 w-full" />
        ) : q.isError ? (
          <ErrorState message={q.error.message} onRetry={() => void q.refetch()} />
        ) : !c || !c.connected ? (
          <EmptyState
            title="Search Console not connected"
            body={GSC_COPY.notConnected}
            action={
              <Link href="/settings/integrations" className="inline-flex h-8 items-center gap-1 rounded-md border border-line px-3 text-ui font-medium text-fg-2 hover:bg-surface-2">
                Search Console settings <Icon name="arrowRight" size={12} />
              </Link>
            }
          />
        ) : (
          <>
            <p className="text-ui text-fg-2">
              {GSC_COPY.health[c.health_status ?? "unknown"]}
              {c.frontier ? ` · Data through ${fmtDate(c.frontier, tz)}` : ""}
            </p>
            <p className="text-xs/inherit text-muted">{c.frontier_note}</p>
            <p className="text-ui text-fg-2">{c.independence_note}</p>
            <ul aria-label="Signals" className="grid gap-3 md:grid-cols-3">
              {c.signals.map((s) => (
                <li key={s.key} className="space-y-1 rounded-xl border border-line bg-canvas p-4 text-xs/inherit">
                  <p className="text-ui font-medium text-fg">{s.label}</p>
                  <p className="text-muted">{s.source}</p>
                  <p className="text-muted">{s.frontier ? `Data through ${fmtDate(s.frontier, tz)}` : "No data yet"}</p>
                  <p className="text-muted">{s.limits}</p>
                </li>
              ))}
            </ul>
            {(c.pages.length === 0 || c.pages.some((p) => p.gsc_ai_impressions === null)) && (
              <p role="status" className="flex items-start gap-2 rounded-md bg-warn-bg px-3 py-2 text-ui text-warn">
                <Icon name="info" size={14} className="mt-0.5" /> {GSC_COPY.aiSurfaceUnknown}
              </p>
            )}
            {c.pages.length === 0 ? (
              <p className="text-ui text-muted">{GSC_COPY.noPages}</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-line">
                <table aria-label="Pages" className="w-full min-w-150 text-ui">
                  <thead className="border-b border-line bg-canvas text-left font-mono text-2xs tracking-wider text-muted uppercase">
                    <tr>
                      <th scope="col" className="px-4 py-2.5 font-medium">URL</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-medium">Citations</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-medium">Search Console AI-surface impressions</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-medium">AI sessions</th>
                    </tr>
                  </thead>
                  <tbody className="tnum divide-y divide-line font-mono">
                    {c.pages.map((p) => (
                      <tr key={p.url}>
                        <td className="px-4 py-3 font-medium text-fg">{path(p.url)}</td>
                        <td className="px-3 py-3 text-right">{fmtInt(p.citations)}</td>
                        <td className="px-3 py-3 text-right">{p.gsc_ai_impressions === null ? DASH : fmtInt(p.gsc_ai_impressions)}</td>
                        <td className="px-3 py-3 text-right">{p.ai_sessions === null ? DASH : fmtInt(p.ai_sessions)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-xs/inherit text-muted">{GSC_COPY.queriesNote}</p>
            {c.search_queries.length === 0 ? (
              <p className="text-ui text-muted">{GSC_COPY.noQueries}</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-line">
                <table aria-label="Search queries" className="w-full min-w-150 text-ui">
                  <thead className="border-b border-line bg-canvas text-left font-mono text-2xs tracking-wider text-muted uppercase">
                    <tr>
                      <th scope="col" className="px-4 py-2.5 font-medium">Query</th>
                      <th scope="col" className="px-4 py-2.5 font-medium">Kind</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-medium">Impressions</th>
                      <th scope="col" className="px-3 py-2.5 text-right font-medium">Clicks</th>
                      <th scope="col" className="px-4 py-2.5 font-medium">Closest tracked prompt</th>
                    </tr>
                  </thead>
                  <tbody className="tnum divide-y divide-line font-mono">
                    {c.search_queries.map((r) => (
                      <tr key={r.query}>
                        <td className="px-4 py-3 font-medium text-fg">{r.query}</td>
                        <td className="px-3 py-3 font-sans text-muted">{r.label}</td>
                        <td className="px-3 py-3 text-right">{fmtInt(r.impressions)}</td>
                        <td className="px-3 py-3 text-right">{fmtInt(r.clicks)}</td>
                        <td className="px-4 py-3 font-sans">
                          {r.match === null ? (
                            <span className="text-muted">{GSC_COPY.noMatch}</span>
                          ) : (
                            <div className="space-y-0.5">
                              <p className="text-fg-2">{r.match.prompt_text}</p>
                              <p className="text-2xs text-muted">
                                <span>{GSC_COPY.similar}</span> · <span>{GSC_COPY.confidence(Math.round(r.match.confidence * 100))}</span>
                                {r.match.low_confidence && (
                                  <>
                                    {" · "}
                                    <span className="text-warn">{GSC_COPY.lowConfidence}</span>
                                  </>
                                )}
                              </p>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-xs/inherit text-muted">{c.correlation_note}</p>
          </>
        )}
      </div>
    </section>
  );
}
