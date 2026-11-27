"use client";

import { useQuery } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Fragment, useState } from "react";
import type { SourceDomain, SourceIndex } from "@/lib/api/contract";
import { unwrap } from "@/lib/api/errors";
import { getPlaybook, getSourceIndex } from "@/lib/api/sources";
import { fmtInt, fmtPct, fmtUtc, fmtVerifiedAge } from "@/lib/format";
import { minPlanFor } from "@/lib/plans/snapshot";
import { qk } from "@/lib/query/keys";
import { ent, useWorkspaceTimezone } from "@/lib/session";
import { EntitlementGate } from "@/components/cost/EntitlementGate";
import { MetricLabel } from "@/components/metrics";
import { useProject, useProjectFilters } from "@/components/project/useProject";
import { ROW_PAD, useDensity } from "@/lib/design/density";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Drawer";
import { Icon } from "@/components/ui/Icon";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";

const CLASS: Record<string, string> = {
  community_forum: "community",
  review_marketplace: "review market",
  developer_platform: "developer platform",
  encyclopedic: "encyclopedic",
  news_media: "news",
  blog: "blog",
  vendor_owned: "competitor-owned",
  academic: "academic",
  government: "government",
};

function Gap({ d }: { d: SourceDomain }) {
  if (!d.seedable) return <span className="text-xs/inherit text-muted">— not seedable</span>;
  if (d.gap_severity === "none" || d.gap_severity === null) return <span className="text-muted">—</span>;
  const tone = d.gap_severity === "critical" ? "critical" : d.gap_severity === "high" ? "warn" : "neutral";
  return (
    <Badge tone={tone}>
      {(d.gap_severity === "critical" || d.gap_severity === "high") && <Icon name="alert" size={11} />}
      {d.gap_severity.toUpperCase()} · seedable
    </Badge>
  );
}

export function sourcesCsv(idx: SourceIndex): string {
  const rows = [["rank", "domain", "influence", "citations", "prompts", "class", "you_present", "verified_at", "gap", "seedable"], ...idx.domains.map((d, i) => [String(i + 1), d.domain, d.influence.toFixed(3), String(d.citations), String(d.prompts), d.source_class, d.brand_present === null || !d.verified_at ? "not_verified" : d.brand_present ? "yes" : "no", d.verified_at ?? "", d.gap_severity, String(d.seedable)])];
  return [...rows, [], ["# Window", `${idx.window.from} to ${idx.window.to}`], ["# Presence", "verified by fetching each cited URL; cached 30 days"]].map((r) => r.join(",")).join("\n");
}

/**
 * Sources — /p/{project}/sources (page-inventory §8, FR-SR-01a…04a): which sites feed answers here,
 * and am I on them? Playbooks only for critical/high gaps on seedable domains.
 */
export function SourcesSection() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const { slug, project, ws, ents } = useProject();
  const { filters } = useProjectFilters(slug);
  const pid = project?.id ?? "";
  const tz = useWorkspaceTimezone();
  const tf = ["7d", "30d", "90d"].includes(filters.timeframe) ? filters.timeframe : "30d";
  const idx = useQuery({ queryKey: qk.sources(ws ?? "", pid, tf), queryFn: async () => unwrap(await getSourceIndex(pid, tf)), enabled: !!ws && !!project, placeholderData: (p) => p });
  const [open, setOpen] = useState<string[]>(["reddit.com"]);
  const [all, setAll] = useState(false);
  const [compare, setCompare] = useState(false);
  const playbookDomain = search.get("playbook");
  const playbook = useQuery({ queryKey: qk.playbook(ws ?? "", pid, playbookDomain ?? ""), queryFn: async () => unwrap(await getPlaybook(pid, playbookDomain!)), enabled: !!playbookDomain && !!project });
  const setPlaybook = (d: string | null) => {
    const q = new URLSearchParams(search.toString());
    if (d) q.set("playbook", d);
    else q.delete("playbook");
    router.replace(`${pathname}?${q}`, { scroll: false });
  };

  const density = useDensity("general");
  const pad = ROW_PAD[density];
  if (!project || !ws) return <Skeleton className="m-6 h-96" />;
  const domains = idx.data?.domains ?? [];
  const shown = all ? domains : domains.slice(0, 5);
  const competitors = [...new Set(domains.flatMap((d) => d.competitors_present))];
  const csv = ent(ents.data, "exports.csv") === true;

  const download = () => {
    const blob = new Blob([sourcesCsv(idx.data!)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${slug}-sources-${tf}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const TH = "px-2 py-2.5 font-medium";

  return (
    <div className="mx-auto w-full max-w-page space-y-4 px-6 py-6">
      <section aria-labelledby="src-h" className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <div className="flex flex-col gap-1.5">
          <p className="font-mono text-2xs tracking-widest text-muted uppercase">
            Source &amp; citation index · <span className="tnum">{tf.toUpperCase()}</span>
            {idx.data?.source_coverage !== undefined && (
              <>
                {" · "}
                <MetricLabel k="source_coverage" />{" "}
                <span className="tnum font-semibold text-fg">{idx.data.source_coverage === null ? "—" : fmtInt(idx.data.source_coverage)}</span>
              </>
            )}
          </p>
          <h1 id="src-h" className="text-3xl leading-tight font-semibold tracking-tight text-fg">
            Which sites feed the answers — and are you on them
          </h1>
        </div>
        <div className="ml-auto flex items-start gap-2">
          {csv ? (
            <Button size="sm" onClick={download} disabled={!domains.length}>
              <Icon name="download" size={13} /> Export — free
            </Button>
          ) : (
            <EntitlementGate plan={minPlanFor("exports.csv", (v) => v === true)}>
              <Icon name="download" size={13} /> Export
            </EntitlementGate>
          )}
          <Button size="sm" aria-pressed={compare} onClick={() => setCompare((c) => !c)}>
            <Icon name="columns" size={13} /> {compare ? "Hide competitors" : "Compare to competitors"}
          </Button>
        </div>
      </section>

      <section aria-label="Source and citation index" className="overflow-hidden rounded-lg border border-line bg-surface">
        {idx.isLoading ? (
          <Skeleton className="m-4 h-64" />
        ) : idx.isError ? (
          <div className="p-4">
            <ErrorState message={idx.error.message} onRetry={() => idx.refetch()} />
          </div>
        ) : domains.length === 0 ? (
          <div className="p-4">
            <EmptyState title="No citations yet" body="The index fills in from the sources engines cite in your tracked answers." />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-225 text-ui" aria-label="Source and citation index">
              <thead className="border-b border-line bg-canvas text-left font-mono text-2xs tracking-wider text-muted uppercase">
                <tr>
                  <th scope="col" className="w-10 px-4 py-2.5 font-medium">#</th>
                  <th scope="col" className={TH}>Domain</th>
                  <th scope="col" className={TH} title="Context weight: citations by slot, corrected for how many prompts the domain influences">
                    Influence
                  </th>
                  <th scope="col" className={TH}>Cites</th>
                  <th scope="col" className={TH}>Prompts</th>
                  <th scope="col" className={TH}>Class</th>
                  <th scope="col" className={TH}>You?</th>
                  {compare && competitors.map((c) => <th key={c} scope="col" className={TH}>{c}</th>)}
                  <th scope="col" className={TH}>Gap</th>
                  <th scope="col" className="w-28" aria-label="Actions" />
                </tr>
              </thead>
              <tbody className="tnum divide-y divide-line">
                {shown.map((d, i) => {
                  const expanded = open.includes(d.domain);
                  const playable = d.seedable && (d.gap_severity === "critical" || d.gap_severity === "high");
                  return (
                    <Fragment key={d.domain}>
                      <tr>
                        <td className={cx("px-4 font-mono text-muted", pad)}>{i + 1}</td>
                        <td className={cx("px-2", pad)}>
                          <button type="button" aria-expanded={expanded} onClick={() => setOpen((x) => (expanded ? x.filter((y) => y !== d.domain) : [...x, d.domain]))} className="inline-flex min-h-6 items-center gap-1.5 font-semibold text-fg">
                            <Icon name={expanded ? "chevronDown" : "chevronRight"} size={12} className="text-muted" />
                            {d.domain}
                          </button>
                        </td>
                        <td className={cx("px-2", pad)}>
                          <div className="flex items-center gap-2">
                            <span className="w-12 font-mono font-medium text-fg">{fmtPct(d.influence, 1)}</span>
                            <span aria-hidden="true" className="h-1.5 w-18 overflow-hidden rounded-full bg-line">
                              <span className="block h-full bg-primary" style={{ width: `${Math.max(0, Math.min(100, d.influence * 250))}%` }} />
                            </span>
                          </div>
                        </td>
                        <td className={cx("px-2 font-mono", pad)}>{fmtInt(d.citations)}</td>
                        <td className={cx("px-2 font-mono", pad)}>{d.prompts}</td>
                        <td className={cx("px-2 text-fg-2", pad)}>{CLASS[d.source_class]}</td>
                        <td className={cx("px-2", pad)}>
                          {d.brand_present === null || !d.verified_at ? (
                            <span className="text-muted">not verified yet</span>
                          ) : (
                            <span className={cx("inline-flex flex-col font-semibold", d.brand_present ? "text-ok" : "text-critical")} title={`Verified by fetching the cited page · ${fmtUtc(d.verified_at)}`}>
                              <span className="inline-flex items-center gap-1">
                                <Icon name={d.brand_present ? "check" : "x"} size={13} />
                                {d.brand_present ? "yes" : "no"}
                              </span>
                              <span className="text-2xs font-normal text-muted">verified {fmtVerifiedAge(d.verified_at, tz)}</span>
                            </span>
                          )}
                        </td>
                        {compare &&
                          competitors.map((c) => (
                            <td key={c} className={cx("px-2", pad)}>
                              {d.competitors_present.includes(c) ? <Icon name="check" size={13} className="text-fg-2" title="present" /> : <span className="text-subtle">—</span>}
                            </td>
                          ))}
                        <td className={cx("px-2", pad)}>
                          <Gap d={d} />
                        </td>
                        <td className="px-4 py-2 text-right">
                          {playable && (
                            <Button size="sm" variant="primary" onClick={() => setPlaybook(d.domain)}>
                              Playbook <Icon name="arrowRight" size={12} />
                            </Button>
                          )}
                        </td>
                      </tr>
                      {expanded && (
                        <tr>
                          <td />
                          <td colSpan={compare ? 8 + competitors.length : 8} className="px-2 pb-3">
                            <div className="flex flex-col gap-1 rounded-md bg-canvas px-3 py-2.5 text-xs/inherit text-fg-2">
                              {d.top_urls.map((u) => (
                                <span key={u.url} className="flex items-center justify-between gap-3">
                                  <a href={`https://${u.url}`} target="_blank" rel="noreferrer noopener" className="font-mono text-primary-ink hover:underline">
                                    {u.url.replace(d.domain, "")}
                                  </a>
                                  <span className="text-muted">{u.citations} cites</span>
                                </span>
                              ))}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="space-y-2 border-t border-line px-4 py-2.5">
          {domains.length > 5 && (
            <button type="button" onClick={() => setAll((a) => !a)} className="inline-flex min-h-6 items-center gap-1 text-xs/inherit font-medium text-primary-ink hover:underline">
              {all ? "Show the top 5" : `${domains.length - 5} more domains`} <Icon name={all ? "chevronDown" : "chevronRight"} size={12} />
            </button>
          )}
          <p className="text-xs/inherit text-muted">Presence is verified by fetching each cited page and matching your brand — never assumed — and cached for 30 days. Only critical and high gaps on seedable domains get a playbook.</p>
        </div>
      </section>

      <Drawer
        open={!!playbookDomain}
        onOpenChange={(o) => !o && setPlaybook(null)}
        title={playbookDomain ? `Playbook — ${playbookDomain}` : ""}
        subtitle="A brief for a person to carry out. Nominara never posts on your behalf."
      >
        {playbook.isLoading ? (
          <Skeleton className="h-64 w-full" />
        ) : playbook.isError ? (
          <ErrorState message={playbook.error.message} />
        ) : playbook.data ? (
          <div className="space-y-5 text-ui">
            <section>
              <h3 className="mb-1 text-xs/inherit font-semibold tracking-wide text-muted uppercase">Why it matters</h3>
              <p className="text-fg-2">{playbook.data.why}</p>
              <p className="mt-1 text-fg-2">
                Target:{" "}
                <a className="text-primary-ink hover:underline" href={`https://${playbook.data.target_url}`} target="_blank" rel="noreferrer noopener">
                  {playbook.data.target_url}
                </a>
              </p>
            </section>
            <section>
              <h3 className="mb-1 text-xs/inherit font-semibold tracking-wide text-muted uppercase">The platform&apos;s own rules</h3>
              {playbook.data.rules.length === 0 ? (
                <p className="flex gap-2 rounded-md bg-surface-2 px-3 py-2 text-fg-2">
                  <Icon name="info" size={14} className="mt-0.5" />
                  <span>
                    <span className="font-semibold">Rules unavailable.</span> {playbook.data.rules_unavailable_reason ? `${playbook.data.rules_unavailable_reason} ` : ""}Read the platform&apos;s own rules before you post.
                  </span>
                </p>
              ) : (
                <ul className="space-y-2">
                  {playbook.data.rules.map((r) => (
                    <li key={r.quote} className="border-l-2 border-line-strong pl-3">
                      <q className="text-fg">{r.quote}</q>{" "}
                      <a href={r.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-0.5 text-xs/inherit text-primary-ink hover:underline">
                        source <Icon name="external" size={11} />
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section>
              <h3 className="mb-1 text-xs/inherit font-semibold tracking-wide text-muted uppercase">A useful contribution</h3>
              <ol className="list-decimal space-y-1 pl-5 text-fg-2">
                {playbook.data.outline.map((o) => (
                  <li key={o}>{o}</li>
                ))}
              </ol>
            </section>
            <section className="rounded-md bg-info-bg px-3 py-2 text-info">
              <span className="font-semibold">Disclosure:</span> {playbook.data.disclosure}
            </section>
            <section>
              <h3 className="mb-1 text-xs/inherit font-semibold tracking-wide text-muted uppercase">Do not</h3>
              <ul className="space-y-1">
                {playbook.data.do_not.map((x) => (
                  <li key={x} className="flex items-start gap-1.5 text-fg-2">
                    <Icon name="x" size={13} className="mt-0.5 text-critical" />
                    {x}
                  </li>
                ))}
              </ul>
            </section>
            <section>
              <h3 className="mb-1 text-xs/inherit font-semibold tracking-wide text-muted uppercase">How we verify it</h3>
              <p className="text-fg-2">{playbook.data.verification}</p>
            </section>
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}
