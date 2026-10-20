"use client";

import { DemoDataBadge } from "@/components/ui/DemoDataBadge";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import type { AttributionPattern } from "@/lib/api/pending";
import { enableAttribution, getAttribution, getAttributionConfig } from "@/lib/api/attribution";
import { unwrap } from "@/lib/api/errors";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { engineLabel } from "@/lib/engines";
import { fmtDateTime, fmtInt, fmtPct } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { useToasts } from "@/components/feedback/toast";
import { Delta } from "@/components/metrics";
import { useProject, useProjectFilters } from "@/components/project/useProject";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { useWorkspaceTimezone } from "@/lib/session";

const PATTERN: Record<AttributionPattern, { label: string; flag: boolean; tip: string }> = {
  dual_visibility: { label: "dual visibility", flag: false, tip: "Cited by engines and receiving AI sessions." },
  ai_only: { label: "AI only", flag: false, tip: "AI sessions with almost no organic clicks." },
  organic_only: { label: "organic only", flag: false, tip: "Organic clicks, no citations." },
  ai_substitution_candidate: { label: "AI substitution candidate", flag: true, tip: "Cited more, clicked less: answers may be replacing the visit. Co-movement, not causation." },
  invisible_both: { label: "invisible in both", flag: true, tip: "No citations and almost no AI sessions." },
};

const path = (u: string) => {
  try {
    return new URL(u).pathname;
  } catch {
    return u;
  }
};

/**
 * Outcome attribution — /p/{project}/attribution (page-inventory §12, D3, post-launch). A measured
 * floor, never extrapolated; Search Console beside Nominara's data, never blended; correlation only.
 */
export function AttributionSection() {
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const { slug, project, ws } = useProject();
  const { filters } = useProjectFilters(slug);
  const pid = project?.id ?? "";
  const tz = useWorkspaceTimezone();
  const tf = ["7d", "30d", "90d"].includes(filters.timeframe) ? filters.timeframe : "30d";
  const config = useQuery({ queryKey: qk.attributionConfig(ws ?? "", pid), queryFn: async () => unwrap(await getAttributionConfig(pid)), enabled: !!ws && !!project, refetchInterval: (q) => (q.state.data?.enabled && !q.state.data.receiving ? 5_000 : false) });
  const enabled = !!config.data?.enabled;
  const data = useQuery({ queryKey: qk.attribution(ws ?? "", pid, tf), queryFn: async () => unwrap(await getAttribution(pid, tf)), enabled: enabled && !!config.data?.receiving, placeholderData: (p) => p });
  const enable = useMutation({
    mutationFn: async () => unwrap(await enableAttribution(pid)),
    onSuccess: (c) => qc.setQueryData(qk.attributionConfig(ws ?? "", pid), c),
    onError: (e: Error) => push({ title: "Couldn't enable tracking", body: e.message, tone: "critical" }),
  });
  const copy = (text: string) =>
    navigator.clipboard?.writeText(text).then(
      () => push({ title: "Snippet copied" }),
      () => push({ title: "Copy failed", body: "Select the text and copy it by hand.", tone: "critical" }),
    );

  if (!project || !ws) return <Skeleton className="m-6 h-96" />;
  const c = config.data;
  const a = data.data;
  const conf = a && a.n_sessions < 30 ? "low" : "high";

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-4 px-6 py-6">
      <section aria-labelledby="oa-h" className="rounded-lg border border-line bg-surface">
        <header className="flex flex-wrap items-center gap-3 px-4 pt-4">
          <div>
            <h1 id="oa-h" className="text-[13px] font-semibold tracking-wide text-fg uppercase">
              Outcome attribution
            </h1>
            <DemoDataBadge data={config.data} listed={["GET", "/v1/projects/{id}/attribution/config"]} />
            <p className="text-xs text-muted">Do AI answers send you visitors who convert? Optional — nothing else depends on it.</p>
          </div>
          {c && (
            <div className="ml-auto flex flex-wrap items-center gap-4 text-[12px]">
              <span className={cx("inline-flex items-center gap-1.5", c.receiving ? "text-ok" : enabled ? "text-warn" : "text-muted")}>
                <span className={cx("size-2 rounded-full", c.receiving ? "bg-ok" : enabled ? "animate-pulse bg-warn" : "bg-line-strong")} aria-hidden />
                AI referral tracking: {c.receiving ? `receiving · last event ${fmtDateTime(c.last_event_at, tz)}` : enabled ? "waiting for the first visit" : "not set up"}
              </span>
              <span className={cx("inline-flex items-center gap-1.5", c.gsc.connected ? "text-ok" : "text-muted")}>
                <Icon name={c.gsc.connected ? "check" : "x"} size={12} /> Search Console: {c.gsc.connected ? "connected" : "not connected"}
              </span>
            </div>
          )}
        </header>
        <p className="mx-4 mt-3 flex items-start gap-2 rounded-md bg-info-bg px-3 py-2 text-[13px] text-info">
          <Icon name="info" size={14} className="mt-0.5" /> {METRIC_COPY.attribution_floor}
        </p>
        <div className="p-4">
          {config.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : config.isError ? (
            <ErrorState message={config.error.message} onRetry={() => config.refetch()} />
          ) : !enabled ? (
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-2 text-[13px] text-fg-2">
                <h2 className="text-[13px] font-semibold text-fg">What this shows once it&apos;s on</h2>
                <ul className="list-disc space-y-1 pl-5">
                  <li>AI-referred sessions and conversions by engine, as a distinct channel.</li>
                  <li>Each URL&apos;s citations joined to the sessions it receives.</li>
                  <li>Pages cited more but visited less — flagged as possible AI substitution.</li>
                  <li>Search Console AI-surface impressions beside them, never blended.</li>
                </ul>
                <p className="text-[12px] text-muted">One aggregated beacon. No per-visitor rows, no cookies, no full IP addresses are stored.</p>
              </div>
              <div className="space-y-3 rounded-md border border-line p-4">
                <p className="text-[13px] text-fg">Add one line to your site, or connect Google Search Console.</p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" size="sm" onClick={() => enable.mutate()} disabled={enable.isPending}>
                    Get the snippet — free
                  </Button>
                  <Link href="/settings/integrations" className="inline-flex h-8 items-center gap-1 rounded-md border border-line px-3 text-[13px] font-medium text-fg-2 hover:bg-surface-2">
                    Connect Search Console <Icon name="arrowRight" size={12} />
                  </Link>
                </div>
              </div>
            </div>
          ) : !c!.receiving ? (
            <div className="space-y-3">
              <p className="text-[13px] text-fg">Paste this before the closing &lt;/head&gt; on every page. This panel turns live on the first visit.</p>
              <div className="flex items-start gap-2">
                <pre className="min-w-0 flex-1 overflow-x-auto rounded-md border border-line bg-surface-2 p-3 font-mono text-[12px] text-fg">{c!.snippet}</pre>
                <Button size="sm" onClick={() => copy(c!.snippet ?? "")}>
                  <Icon name="copy" size={13} /> Copy
                </Button>
              </div>
            </div>
          ) : data.isLoading ? (
            <Skeleton className="h-64 w-full" />
          ) : data.isError ? (
            <ErrorState message={data.error.message} onRetry={() => data.refetch()} />
          ) : a ? (
            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <p className="text-[12px] text-muted">AI sessions ({tf})</p>
                  <p className="tnum text-2xl font-semibold text-fg">
                    {fmtInt(a.totals.ai_sessions)} <Delta value={a.totals.ai_sessions_delta_pct} confidence={conf} digits={0} suffix="%" />
                  </p>
                </div>
                <div>
                  <p className="text-[12px] text-muted">Conversions</p>
                  <p className="tnum text-2xl font-semibold text-fg">
                    {fmtInt(a.totals.conversions)} <Delta value={a.totals.conversions_delta_pct} confidence={conf} digits={0} suffix="%" />
                  </p>
                </div>
                <div>
                  <p className="text-[12px] text-muted">Conversion rate</p>
                  <p className="tnum text-2xl font-semibold text-fg">
                    {fmtPct(a.totals.cvr, 1)} <Delta value={a.totals.cvr_delta_pt} confidence={conf} digits={1} suffix="pt" />
                  </p>
                </div>
              </div>
              <p className="text-[13px] text-fg-2">
                By engine: {a.by_engine.map((e) => `${engineLabel(e.engine)} ${fmtInt(e.sessions)}`).join(" · ")} · unattributed direct {fmtInt(a.unattributed_direct)}
              </p>
              {a.gsc && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-line px-3 py-2 text-[13px]">
                  <span className="text-fg-2">Search Console AI-surface impressions ({a.gsc.surfaces.map((s) => engineLabel(s)).join(" + ")}):</span>
                  <span className="tnum font-semibold text-fg">{fmtInt(a.gsc.impressions)}</span>
                  <Delta value={a.gsc.impressions_delta_pct} confidence="high" digits={0} suffix="%" />
                  <span className="text-[12px] text-muted">Google&apos;s figure, shown beside ours: impressions only, Google surfaces only, no query dimension, 1,000-row limit.</span>
                </div>
              )}
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-[13px]">
                  <thead className="border-b border-line text-left text-[11px] text-muted">
                    <tr>
                      <th className="py-2 font-medium">URL</th>
                      <th className="py-2 text-right font-medium">Citations</th>
                      <th className="py-2 text-right font-medium">AI sessions</th>
                      <th className="py-2 text-right font-medium">Conv</th>
                      <th className="py-2 text-right font-medium">CVR</th>
                      <th className="py-2 pl-4 font-medium">Pattern</th>
                    </tr>
                  </thead>
                  <tbody className="tnum divide-y divide-line">
                    {[...a.urls]
                      .sort((x, y) => Number(PATTERN[y.pattern].flag) - Number(PATTERN[x.pattern].flag) || y.ai_sessions - x.ai_sessions)
                      .map((u) => (
                        <tr key={u.url} className={cx(u.pattern === "ai_substitution_candidate" && "bg-warn-bg/50")}>
                          <td className="py-2 font-medium text-fg">{path(u.url)}</td>
                          <td className="py-2 text-right">
                            {fmtInt(u.citations)} <span className="text-[11px] text-muted">{u.citation_velocity > 0 ? `+${u.citation_velocity}` : u.citation_velocity < 0 ? u.citation_velocity : ""}</span>
                          </td>
                          <td className="py-2 text-right">
                            {fmtInt(u.ai_sessions)} {u.session_velocity_pct !== null && <Delta value={u.session_velocity_pct} confidence="high" digits={0} suffix="%" />}
                          </td>
                          <td className="py-2 text-right">{fmtInt(u.conversions)}</td>
                          <td className="py-2 text-right">{fmtPct(u.cvr, 1)}</td>
                          <td className="py-2 pl-4">
                            {PATTERN[u.pattern].flag ? (
                              <Badge tone={u.pattern === "ai_substitution_candidate" ? "warn" : "neutral"}>
                                <Icon name="flag" size={11} /> {PATTERN[u.pattern].label}
                              </Badge>
                            ) : (
                              <span className="text-fg-2">{PATTERN[u.pattern].label}</span>
                            )}
                            <span className="sr-only"> — {PATTERN[u.pattern].tip}</span>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              <p className="text-[12px] text-muted">Correlation only: these figures move together with visibility; they do not show that one moved the other.</p>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
