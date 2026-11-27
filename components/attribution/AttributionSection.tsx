"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { enableAttribution, getAttribution, getAttributionConfig } from "@/lib/api/attribution";
import type { AttributionConfig, AttributionPattern, AttributionRow } from "@/lib/api/contract";
import { ApiError, unwrap } from "@/lib/api/errors";
import { ATTRIBUTION_COPY } from "@/lib/copy/metrics";
import { DASH, fmtDateTime, fmtInt, fmtPct } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { useToasts } from "@/components/feedback/toast";
import { MetricLabel } from "@/components/metrics";
import { useProject, useProjectFilters } from "@/components/project/useProject";
import { StepUpDialog } from "@/components/settings/StepUpDialog";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { PermissionReason, reasonId } from "@/components/ui/PermissionReason";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { useCan } from "@/lib/permissions/useCan";
import { useWorkspaceTimezone } from "@/lib/session";
import { AttributionTotals } from "./AttributionTotals";
import { GscCorrelation } from "./GscCorrelation";
import { SectionExport } from "./SectionExport";

const PATTERN: Record<Exclude<AttributionPattern, "insufficient_data">, { label: string; flag: boolean }> = {
  dual_visibility: { label: "dual visibility", flag: false },
  ai_only: { label: "AI only", flag: false },
  organic_only: { label: "organic only", flag: false },
  ai_substitution_candidate: { label: "AI substitution candidate", flag: true },
  invisible_both: { label: "invisible in both", flag: true },
};

const path = (u: string) => {
  try {
    return new URL(u).pathname;
  } catch {
    return u;
  }
};

/** The origin must be exactly what the API accepts: scheme://host[:port] and nothing more. */
const originError = (v: string): string | null => {
  if (!URL.canParse(v)) return "Enter an origin such as https://example.com (scheme, host and optional port only).";
  const u = new URL(v);
  return (u.protocol === "https:" || u.protocol === "http:") && u.origin === v.toLowerCase() ? null : "Enter an origin such as https://example.com (scheme, host and optional port only).";
};

/**
 * The measured-floor frame: every figure in this section renders inside it, so the caveat cannot be left off a figure.
 * What the API served is what is shown, as measured.
 */
function MeasuredFloor({ children }: { children: ReactNode }) {
  return (
    <div className="space-y-4">
      <p className="flex items-start gap-2 rounded-xl bg-primary px-4 py-3 text-ui text-on-primary" data-measured-floor>
        <Icon name="info" size={14} className="mt-0.5" /> {ATTRIBUTION_COPY.floor}
      </p>
      {children}
    </div>
  );
}

/** Never-received, stale and live are three different states, each in words as well as colour. */
function receivingState(c: AttributionConfig | null, tz: string): { tone: "ok" | "warn" | "muted"; text: string; live: boolean } {
  if (!c) return { tone: "muted", text: "not set up", live: false };
  if (c.status === "receiving") return { tone: "ok", text: `receiving · last event ${fmtDateTime(c.last_event_at, tz)}`, live: true };
  if (c.status === "stale") return { tone: "warn", text: `stale · last event ${fmtDateTime(c.last_event_at, tz)}`, live: false };
  return { tone: "warn", text: "waiting for the first visit", live: false };
}

/**
 * Outcome attribution — /p/{project}/attribution (page-inventory §12, STORY-116). Reads only the served routes:
 * GET and POST /projects/{id}/attribution/config and GET /projects/{id}/attribution. A measured floor, never
 * counted, never grown into a total; Search Console beside Nominara's data, never blended; correlation only.
 */
export function AttributionSection() {
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const { slug, project, ws, me } = useProject();
  const { filters } = useProjectFilters(slug);
  const pid = project?.id ?? "";
  const tz = useWorkspaceTimezone();
  const tf = (["7d", "30d", "90d"] as const).find((t) => t === filters.timeframe) ?? "30d";
  const can = useCan("workspace:update", { projectId: pid });
  const [origin, setOrigin] = useState<string | null>(null);
  const [originInvalid, setOriginInvalid] = useState<string | null>(null);
  const [stepUp, setStepUp] = useState<string[] | null>(null);
  const originValue = origin ?? (project ? `https://${project.root_domain}` : "");

  const configKey = qk.attributionConfig(ws ?? "", pid);
  const config = useQuery({ queryKey: configKey, queryFn: async () => unwrap(await getAttributionConfig(pid)).config, enabled: !!ws && !!project && can.allowed, retry: (n, e) => !(e instanceof ApiError && e.status === 403) && n < 2, refetchInterval: (q) => (q.state.data && !q.state.data.receiving && q.state.data.status === "pending" ? 5_000 : false) });
  // The report does not wait on the beacon: Search Console alone fills it, and it is simply empty with neither.
  const report = useQuery({ queryKey: qk.attribution(ws ?? "", pid, tf), queryFn: async () => unwrap(await getAttribution(pid, tf)), enabled: !!ws && !!project, placeholderData: (p) => p });

  const enable = useMutation({
    mutationFn: async (o: string) => unwrap(await enableAttribution(pid, [o])),
    onSuccess: (c) => {
      setStepUp(null);
      qc.setQueryData(configKey, c);
    },
    onError: (e: Error) => {
      if (e instanceof ApiError && e.problem.code === "step_up_required") {
        const methods = (e.problem.details as { methods?: string[] } | undefined)?.methods;
        return setStepUp(methods?.length ? methods : ["email_otp"]);
      }
      push({ title: "Couldn't enable tracking", body: e.message, tone: "critical" });
    },
  });
  const submit = () => {
    const err = originError(originValue.trim());
    setOriginInvalid(err);
    if (!err) enable.mutate(originValue.trim().toLowerCase());
  };
  const copy = (text: string) =>
    navigator.clipboard?.writeText(text).then(
      () => push({ title: "Snippet copied" }),
      () => push({ title: "Copy failed", body: "Select the text and copy it by hand.", tone: "critical" }),
    );

  if (!project || !ws) return <Skeleton className="m-6 h-96" />;
  // The config read itself needs workspace:update. A role without it (or a 403 that says so) reads the report below; it is not an outage.
  const readOnly = !can.pending && (!can.allowed || (config.error instanceof ApiError && config.error.status === 403));
  const c = config.data ?? null;
  const rs = receivingState(c, tz);
  const r = report.data;
  const gscConnected = !!r?.gsc_connected;
  const rows = r ? [...r.rows].sort((x, y) => Number(y.flagged) - Number(x.flagged) || y.ai_sessions - x.ai_sessions) : [];

  return (
    <div className="mx-auto w-full max-w-page space-y-4 px-6 py-6">
      <section aria-label="Outcome attribution" className="space-y-4">
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex flex-col gap-1.5">
            <p className="font-mono text-2xs tracking-widest text-muted uppercase">Outcome attribution · correlation, not causation</p>
            <h1 id="oa-h" className="text-3xl leading-tight font-semibold tracking-tight text-fg">
              Did visibility bring traffic?
            </h1>
            <p className="text-ui text-fg-2">Do AI answers send you visitors who convert? {ATTRIBUTION_COPY.optional}</p>
          </div>
          {!readOnly && !config.isLoading && !config.isError && (
            <div className="ml-auto flex flex-wrap items-center gap-2 text-xs/inherit font-semibold">
              <span className={cx("inline-flex h-8 items-center gap-1.5 rounded-full border bg-surface px-3", rs.tone === "ok" ? "border-ok text-ok" : rs.tone === "warn" ? "border-warn text-warn" : "border-line-strong text-muted")}>
                <Icon name={rs.live ? "check" : rs.tone === "warn" ? "info" : "x"} size={12} />
                AI referral tracking: {rs.text}
              </span>
              {r && (
                <span className={cx("inline-flex h-8 items-center gap-1.5 rounded-full border bg-surface px-3", gscConnected ? "border-ok text-ok" : "border-line-strong text-muted")}>
                  <Icon name={gscConnected ? "check" : "x"} size={12} /> Search Console: {gscConnected ? "connected" : "not connected"}
                </span>
              )}
            </div>
          )}
        </div>
        <div className="space-y-4">
          {can.pending || config.isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : readOnly ? (
            <div className="space-y-2 rounded-xl border border-line bg-surface p-5 text-ui text-fg-2">
              <p>Setting up AI referral tracking needs permission to change this workspace. The report below is still yours to read.</p>
              <Button variant="primary" size="sm" disabled aria-describedby="oa-perm-reason">
                Get the snippet — free
              </Button>
              {can.allowed ? (
                <p id="oa-perm-reason" data-permission-reason className="text-2xs text-muted">
                  You do not have permission to set this up.
                </p>
              ) : (
                <PermissionReason id="oa-perm-reason" can={can} className="block" />
              )}
            </div>
          ) : config.isError ? (
            <ErrorState message={config.error.message} onRetry={() => config.refetch()} />
          ) : !c ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="space-y-3 rounded-xl border border-line bg-surface p-5 text-ui text-fg-2">
                <h2 className="text-ui font-semibold text-fg">What this shows once it&apos;s on</h2>
                <ul className="list-disc space-y-1 pl-5">
                  <li>Each page&apos;s citations joined to the AI-referred sessions it receives, and the conversions inside them.</li>
                  <li>Pages cited more but visited less, flagged as a co-movement to look at.</li>
                  <li>Search Console AI-surface impressions beside them, never blended.</li>
                </ul>
                <p className="text-xs/inherit text-muted">One aggregated beacon. No per-visitor rows, no cookies, no full IP addresses are stored.</p>
              </div>
              <form
                className="space-y-3 rounded-xl border border-line bg-surface p-5"
                onSubmit={(e) => {
                  e.preventDefault();
                  submit();
                }}
              >
                <p className="text-ui text-fg">Add one line to your site, or connect Google Search Console.</p>
                <label className="block text-xs/inherit text-muted">
                  Site origin the beacon may be sent from
                  <input aria-label="Site origin" value={originValue} onChange={(e) => setOrigin(e.target.value)} aria-invalid={!!originInvalid} className="mt-1 block h-8 w-full rounded-md border border-line-input bg-surface px-2 font-mono text-ui text-fg" />
                </label>
                {originInvalid && <p className="text-xs/inherit text-critical">{originInvalid}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="primary" size="sm" type="submit" disabled={!can.allowed || enable.isPending} aria-describedby={reasonId(can, "oa-perm-reason")}>
                    Get the snippet — free
                  </Button>
                  <Link href="/settings/integrations" className="inline-flex h-8 items-center gap-1 rounded-md border border-line px-3 text-ui font-medium text-fg-2 hover:bg-surface-2">
                    Connect Search Console <Icon name="arrowRight" size={12} />
                  </Link>
                </div>
                <PermissionReason id="oa-perm-reason" can={can} />
              </form>
            </div>
          ) : (
            <div className="space-y-3 rounded-xl border border-line bg-surface p-5">
              {c.snippet && (
                <>
                  <p className="text-ui text-fg">
                    {rs.live ? "The snippet on your pages:" : c.status === "stale" ? ATTRIBUTION_COPY.stale(fmtDateTime(c.last_event_at, tz)) : "Paste this before the closing </head> on every page."}
                    {c.status === "pending" && ` ${ATTRIBUTION_COPY.noEvents}`}
                  </p>
                  <div className="flex items-start gap-2">
                    <pre className="min-w-0 flex-1 overflow-x-auto rounded-lg bg-primary p-3 text-on-primary font-mono text-xs/inherit">{c.snippet}</pre>
                    <Button size="sm" onClick={() => copy(c.snippet ?? "")}>
                      <Icon name="copy" size={13} /> Copy
                    </Button>
                  </div>
                </>
              )}
              <p className="text-xs/inherit text-muted">Sends from: {c.allowed_origins.join(", ")}</p>
            </div>
          )}

          {can.pending || config.isLoading ? null : report.isLoading ? (
            <Skeleton className="h-64 w-full" />
          ) : report.isError ? (
            <ErrorState message={report.error.message} onRetry={() => report.refetch()} />
          ) : r ? (
            <MeasuredFloor>
              <p className="text-ui text-fg-2">{ATTRIBUTION_COPY.threeSignals}</p>
              {r.window_start && r.computed_at ? (
                <p className="text-xs/inherit text-muted">{ATTRIBUTION_COPY.frontier(r.window_start, fmtDateTime(r.computed_at, tz))}</p>
              ) : (
                <p className="text-ui text-fg-2">{ATTRIBUTION_COPY.neverComputed}</p>
              )}
              {r.totals && <AttributionTotals totals={r.totals} windowStart={r.window_start} windowDays={r.window_days} tz={tz} />}
              {gscConnected && <p className="text-xs/inherit text-muted">{ATTRIBUTION_COPY.impressions}</p>}
              {rows.length === 0 ? (
                <EmptyState title="Nothing to list yet" body={ATTRIBUTION_COPY.empty} />
              ) : (
                <div className="overflow-x-auto rounded-xl border border-line bg-surface">
                  <table aria-label="AI sessions, citations and conversions by page" className="w-full min-w-190 text-ui">
                    <thead className="border-b border-line bg-canvas text-left font-mono text-2xs tracking-wider text-muted uppercase">
                      <tr>
                        <th scope="col" className="px-4 py-2.5 font-medium">URL</th>
                        <th scope="col" className="px-3 py-2.5 text-right font-medium">
                          <MetricLabel k="attribution_citations" />
                        </th>
                        <th scope="col" className="px-3 py-2.5 text-right font-medium">
                          <MetricLabel k="attribution_ai_sessions" />
                        </th>
                        <th scope="col" className="px-3 py-2.5 text-right font-medium">Conversions</th>
                        <th scope="col" className="px-3 py-2.5 text-right font-medium">
                          <MetricLabel k="attribution_cvr" />
                        </th>
                        <th scope="col" className="px-3 py-2.5 text-right font-medium">
                          <MetricLabel k="attribution_gsc_impressions" />
                        </th>
                        <th scope="col" className="px-4 py-2.5 font-medium">
                          <MetricLabel k="attribution_pattern" />
                        </th>
                      </tr>
                    </thead>
                    <tbody className="tnum divide-y divide-line font-mono">
                      {rows.map((u) => (
                        <Row key={u.url} u={u} />
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="text-xs/inherit text-muted">Correlation only: these figures move together with visibility; they do not show that one moved the other.</p>
              {/* Nothing to export until the report is computed and lists a page. */}
              {r.computed_at && rows.length > 0 && <SectionExport projectId={pid} timeframe={tf} ws={ws} />}
            </MeasuredFloor>
          ) : null}
        </div>
      </section>
      {/* eslint-disable-next-line nominara/measured-floor -- Search Console figures are Google's own impressions, not referrer-attributed sessions; the floor caveat is about stripped referrers, and this card carries its own independence and correlation notes. */}
      <GscCorrelation projectId={pid} ws={ws} timeframe={tf} tz={tz} />
      {stepUp && <StepUpDialog open methods={stepUp} ws={ws} email={me.data?.user?.email} onVerified={() => enable.mutate(originValue.trim().toLowerCase())} onCancel={() => setStepUp(null)} />}
    </div>
  );
}

function Row({ u }: { u: AttributionRow }) {
  const p = u.pattern === "insufficient_data" ? null : PATTERN[u.pattern];
  const was = (n: number) => `was ${fmtInt(n)}`;
  return (
    <tr className={cx(u.pattern === "ai_substitution_candidate" && "bg-warn-bg/50")}>
      <td className="px-4 py-3 font-medium text-fg">{path(u.url)}</td>
      <td className="px-3 py-3 text-right">
        {fmtInt(u.citations)} <span className="font-sans text-2xs text-muted">{was(u.citations_prior)}</span>
      </td>
      <td className="px-3 py-3 text-right">
        {fmtInt(u.ai_sessions)} <span className="font-sans text-2xs text-muted">{was(u.ai_sessions_prior)}</span>
      </td>
      <td className="px-3 py-3 text-right">{fmtInt(u.conversions)}</td>
      <td className="px-3 py-3 text-right">{u.ai_sessions === 0 ? DASH : fmtPct(u.conversion_rate, 1)}</td>
      <td className="px-3 py-3 text-right">{u.gsc_ai_impressions === null ? DASH : fmtInt(u.gsc_ai_impressions)}</td>
      <td className="px-4 py-3 font-sans">
        {p === null ? (
          <span className="text-muted">{ATTRIBUTION_COPY.insufficient}</span>
        ) : (
          <>
            {p.flag ? (
              <Badge tone={u.pattern === "ai_substitution_candidate" ? "warn" : "neutral"}>
                <Icon name="flag" size={11} /> {p.label}
              </Badge>
            ) : (
              <span className="text-fg-2">{p.label}</span>
            )}
            {u.pattern === "ai_substitution_candidate" && <p className="mt-1 max-w-xs text-2xs text-muted">{ATTRIBUTION_COPY.substitution}</p>}
          </>
        )}
      </td>
    </tr>
  );
}
