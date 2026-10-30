"use client";

import { useQuery } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Fragment, useState } from "react";
import type { SourceDomain, SourceIndex } from "@/lib/api/contract";
import { unwrap } from "@/lib/api/errors";
import { getPlaybook, getSourceIndex } from "@/lib/api/sources";
import { fmtDate, fmtInt, fmtPct, fmtUtc } from "@/lib/format";
import { minPlanFor } from "@/lib/plans/snapshot";
import { qk } from "@/lib/query/keys";
import { ent, useWorkspaceTimezone } from "@/lib/session";
import { EntitlementGate } from "@/components/cost/EntitlementGate";
import { MetricLabel } from "@/components/metrics";
import { useProject, useProjectFilters } from "@/components/project/useProject";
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

/** Month, day and year plus a relative age: a verification kept from an earlier fetch must not read like a fresh one. */
function verifiedAge(iso: string | null | undefined, tz: string): string {
  if (!iso) return "";
  const days = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000));
  const year = new Intl.DateTimeFormat("en-US", { year: "numeric", timeZone: tz }).format(new Date(iso));
  return `${fmtDate(iso, tz)}, ${year} · ${days === 0 ? "today" : `${days}d ago`}`;
}

export function sourcesCsv(idx: SourceIndex): string {
  const rows = [["rank", "domain", "influence", "citations", "prompts", "class", "you_present", "verified_at", "gap", "seedable"], ...idx.domains.map((d, i) => [String(i + 1), d.domain, d.influence.toFixed(3), String(d.citations), String(d.prompts), d.source_class, d.brand_present === null ? "not_verified" : d.brand_present ? "yes" : "no", d.verified_at ?? "", d.gap_severity, String(d.seedable)])];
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

  return (
    <div className="mx-auto w-full max-w-page space-y-4 px-6 py-6">
      <section aria-labelledby="src-h" className="rounded-lg border border-line bg-surface">
        <header className="flex flex-wrap items-center gap-3 px-4 pt-4">
          <div>
            <h1 id="src-h" className="text-ui font-semibold tracking-wide text-fg uppercase">
              Source &amp; citation index
            </h1>
            <p className="text-xs text-muted">Domains feeding answers in this category</p>
          </div>
          {idx.data?.source_coverage !== undefined && (
            <div className="ml-4 flex items-baseline gap-1.5 rounded-md border border-line px-3 py-1.5">
              <span className="text-xs/inherit text-muted">
                <MetricLabel k="source_coverage" />
              </span>
              <span className="tnum text-lg font-semibold text-fg">{idx.data.source_coverage === null ? "—" : fmtInt(idx.data.source_coverage)}</span>
            </div>
          )}
          <div className="ml-auto flex items-start gap-2">
            <Button size="sm" aria-pressed={compare} onClick={() => setCompare((c) => !c)}>
              <Icon name="columns" size={13} /> {compare ? "Hide competitors" : "Compare to competitors"}
            </Button>
            {csv ? (
              <Button size="sm" onClick={download} disabled={!domains.length}>
                <Icon name="download" size={13} /> Export — free
              </Button>
            ) : (
              <EntitlementGate plan={minPlanFor("exports.csv", (v) => v === true)}>
                <Icon name="download" size={13} /> Export
              </EntitlementGate>
            )}
          </div>
        </header>
        <div className="p-4">
          {idx.isLoading ? (
            <Skeleton className="h-64 w-full" />
          ) : idx.isError ? (
            <ErrorState message={idx.error.message} onRetry={() => idx.refetch()} />
          ) : domains.length === 0 ? (
            <EmptyState title="No citations yet" body="The index fills in from the sources engines cite in your tracked answers." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-225 text-ui" aria-label="Source and citation index">
                <thead className="border-b border-line text-left text-2xs text-muted">
                  <tr>
                    <th className="w-8 px-2 py-2 font-medium">#</th>
                    <th className="px-2 py-2 font-medium">Domain</th>
                    <th className="px-2 py-2 text-right font-medium" title="Context weight: citations by slot, corrected for how many prompts the domain influences">
                      Influence
                    </th>
                    <th className="px-2 py-2 text-right font-medium">Cites</th>
                    <th className="px-2 py-2 text-right font-medium">Prompts</th>
                    <th className="px-2 py-2 font-medium">Class</th>
                    <th className="px-2 py-2 font-medium">You?</th>
                    {compare && competitors.map((c) => <th key={c} className="px-2 py-2 font-medium">{c}</th>)}
                    <th className="px-2 py-2 font-medium">Gap</th>
                    <th className="w-28" aria-label="Actions" />
                  </tr>
                </thead>
                <tbody className="tnum divide-y divide-line">
                  {shown.map((d, i) => {
                    const expanded = open.includes(d.domain);
                    const playable = d.seedable && (d.gap_severity === "critical" || d.gap_severity === "high");
                    return (
                      <Fragment key={d.domain}>
                        <tr>
                          <td className="px-2 py-2.5 text-muted">{i + 1}</td>
                          <td className="px-2 py-2.5">
                            <button type="button" aria-expanded={expanded} onClick={() => setOpen((x) => (expanded ? x.filter((y) => y !== d.domain) : [...x, d.domain]))} className="inline-flex items-center gap-1 font-medium text-fg">
                              <Icon name={expanded ? "chevronDown" : "chevronRight"} size={12} className="text-muted" />
                              {d.domain}
                            </button>
                          </td>
                          <td className="px-2 py-2.5 text-right font-medium text-fg">{fmtPct(d.influence, 1)}</td>
                          <td className="px-2 py-2.5 text-right">{fmtInt(d.citations)}</td>
                          <td className="px-2 py-2.5 text-right">{d.prompts}</td>
                          <td className="px-2 py-2.5 text-fg-2">{CLASS[d.source_class]}</td>
                          <td className="px-2 py-2.5">
                            {d.brand_present === null ? (
                              <span className="text-muted">not verified yet</span>
                            ) : (
                              <span className={cx("inline-flex flex-col", d.brand_present ? "text-ok" : "text-critical")} title={d.verified_at ? `Verified by fetching the cited page · ${fmtUtc(d.verified_at)}` : undefined}>
                                <span className="inline-flex items-center gap-1">
                                  <Icon name={d.brand_present ? "check" : "x"} size={13} />
                                  {d.brand_present ? "yes" : "no"}
                                </span>
                                <span className="text-2xs text-muted">verified {verifiedAge(d.verified_at, tz)}</span>
                              </span>
                            )}
                          </td>
                          {compare &&
                            competitors.map((c) => (
                              <td key={c} className="px-2 py-2.5">
                                {d.competitors_present.includes(c) ? <Icon name="check" size={13} className="text-fg-2" title="present" /> : <span className="text-subtle">—</span>}
                              </td>
                            ))}
                          <td className="px-2 py-2.5">
                            <Gap d={d} />
                          </td>
                          <td className="px-2 py-2 text-right">
                            {playable && (
                              <Button size="sm" onClick={() => setPlaybook(d.domain)}>
                                Playbook <Icon name="arrowRight" size={12} />
                              </Button>
                            )}
                          </td>
                        </tr>
                        {expanded && (
                          <tr className="bg-surface-2/50">
                            <td />
                            <td colSpan={compare ? 8 + competitors.length : 8} className="px-2 py-2 text-xs/inherit text-fg-2">
                              {d.top_urls.map((u) => (
                                <span key={u.url} className="mr-5 inline-flex items-center gap-1">
                                  <a href={`https://${u.url}`} target="_blank" rel="noreferrer noopener" className="text-primary-ink hover:underline">
                                    {u.url.replace(d.domain, "")}
                                  </a>
                                  <span className="text-muted">{u.citations} cites</span>
                                </span>
                              ))}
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
          {domains.length > 5 && (
            <button type="button" onClick={() => setAll((a) => !a)} className="mt-3 inline-flex items-center gap-1 text-xs/inherit font-medium text-primary-ink hover:underline">
              {all ? "Show the top 5" : `${domains.length - 5} more domains`} <Icon name={all ? "chevronDown" : "chevronRight"} size={12} />
            </button>
          )}
          <p className="mt-3 text-xs/inherit text-muted">Presence is verified by fetching each cited page and matching your brand — never assumed — and cached for 30 days. Only critical and high gaps on seedable domains get a playbook.</p>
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
