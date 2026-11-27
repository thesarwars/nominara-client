"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { AuxAuditView as AuxAudit, AuxCategory, AuxFindingView as AuxFinding } from "@/lib/api/pending";
import { createFindingTask, getLatestAudit, listFindings, previewAudit, startAudit, updateFinding } from "@/lib/api/aux";
import { ApiError, unwrap } from "@/lib/api/errors";
import { getRenderingQuality } from "@/lib/api/projects";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { priceLabel } from "@/lib/credits/schedule";
import { fmtDate, fmtDateTime, fmtInt } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { useWallet, useWalletSink, useWorkspaceTimezone } from "@/lib/session";
import { MetricLabel } from "@/components/metrics";
import { patchView } from "@/lib/api/patch-view";
import { PatchBlock } from "@/components/patch/PatchBlock";
import { useProject } from "@/components/project/useProject";
import { useToasts } from "@/components/feedback/toast";
import { Badge } from "@/components/ui/Badge";
import { CostButton } from "@/components/cost/CostButton";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Overlay";
import { RowMenu } from "@/components/ui/RowMenu";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { VerifyDomain } from "./VerifyDomain";

/** The five displayed subscores (page-inventory §10): freshness and entity clarity share a slot. */
const SLOTS: { label: string; cats: AuxCategory[] }[] = [
  { label: "Crawler access", cats: ["crawler_access"] },
  { label: "Structured data", cats: ["structured_data"] },
  { label: "Context fitness", cats: ["context_fitness"] },
  { label: "Render mode", cats: ["render_mode"] },
  { label: "Freshness + entity", cats: ["freshness", "entity_clarity"] },
];
const TRIGGER: Record<AuxAudit["trigger"], string> = { scheduled: "Scheduled audit · free", onboarding: "Onboarding audit · free", post_fix: "Post-fix audit · free", manual: "Manual audit" };
const SEV_TONE = { critical: "critical", high: "warn", medium: "neutral", low: "neutral", info: "neutral" } as const;
const SEV_ICON = { critical: "x", high: "alert", medium: "alert", low: "info", info: "info" } as const;
const SEV_RANK = { critical: 0, high: 1, medium: 2, low: 3, info: 4 } as const;
const OPEN: AuxFinding["status"][] = ["open", "acknowledged", "in_progress", "regressed"];

/** What the evidence says, from either served form (a site file, or a page selector). */
function evidenceText(e: AuxFinding["evidence"]): string {
  if ("file" in e) return [`${e.file}: ${e.reason}`, e.snippet].filter(Boolean).join("\n");
  return e.snippet ?? "—";
}
const pathOf = (url: string | null) => {
  if (!url) return null;
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
};

function slotScore(a: AuxAudit, cats: AuxCategory[]) {
  const rows = a.categories.filter((c) => cats.includes(c.category));
  const w = rows.reduce((s, c) => s + c.weight, 0);
  return w ? Math.round((rows.reduce((s, c) => s + c.weight * c.subscore, 0) / w) * 10) / 10 : null;
}

/**
 * AUX Health — /p/{project}/aux (page-inventory §10): can AI agents fetch, parse and fit this site?
 * Prioritisation, not enumeration; a finding resolves only when a later audit fails to reproduce it.
 */
export function AuxSection() {
  const search = useSearchParams();
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const { slug, project, ws } = useProject();
  const pid = project?.id ?? "";
  const enabled = !!ws && !!project;
  const tz = useWorkspaceTimezone();
  const sink = useWalletSink(ws);
  const wallet = useWallet(ws);
  const audits = useQuery({ queryKey: qk.auxAudit(ws ?? "", pid), queryFn: async () => unwrap(await getLatestAudit(pid)), enabled });
  const hasAudit = !!audits.data?.[0];
  // The price is the API's own preview (owner decision 39), fetched with nothing charged; the same figure is echoed on confirm.
  const preview = useQuery({ queryKey: qk.auxPreview(ws ?? "", pid), queryFn: async () => unwrap(await previewAudit(pid)), enabled: enabled && hasAudit });
  const findings = useQuery({ queryKey: qk.auxFindings(ws ?? "", pid), queryFn: async () => unwrap(await listFindings(pid)), enabled });
  // The rendering attributes each finding suppresses, for the way back from a finding to the Overview card (FR-AX-UI-03).
  const rendering = useQuery({ queryKey: qk.rendering(ws ?? "", pid), queryFn: async () => unwrap(await getRenderingQuality(pid)), enabled });
  const [patchOpen, setPatchOpen] = useState<string[]>([]);
  const [verify, setVerify] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [wontFix, setWontFix] = useState<AuxFinding | null>(null);
  const [reason, setReason] = useState("");
  const focus = search.get("finding");
  const base = `/p/${slug}`;

  useEffect(() => {
    if (!focus || !findings.data) return;
    const el = [...document.querySelectorAll<HTMLElement>("[data-finding-id]")].find((n) => n.dataset.findingId === focus) ?? document.getElementById(`finding-${focus}`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [focus, findings.data]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: qk.auxFindings(ws ?? "", pid) });
    qc.invalidateQueries({ queryKey: qk.tasks(ws ?? "", pid) });
    qc.invalidateQueries({ queryKey: qk.actionItems(ws ?? "") });
  };
  const update = useMutation({
    mutationFn: async (v: { f: AuxFinding; body: Parameters<typeof updateFinding>[1] }) => unwrap(await updateFinding(v.f.finding_id, v.body)),
    onSuccess: () => {
      refresh();
      setWontFix(null);
      setReason("");
    },
    onError: (e: Error) => push({ title: "Couldn't update the finding", body: e.message, tone: "critical" }),
  });
  const task = useMutation({
    mutationFn: async (f: AuxFinding) => unwrap(await createFindingTask(f.finding_id)),
    onSuccess: (t) => {
      refresh();
      push({ title: "Task created", body: t.title, href: `${base}/plan?task=${t.task_id}` });
    },
    onError: (e: Error) => push({ title: "Couldn't create the task", body: e.message, tone: "critical" }),
  });
  const bulk = useMutation({
    mutationFn: async (list: AuxFinding[]) => {
      for (const f of list) unwrap(await createFindingTask(f.finding_id));
      return list.length;
    },
    onSuccess: (n) => {
      refresh();
      push({ title: `${n} task${n === 1 ? "" : "s"} created`, href: `${base}/plan` });
    },
    onError: (e: Error) => {
      refresh();
      push({ title: "Some tasks weren't created", body: e.message, tone: "critical" });
    },
  });
  const audit = audits.data?.[0] ?? null;
  const reaudit = useMutation({
    mutationFn: async () => unwrap(await startAudit(pid, preview.data!.credits), sink),
    onSuccess: (a) => {
      setConfirm(false);
      qc.invalidateQueries({ queryKey: qk.auxAudit(ws ?? "", pid) });
      qc.invalidateQueries({ queryKey: qk.auxPreview(ws ?? "", pid) });
      refresh();
      qc.invalidateQueries({ queryKey: qk.summary(ws ?? "") });
      // The API answers 202: the audit is queued, or it already failed and was refunded. Say which; the score arrives with the audit.
      const charged = `Charged ${priceLabel(a.credits_charged)}.`;
      if (a.status === "failed") push({ title: "The audit didn't run", body: `${charged} ${a.credits_refunded > 0 ? `${priceLabel(a.credits_refunded)} refunded.` : "Nothing was refunded."}`, tone: "critical" });
      else push({ title: a.status === "completed" || a.status === "partial" ? "Audit complete" : "Audit started", body: `${charged}${a.credits_refunded > 0 ? ` ${priceLabel(a.credits_refunded)} refunded.` : ""}${a.status === "partial" ? " Some rules could not run." : ""}` });
    },
    onError: (e: Error) => {
      if (e instanceof ApiError && e.problem.code === "price_changed") qc.invalidateQueries({ queryKey: qk.auxPreview(ws ?? "", pid) });
      push({ title: "The audit didn't start", body: e.message, tone: "critical" });
    },
  });

  if (!project || !ws) return <Skeleton className="m-6 h-96" />;
  const all = findings.data ?? [];
  const openRows = all.filter((f) => OPEN.includes(f.status));
  // Ordered by impact whenever the API serves one for every open finding; otherwise by severity, and the heading says so rather than claiming impact.
  const byImpact = openRows.length > 0 && openRows.every((f) => typeof f.impact_score === "number");
  const open = openRows.sort((a, b) => (byImpact ? (b.impact_score as number) - (a.impact_score as number) : 0) || SEV_RANK[a.severity] - SEV_RANK[b.severity] || (b.impact_score ?? 0) - (a.impact_score ?? 0) || b.affected_pages - a.affected_pages);
  const suppresses = new Map<string, string[]>();
  for (const a of rendering.data?.blended.attributes ?? []) if (a.cause) suppresses.set(a.cause.rule_code, [...(suppresses.get(a.cause.rule_code) ?? []), a.attribute]);
  const wont = all.filter((f) => f.status === "wont_fix");
  const resolved = all.filter((f) => f.status === "resolved");
  const untasked = open.filter((f) => !f.task_id);
  const available = wallet.data?.available ?? null;
  // The re-audit is priced from the API's preview; without one the control cannot show a cost, so it is not offered.
  const price = preview.data?.credits ?? null;
  const short = price !== null && available !== null && available < price;

  return (
    <div className="mx-auto w-full max-w-page space-y-4 px-6 py-6">
      <section aria-labelledby="aux-h" className="space-y-4">
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex flex-col gap-1.5">
            <p className="font-mono text-2xs tracking-widest text-muted uppercase">
              Agentic UX health
              {audit && (
                <>
                  {" · "}Last audit {fmtDateTime(audit.completed_at, tz)} · {fmtInt(audit.pages_crawled)} pages · {TRIGGER[audit.trigger]}
                  {audit.trigger === "manual" && audit.credits_charged !== undefined && ` · ${priceLabel(audit.credits_charged)}`}
                </>
              )}
            </p>
            <h1 id="aux-h" className="text-3xl leading-tight font-semibold tracking-tight text-fg">
              Can AI agents read this site?
            </h1>
            <p className="text-ui text-fg-2">
              Whether AI agents can fetch, parse and fit this site.
              {audit && (
                <>
                  {" "}
                  {audit.scope !== "public_surface" ? (
                    <span className="text-ok">domain verified ✓</span>
                  ) : (
                    <button type="button" onClick={() => setVerify(true)} className="inline-flex min-h-6 items-center text-warn underline">
                      domain not verified
                    </button>
                  )}
                </>
              )}
            </p>
          </div>
          {audit && price === null && (
            <div className="ml-auto flex flex-col items-end gap-1">
              <Button size="sm" disabled title="The manual re-audit isn’t available yet." className="min-h-8">
                <Icon name="refresh" size={13} /> Re-audit — not available yet
              </Button>
              <span className="text-2xs text-muted">Scheduled audits continue and cost nothing.</span>
            </div>
          )}
          {audit && price !== null && (
            <div className="ml-auto flex flex-col items-end gap-1">
              <CostButton size="sm" credits={price} separator=" — " icon="refresh" onClick={() => setConfirm(true)} disabled={short || reaudit.isPending} title={short ? `Short by ${price - (available ?? 0)} credits` : undefined}>
                Re-audit
              </CostButton>
              <span className="text-2xs text-muted">
                {short ? `Short by ${fmtInt(price - (available ?? 0))} credits` : audit.next_scheduled_at ? `Next scheduled audit ${fmtDate(audit.next_scheduled_at, tz)} · free` : "Scheduled audits are free"}
              </span>
            </div>
          )}
        </div>

        {audits.isLoading ? (
          <Skeleton className="h-44 w-full" />
        ) : audits.isError ? (
          <ErrorState message={audits.error.message} onRetry={() => audits.refetch()} />
        ) : !audit ? (
          <EmptyState title="No audit yet" body="The onboarding audit runs with the first scan, at no cost." />
        ) : (
          <>
            {audit.scope === "public_surface" && (
              <div className="flex flex-wrap items-start gap-3 rounded-xl border border-line bg-canvas px-4 py-3.5 text-ui text-fg-2">
                <Icon name="shield" size={14} className="mt-0.5 text-warn" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-fg">Public surface only — this is a partial score, not a full one.</p>
                  <p className="mt-0.5 text-xs/inherit">Not run until you verify the domain: {audit.excluded_rules.map((r) => `${r.rule_code} ${r.title}`).join(" · ")}.</p>
                </div>
                <Button size="sm" variant="primary" onClick={() => setVerify(true)}>
                  Verify domain
                </Button>
              </div>
            )}
            <div className="grid rounded-xl border border-line bg-surface md:grid-cols-[minmax(220px,300px)_minmax(0,1fr)]">
              <div className="flex flex-col gap-2 rounded-t-xl border-b border-line bg-canvas p-5 md:rounded-t-none md:rounded-l-xl md:border-r md:border-b-0">
                <p className="font-mono text-2xs tracking-widest text-fg-2 uppercase">
                  <MetricLabel k="aux_score" />
                </p>
                <p className="tnum flex items-baseline gap-2 font-mono text-7xl leading-none text-fg">
                  {audit.aux_score === null ? "—" : fmtInt(Math.round(audit.aux_score))}
                  <span className="font-sans text-base font-normal text-muted">/ 100</span>
                </p>
                {audit.delta !== null && audit.delta !== 0 && (
                  <p className={cx("tnum text-ui font-semibold", audit.delta > 0 ? "text-ok" : "text-critical")}>
                    {audit.delta > 0 ? "▲ +" : "▼ −"}
                    {Math.abs(audit.delta).toFixed(1)} since last audit
                  </p>
                )}
              </div>
              <div className="flex flex-col justify-center gap-3 p-5">
                {SLOTS.map((s) => {
                  const v = slotScore(audit, s.cats);
                  return (
                    <div key={s.label} className="grid grid-cols-[minmax(110px,150px)_40px_minmax(0,1fr)] items-center gap-3 text-ui">
                      <span className="text-fg-2">{s.label}</span>
                      <span className="tnum font-mono font-semibold text-fg">{v === null ? "—" : Math.round(v)}</span>
                      <span className="block h-2 overflow-hidden rounded-full bg-surface-2">
                        <span className={cx("block h-full rounded-full", (v ?? 0) < 75 ? "bg-warn" : "bg-primary")} style={{ width: `${v ?? 0}%` }} />
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
            {audit.capped && (
              <p role="status" className="flex items-start gap-2 rounded-xl border border-line bg-critical-bg px-4 py-3 text-ui text-critical">
                <Icon name="alert" size={14} className="mt-0.5" />
                <span>
                  Capped at 72 while a critical crawler-access failure is open
                  {audit.uncapped_score != null && audit.uncapped_score > 72 ? ` (${Math.round(audit.uncapped_score)} without the cap)` : ""}. Perfect structured data on a site engines cannot fetch is worth nothing — fix access first.
                </span>
              </p>
            )}
          </>
        )}
      </section>

      <section aria-labelledby="aux-f" className="overflow-hidden rounded-xl border border-line bg-surface">
        <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-canvas px-4 py-3">
          <h2 id="aux-f" className="font-mono text-ui font-medium tracking-widest text-fg-2 uppercase">
            Findings · ordered by {byImpact ? "impact" : "severity"}
          </h2>
          <span className="text-xs/inherit text-muted">Resolved only when a later audit fails to reproduce it</span>
          {untasked.length > 0 && (
            <Button size="sm" variant="primary" className="ml-auto" onClick={() => bulk.mutate(untasked)} disabled={bulk.isPending}>
              Create tasks from all {untasked.length} open finding{untasked.length === 1 ? "" : "s"}
            </Button>
          )}
        </header>
        <div className="p-4">
          {findings.isLoading ? (
            <Skeleton className="h-64 w-full" />
          ) : findings.isError ? (
            <ErrorState message={findings.error.message} onRetry={() => findings.refetch()} />
          ) : open.length === 0 ? (
            <p className="flex items-center gap-2 text-ui text-ok">
              <Icon name="check" size={14} /> No open findings in the last audit.
            </p>
          ) : (
            <ul className="divide-y divide-line rounded-xl border border-line">
              {open.map((f) => {
                const showPatch = patchOpen.includes(f.finding_id);
                return (
                  <li key={f.finding_id} id={`finding-${f.rule_code}`} data-finding-id={f.finding_id} className={cx("scroll-mt-24 space-y-2.5 px-4 py-3.5", (focus === f.finding_id || focus === f.rule_code) && "bg-primary-soft/40")}>
                    <div className="flex flex-wrap items-start gap-3">
                      <Badge tone={SEV_TONE[f.severity]}>
                        <Icon name={SEV_ICON[f.severity]} size={11} />
                        {f.severity.toUpperCase()}
                      </Badge>
                      <div className="min-w-0 flex-1">
                        <p className="text-ui font-medium text-fg">{f.consequence ?? f.title}</p>
                        <p className="font-mono text-xs/inherit text-fg-2">
                          {f.title} · <span className="text-2xs">{f.rule_code}</span>
                          {pathOf(f.url) && ` · ${pathOf(f.url)}`}
                          {"selector" in f.evidence && f.evidence.selector && ` ${f.evidence.selector}`}
                          {f.affected_pages > 1 && ` · ${f.affected_pages} pages`}
                        </p>
                      </div>
                      {f.impact_score !== undefined && (
                        <span className="tnum font-mono text-xs/inherit text-muted" title="Impact score">
                          {f.impact_score}
                        </span>
                      )}
                      {f.status !== "open" && <Badge tone={f.status === "regressed" ? "critical" : "info"}>{f.status === "regressed" ? "regressed · severity raised" : f.status.replace("_", " ")}</Badge>}
                      <RowMenu
                        label={`Actions for ${f.title}`}
                        actions={[
                          f.status === "acknowledged" ? { label: "Mark as not acknowledged", onSelect: () => update.mutate({ f, body: { status: "open" } }) } : { label: "Acknowledge", onSelect: () => update.mutate({ f, body: { status: "acknowledged" } }) },
                          { label: "Won't fix…", onSelect: () => setWontFix(f) },
                        ]}
                      />
                    </div>
                    <dl className="grid gap-x-3 gap-y-1.5 rounded-lg bg-canvas px-3.5 py-3 text-xs/inherit sm:grid-cols-[90px_1fr]">
                      <dt className="text-muted">Measured</dt>
                      <dd className="text-fg">{f.measured_text ?? (f.measured_value === null ? "—" : String(f.measured_value))}</dd>
                      <dt className="text-muted">Threshold</dt>
                      <dd className="text-fg-2">{f.threshold_text ?? (f.threshold_value === null ? "—" : String(f.threshold_value))}</dd>
                      <dt className="text-muted">Evidence</dt>
                      <dd className="font-mono text-2xs whitespace-pre-wrap text-fg-2">{evidenceText(f.evidence)}</dd>
                      {(f.fix ?? f.guidance?.summary) && (
                        <>
                          <dt className="text-muted">Fix</dt>
                          <dd className="text-fg-2">
                            {f.fix ?? f.guidance?.summary}
                            {!f.fix && f.guidance && f.guidance.steps.length > 0 && (
                              <ol className="mt-1 list-decimal space-y-0.5 pl-4">
                                {f.guidance.steps.map((st, i) => (
                                  <li key={`${i}-${st}`}>{st}</li>
                                ))}
                              </ol>
                            )}
                          </dd>
                        </>
                      )}
                    </dl>
                    <div className="flex flex-wrap items-center gap-2">
                      {f.patch && (
                        <Button size="sm" variant={showPatch ? "secondary" : "primary"} className="min-h-7 px-2.5 text-xs/inherit" aria-expanded={showPatch} onClick={() => setPatchOpen((x) => (showPatch ? x.filter((y) => y !== f.finding_id) : [...x, f.finding_id]))}>
                          <Icon name="copy" size={12} /> {showPatch ? "Hide patch" : "Copy patch"} · free
                        </Button>
                      )}
                      {f.task_id ? (
                        <Link href={`${base}/plan?task=${f.task_id}`} className="inline-flex min-h-7 items-center gap-1 rounded-md border border-line px-2.5 text-xs/inherit font-medium text-fg-2 hover:bg-surface-2">
                          Task <Icon name="arrowRight" size={12} />
                        </Link>
                      ) : (
                        <Button size="sm" className="min-h-7 px-2.5 text-xs/inherit" onClick={() => task.mutate(f)} disabled={task.isPending}>
                          <Icon name="plus" size={12} /> Create task
                        </Button>
                      )}
                      {(suppresses.get(f.rule_code) ?? []).length > 0 && (
                        <Link href={`${base}/overview#rendering`} className="inline-flex min-h-6 items-center gap-1 text-xs/inherit font-semibold text-primary-ink hover:underline">
                          Suppresses {suppresses.get(f.rule_code)!.join(" and ")} in rendering quality <Icon name="arrowRight" size={12} />
                        </Link>
                      )}
                      {(f.links ?? []).map((l) => (
                        <Link key={l.href} href={`${base}/${l.href}`} className="inline-flex min-h-6 items-center gap-1 text-xs/inherit font-semibold text-primary-ink hover:underline">
                          {l.label} <Icon name="arrowRight" size={12} />
                        </Link>
                      ))}
                      <span className="ml-auto text-2xs text-muted">first seen <span className="tnum">{fmtDate(f.first_detected_at, tz)}</span></span>
                    </div>
                    {showPatch && f.patch && <PatchBlock patch={patchView(f.patch)} />}
                  </li>
                );
              })}
            </ul>
          )}
          {audit && audit.passed && audit.passed.length > 0 && (
            <ul className="mt-4 space-y-1">
              {audit.passed.map((p) => (
                <li key={p} className="flex items-center gap-2 text-ui text-fg-2">
                  <Icon name="check" size={13} className="text-ok" /> Passed — {p}
                </li>
              ))}
            </ul>
          )}
          {wont.length > 0 && (
            <div className="mt-4">
              <h3 className="mb-1 font-mono text-2xs tracking-widest text-muted uppercase">Won&apos;t fix · excluded from the score</h3>
              <ul className="space-y-1 text-ui">
                {wont.map((f) => (
                  <li key={f.finding_id} className="text-fg-2">
                    <span className="text-fg">{f.title}</span> · {f.wont_fix?.reason}{f.resurfaces_at ? ` · back for review ${fmtDate(f.resurfaces_at, tz)}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {resolved.length > 0 && (
            <div className="mt-4">
              <h3 className="mb-1 font-mono text-2xs tracking-widest text-muted uppercase">Resolved</h3>
              <ul className="space-y-1 text-ui">
                {resolved.map((f) => (
                  <li key={f.finding_id} className="flex items-center gap-2 text-fg-2">
                    <Icon name="check" size={13} className="text-ok" />
                    <span className="text-fg">{f.title}</span> · not reproduced by the audit of {fmtDate(f.resolved_at, tz)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="mt-4 text-2xs text-muted">A finding is marked resolved only when a later audit fails to reproduce it — never by a click. {audit ? `Rules ${audit.rule_version}.` : ""}</p>
        </div>
      </section>

      <VerifyDomain open={verify} onOpenChange={setVerify} projectId={pid} ws={ws} tz={tz} />

      <Modal open={confirm} onOpenChange={setConfirm} title="Confirm" description="Manual AUX re-audit">
        {audit && price !== null && (
          <div className="space-y-3 text-ui">
            <dl className="grid grid-cols-[72px_1fr] gap-x-4 gap-y-2">
              <dt className="text-muted">Scope</dt>
              <dd className="text-fg-2">
                {fmtInt(audit.pages_crawled)} key pages, raw and rendered, all rules{audit.scope === "public_surface" ? " that public-surface scope allows" : ""}.
              </dd>
              <dt className="text-muted">Price</dt>
              <dd className="font-medium text-fg">{priceLabel(price)}</dd>
              <dt className="text-muted">Wallet</dt>
              <dd className="text-fg-2">{available === null ? "—" : `${fmtInt(available)} available → ${fmtInt(available - price)} after`}</dd>
            </dl>
            <p className="rounded-md bg-info-bg px-3 py-2 text-xs/inherit text-info">Scheduled and post-fix audits are free. {METRIC_COPY.scheduled_tracking_continues}</p>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setConfirm(false)}>Cancel</Button>
              <CostButton variant="primary" credits={price} separator=" — " icon={false} onClick={() => reaudit.mutate()} disabled={reaudit.isPending}>
                Confirm
              </CostButton>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!wontFix} onOpenChange={(o) => !o && setWontFix(null)} title="Won't fix" description={wontFix?.title}>
        <form
          className="space-y-3 text-ui"
          onSubmit={(e) => {
            e.preventDefault();
            if (wontFix && reason.trim()) update.mutate({ f: wontFix, body: { status: "wont_fix", reason: reason.trim() } });
          }}
        >
          <label htmlFor="wf-reason" className="block text-fg-2">
            Why? The finding leaves the score with a visible note and comes back for review in 180 days.
          </label>
          <textarea id="wf-reason" value={reason} onChange={(e) => setReason(e.target.value)} required maxLength={500} className="h-24 w-full rounded-md border border-line-input p-2 text-ui focus:border-primary focus:outline-none" />
          <div className="flex justify-end gap-2">
            <Button onClick={() => setWontFix(null)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={!reason.trim() || update.isPending}>
              Won&apos;t fix
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
