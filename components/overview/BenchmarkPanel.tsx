"use client";

import { useQuery } from "@tanstack/react-query";
import { ApiError, unwrap } from "@/lib/api/errors";
import { getDiscovery, getProjectBenchmark } from "@/lib/api/projects";
import { BENCHMARK_COPY } from "@/lib/copy/metrics";
import { engineLabel } from "@/lib/engines";
import { fmtInt } from "@/lib/format";
import { qk, STALE } from "@/lib/query/keys";
import { CategoryEditor } from "@/components/project/CategoryEditor";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/States";

/**
 * Category benchmark (STORY-176, decisions 91 and 93). Where this project stands against the others in its business category: the 25th, median and
 * 75th percentile of Visibility Score per engine, the median AUX score, and the domains the category's answers cite most. The privacy bands
 * are shown as they are served: whole-number percentiles, the workspace count as "20+", sources in order with no weight. `engines: null` is an
 * empty state in words, never a row of zeros: a 0 would read as "the whole category scores nothing".
 */
export function BenchmarkPanel({ ws, projectId }: { ws: string; projectId: string }) {
  const q = useQuery({ queryKey: qk.benchmark(ws, projectId), queryFn: async () => unwrap(await getProjectBenchmark(projectId)), staleTime: STALE.benchmark });
  const slug = q.data?.category_slug ?? null;
  // A low-confidence category is not held until confirmed (category_slug is null): the pending value is shown as needing confirmation.
  const discovery = useQuery({ queryKey: qk.discovery(ws, projectId), queryFn: async () => unwrap(await getDiscovery(projectId)), enabled: q.isSuccess && slug === null });
  const pending = discovery.data?.low_confidence_fields.includes("category") ? discovery.data.fields.category?.value : undefined;

  const engines = q.data?.engines ?? null;
  const dates = [...new Set((engines ?? []).map((e) => e.metric_date))].sort();

  return (
    <section aria-labelledby="bm-h" className="rounded-lg border border-line bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="bm-h" className="text-sm font-semibold text-fg">
            {BENCHMARK_COPY.title}
          </h2>
          <p className="text-xs/inherit text-muted">Peers are the projects that share this project’s business category.</p>
        </div>
        {q.isSuccess && <CategoryEditor ws={ws} projectId={projectId} current={slug ?? (typeof pending === "string" ? pending : null)} lowConfidence={slug === null && typeof pending === "string"} />}
      </div>

      {q.isLoading ? (
        <Skeleton className="mt-3 h-40 w-full" />
      ) : q.isError ? (
        <ErrorState message={q.error instanceof ApiError ? q.error.message : "The benchmark did not load."} onRetry={() => q.refetch()} />
      ) : engines === null ? (
        <EmptyState title={BENCHMARK_COPY.emptyTitle} body={slug === null ? BENCHMARK_COPY.emptyNoCategory : BENCHMARK_COPY.emptyTooFew} />
      ) : (
        <div className="mt-3 space-y-4">
          <div className="overflow-x-auto">
            <table className="w-full text-ui">
              <caption className="sr-only">Visibility Score and AUX score across the category, by engine</caption>
              <thead>
                <tr className="text-left text-2xs text-muted">
                  <th scope="col" className="py-1 pr-3 font-medium">Engine</th>
                  <th scope="col" className="px-3 py-1 text-right font-medium">25th percentile</th>
                  <th scope="col" className="px-3 py-1 text-right font-medium">Median Visibility</th>
                  <th scope="col" className="px-3 py-1 text-right font-medium">75th percentile</th>
                  <th scope="col" className="py-1 pl-3 text-right font-medium">Median AUX score</th>
                </tr>
              </thead>
              <tbody>
                {engines.map((e) => (
                  <tr key={e.engine_key} className="border-t border-line">
                    <th scope="row" className="py-1.5 pr-3 text-left font-medium text-fg">{engineLabel(e.engine_key)}</th>
                    <td className="tnum px-3 py-1.5 text-right text-fg-2">{fmtInt(e.p25_visibility)}</td>
                    <td className="tnum px-3 py-1.5 text-right text-fg">{fmtInt(e.median_visibility)}</td>
                    <td className="tnum px-3 py-1.5 text-right text-fg-2">{fmtInt(e.p75_visibility)}</td>
                    <td className="tnum py-1.5 pl-3 text-right text-fg-2">{fmtInt(e.median_aux_score)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div>
            <h3 className="text-ui font-semibold text-fg">{BENCHMARK_COPY.sources}</h3>
            <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {engines.map((e) => (
                <div key={e.engine_key}>
                  <p className="text-2xs text-muted">{engineLabel(e.engine_key)}</p>
                  {e.top_source_domains.length === 0 ? (
                    <p className="text-xs/inherit text-muted">No sources listed.</p>
                  ) : (
                    <ol aria-label={`Top source domains, ${engineLabel(e.engine_key)}`} className="list-decimal pl-5 text-ui text-fg-2">
                      {e.top_source_domains.map((d) => (
                        <li key={d.domain}>{d.domain}</li>
                      ))}
                    </ol>
                  )}
                </div>
              ))}
            </div>
          </div>
          <p className="text-xs/inherit text-muted">
            {BENCHMARK_COPY.how} Figures are as of {dates.length > 1 ? `${dates[0]} to ${dates[dates.length - 1]} (each engine reports its own newest day)` : dates[0]}.
          </p>
        </div>
      )}
    </section>
  );
}
