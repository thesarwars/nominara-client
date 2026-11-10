"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { GeoAlignment, GeoAlignmentPatch } from "@/lib/api/contract";
import { unwrap } from "@/lib/api/errors";
import { createAlignmentPatch, getAlignment, listAlignmentTargets, openAlignment, recomputeAlignment } from "@/lib/api/geo";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { DASH, fmtPct } from "@/lib/format";
import { minPlanFor } from "@/lib/plans/snapshot";
import { qk } from "@/lib/query/keys";
import { EntitlementGate } from "@/components/cost/EntitlementGate";
import { useToasts } from "@/components/feedback/toast";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Select } from "@/components/ui/Select";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { renderableRecommendations } from "./recommendations";

const path = (u: string) => {
  try {
    return new URL(u).pathname;
  } catch {
    return u;
  }
};

function copy(text: string, push: ReturnType<typeof useToasts.getState>["push"], what: string) {
  navigator.clipboard?.writeText(text).then(
    () => push({ title: `${what} copied` }),
    () => push({ title: "Copy failed", body: "Select the text and copy it by hand.", tone: "critical" }),
  );
}

/** A number the API may not have: absent is a dash, never 0 (honesty rule). */
const num = (v: number | null | undefined, digits = 3) => (v === null || v === undefined ? DASH : v.toFixed(digits));

function Band({ a }: { a: GeoAlignment["alignment"] }) {
  if (a.baseline === null || a.current === null || a.target_band === null) return null;
  const [lo0, hi0] = a.target_band;
  const lo = 0.4;
  const span = 0.6;
  const x = (v: number) => `${((Math.min(1, Math.max(lo, v)) - lo) / span) * 100}%`;
  return (
    <div className="relative mt-2 h-2 rounded-full bg-surface-2" aria-hidden>
      <span className="absolute inset-y-0 rounded-full bg-ok-bg ring-1 ring-ok/30" style={{ left: x(lo0), right: `calc(100% - ${x(hi0)})` }} />
      <span className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-line-strong" style={{ left: x(a.baseline) }} title="Baseline" />
      <span className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-primary" style={{ left: x(a.current) }} title="With your draft" />
    </div>
  );
}

/** How often a pending analysis or draft recompute is read again; the API settles it (or fails it) within its own deadline. */
const POLL_MS = 1500;

/** Both the API's refusal for a plan without the optimizer and its own entitlement read land here. */
const notInPlan = (e: unknown): boolean => (e as { problem?: { code?: string } } | null)?.problem?.code === "feature_not_in_plan";

/** The optimizer is not in the plan: Open stays on the page, disabled, naming the plan that unlocks it (STORY-192 AC1). */
function LockedOpen() {
  return (
    <section className="space-y-2">
      <h3 className="text-xs/inherit font-semibold tracking-wide text-muted uppercase">Pages against what engines cite</h3>
      <p className="text-ui text-fg-2">Testing a page against the passages engines cite is part of the optimizer.</p>
      <EntitlementGate plan={minPlanFor("optimizer.enabled", (v) => v === true)}>
        Open <Icon name="arrowRight" size={12} />
      </EntitlementGate>
    </section>
  );
}

/**
 * A1 alignment workbench (api-specification §8, FR-GEO-UI-03…06). Pages and topics come from GET /geo/alignment/targets; an earlier
 * session reopens by its id. The draft field exists only to test a change: recompute is in-database and free; the output is a
 * copy-ready patch. There is no page editor, no generate control and no auto-apply.
 */
export function AlignmentWorkbench({ projectId, ws, optimizerEnabled = true }: { projectId: string; ws: string; optimizerEnabled?: boolean }) {
  const push = useToasts((s) => s.push);
  const qc = useQueryClient();
  const [openId, setOpenId] = useState<string | null>(null);
  const [topic, setTopic] = useState<Record<string, string>>({});
  const targets = useQuery({
    queryKey: qk.alignmentTargets(ws, projectId),
    queryFn: async () => unwrap(await listAlignmentTargets(projectId)),
    enabled: optimizerEnabled,
  });
  const open = useMutation({
    mutationFn: async (v: { url: string; clusterId: string }) => unwrap(await openAlignment(projectId, v.url, v.clusterId)),
    // The open answer is only a pointer (202, pending); the session is read from its own route.
    onSuccess: (o) => {
      setOpenId(o.session_id);
      void qc.invalidateQueries({ queryKey: qk.alignmentTargets(ws, projectId) }); // the opened session now belongs in the targets' session list
    },
    onError: (e: Error) => push({ title: "Couldn't open the alignment", body: e.message, tone: "critical" }),
  });

  if (!optimizerEnabled || (targets.isError && notInPlan(targets.error))) return <LockedOpen />;
  if (targets.isLoading) return <Skeleton className="h-48 w-full" />;
  if (targets.isError) return <ErrorState message={targets.error.message} onRetry={() => targets.refetch()} />;
  const t = targets.data!;
  const label = (id: string | null) => t.clusters.find((c) => c.cluster_id === id)?.label ?? "No topic";

  return (
    <div className="space-y-5">
      <section>
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-xs/inherit font-semibold tracking-wide text-muted uppercase">Pages against what engines cite</h3>
          <p className="text-xs/inherit text-muted">
            Centroid from {t.corpus.passages} cited passages on {t.corpus.domains.join(", ")} — your own pages excluded
          </p>
        </div>
        {t.pages.length === 0 ? (
          <p className="rounded-md bg-surface-2 px-3 py-3 text-ui text-fg-2">No page to test yet. Pages appear here once the project&apos;s site has been audited or a page has been opened.</p>
        ) : t.clusters.length === 0 ? (
          <p className="rounded-md bg-surface-2 px-3 py-3 text-ui text-fg-2">No topic yet. A page is tested against a topic, and topics come from the prompts you track: add prompts to this project, then come back.</p>
        ) : (
          <table className="w-full text-ui">
            <thead className="text-left text-2xs text-muted">
              <tr className="border-b border-line">
                <th className="py-1.5 font-medium">Page</th>
                <th className="py-1.5 font-medium">Topic</th>
                <th className="w-28" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {t.pages.map((p) => {
                const chosen = topic[p.target_url] ?? t.clusters[0]!.cluster_id;
                return (
                  <tr key={p.target_url}>
                    <td className="py-2 font-medium text-fg">{path(p.target_url)}</td>
                    <td className="py-2">
                      <Select aria-label={`Topic for ${path(p.target_url)}`} value={chosen} onChange={(e) => setTopic((m) => ({ ...m, [p.target_url]: e.target.value }))}>
                        {t.clusters.map((c) => (
                          <option key={c.cluster_id} value={c.cluster_id}>
                            {c.label} ({c.prompt_count} prompts)
                          </option>
                        ))}
                      </Select>
                    </td>
                    <td className="py-1.5 text-right">
                      <Button size="sm" onClick={() => open.mutate({ url: p.target_url, clusterId: chosen })} disabled={open.isPending} title="Free and unlimited — 0 credits">
                        Open <Icon name="arrowRight" size={12} />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
      {t.sessions.length > 0 && (
        <section>
          <table aria-label="Earlier sessions" className="w-full text-ui">
            <thead className="text-left text-2xs text-muted">
              <tr className="border-b border-line">
                <th className="py-1.5 font-medium">Earlier sessions</th>
                <th className="py-1.5 font-medium">Topic</th>
                <th className="py-1.5 font-medium">Status</th>
                <th className="py-1.5 text-right font-medium">Alignment</th>
                <th className="py-1.5 text-right font-medium">Target band</th>
                <th className="py-1.5 text-right font-medium">Percentile</th>
                <th className="py-1.5 text-right font-medium">Coverage</th>
                <th className="w-32" />
              </tr>
            </thead>
            <tbody className="tnum divide-y divide-line">
              {t.sessions.map((x) => (
                <tr key={x.session_id}>
                  <td className="py-2 font-medium text-fg">{path(x.target_url)}</td>
                  <td className="py-2 text-fg-2">{label(x.cluster_id)}</td>
                  <td className="py-2 text-fg-2">{x.status}</td>
                  <td className={cx("py-2 text-right font-medium", x.alignment !== null && x.target_band !== null && x.alignment < x.target_band[0] ? "text-warn" : "text-fg")}>{num(x.alignment)}</td>
                  <td className="py-2 text-right text-fg-2">{x.target_band ? `${x.target_band[0]}–${x.target_band[1]}` : DASH}</td>
                  <td className="py-2 text-right text-fg-2">{x.percentile_vs_cited_docs === null ? DASH : `p${x.percentile_vs_cited_docs}`}</td>
                  <td className="py-2 text-right text-fg-2">{fmtPct(x.coverage_ratio)}</td>
                  <td className="py-1.5 text-right">
                    <Button size="sm" onClick={() => setOpenId(x.session_id)}>
                      View session <Icon name="arrowRight" size={12} />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {openId && <Session id={openId} ws={ws} onClose={() => setOpenId(null)} />}
    </div>
  );
}

const settling = (d: GeoAlignment) => d.status === "pending" || d.draft_status === "pending";

function Session({ id, ws, onClose }: { id: string; ws: string; onClose: () => void }) {
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const a = useQuery({
    queryKey: qk.alignment(ws, id),
    queryFn: async () => unwrap(await getAlignment(id)),
    // A session settles server-side (analysis job, debounced draft recompute): read it until it does.
    refetchInterval: (q) => (q.state.data && settling(q.state.data) ? POLL_MS : false),
  });
  const [draft, setDraft] = useState("");
  const [ms, setMs] = useState<number | null>(null);
  const [patch, setPatch] = useState<GeoAlignmentPatch | null>(null);
  const [ack, setAck] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Bumped on every edit: a patch answered for an older draft is dropped, and Build waits while an edit is still on its way to the API.
  const edits = useRef(0);
  const [edit, setEdit] = useState(0);
  const [settledEdit, setSettledEdit] = useState(0);
  const ref = useRef<HTMLElement>(null);

  // The live page text is the starting draft once the analysis is final. It is only measured, never sent until the operator edits it.
  // When the session already holds a stored draft, the live text is NOT that draft: it is not offered as one, or Build (which uses the stored draft) could answer for text that is not on screen.
  const storedDraft = a.data?.draft_status != null;
  const live = a.data?.status === "ready" && !storedDraft ? a.data.live_content_md : null;
  useEffect(() => {
    if (live && edits.current === 0) setDraft((cur) => (cur === "" ? live : cur));
  }, [live]);

  useEffect(() => ref.current?.scrollIntoView({ behavior: "smooth", block: "start" }), [id]);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const recompute = useMutation({
    mutationFn: async ({ text }: { text: string; edit: number }) => {
      const t0 = performance.now();
      const r = unwrap(await recomputeAlignment(id, text));
      setMs(Math.round(performance.now() - t0));
      return r;
    },
    onSuccess: (r, v) => {
      qc.setQueryData(qk.alignment(ws, id), r);
      setSettledEdit((n) => Math.max(n, v.edit)); // only an answered edit makes the stored draft the one on screen
    },
    onError: (e: Error) => push({ title: "Couldn't test the draft", body: e.message, tone: "critical" }),
  });
  const makePatch = useMutation({
    mutationFn: async () => {
      const forEdit = edits.current;
      return { patch: unwrap(await createAlignmentPatch(id)), forEdit };
    },
    onSuccess: ({ patch: p, forEdit }) => {
      if (forEdit !== edits.current) return; // the draft changed while this was being built: it is not a patch for what is on screen
      setAck(false);
      setPatch(p);
    },
    onError: (e: Error) => push({ title: "Couldn't build the patch", body: e.message, tone: "critical" }),
  });
  const onDraft = (v: string) => {
    setDraft(v);
    setPatch(null);
    const n = ++edits.current;
    setEdit(n);
    if (timer.current) clearTimeout(timer.current);
    // An empty draft is not accepted by the API (min 1) and would leave the old one, still "ready", behind: nothing is sent.
    timer.current = v.trim() === "" ? null : setTimeout(() => recompute.mutate({ text: v, edit: n }), 400);
  };

  if (a.isLoading) return <Skeleton className="h-96 w-full" />;
  if (a.isError) return <ErrorState message={a.error.message} onRetry={() => a.refetch()} />;
  const d = a.data!;
  const ready = d.status === "ready";
  const draftReady = d.draft_status === "ready";
  // Absence is not zero: a movement exists only when both ends were measured and the draft's recompute is final.
  const moved = draftReady && d.alignment.current !== null && d.alignment.baseline !== null ? Math.round((d.alignment.current - d.alignment.baseline) * 1000) / 1000 : null;
  const recomputing = recompute.isPending || d.draft_status === "pending";
  // Emptied after an edit: the stored draft is the old one. (Before any edit the textarea has never claimed to show the stored draft.)
  const empty = edit > 0 && draft.trim() === "";
  // The stored draft is only the one on screen once the last edit has been sent and answered.
  const inSync = !empty && settledEdit === edit && !recompute.isPending;
  // A stored draft the operator has not touched this visit is not on screen: Build waits for an edit.
  const storedUnseen = d.draft_status != null && edit === 0;
  const canBuild = draftReady && inSync && !storedUnseen && !makePatch.isPending;

  return (
    <section ref={ref} aria-label={`Alignment for ${path(d.target_url)}`} className="scroll-mt-4 rounded-lg border border-line">
      <header className="flex flex-wrap items-start gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <h3 className="text-ui font-semibold text-fg">{path(d.target_url)}</h3>
          <p className="text-xs/inherit text-muted">
            {d.prompt_cluster ? `${d.prompt_cluster.label} · ${d.prompt_cluster.prompt_count} prompts` : "No prompt cluster"} · centroid from {d.centroid.source_passage_count} cited passages (
            {d.centroid.source_domains.join(", ")}) · free, 0 credits
          </p>
        </div>
        <Button size="sm" variant="ghost" className="ml-auto" onClick={onClose} aria-label="Close alignment">
          <Icon name="x" size={14} />
        </Button>
      </header>

      {d.status === "pending" && (
        <div role="status" className="space-y-3 px-4 py-6">
          <p className="flex items-center gap-2 text-ui text-fg">
            <Icon name="refresh" size={14} /> Analysing this page against the passages engines cited…
          </p>
          <p className="text-xs/inherit text-muted">No alignment, coverage or gain is shown until the analysis is final.</p>
          <Skeleton className="h-24 w-full" />
        </div>
      )}

      {(d.status === "failed" || d.status === "stale") && (
        <div role="alert" className="space-y-2 px-4 py-6">
          <p className="flex items-center gap-2 text-ui font-medium text-critical">
            <Icon name="alert" size={14} /> {d.status === "stale" ? "This analysis is out of date" : "This analysis did not complete"}
          </p>
          <p className="text-xs/inherit text-fg-2">
            Reason: <code className="font-mono text-2xs">{d.status_reason ?? "none given"}</code>. No figure from it is shown. Open the page again for a fresh analysis.
          </p>
          <Button size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      )}

      {ready && (
        <>
          {d.low_confidence && (
            <p className="flex items-center gap-2 border-b border-line bg-warn-bg px-4 py-2 text-xs/inherit text-warn">
              <Icon name="alert" size={13} /> Built from fewer than 8 passages — low confidence. Only the top 3 recommendations are shown.
            </p>
          )}

          <div className="grid gap-4 border-b border-line px-4 py-4 sm:grid-cols-3">
            <div>
              <p className="text-xs/inherit text-muted">Alignment</p>
              <p className="tnum text-2xl font-semibold text-fg">
                {num(d.alignment.current)}
                {moved !== null && moved !== 0 && <span className={cx("ml-2 text-ui font-medium", moved > 0 ? "text-ok" : "text-warn")}>{`${moved > 0 ? "+" : "−"}${Math.abs(moved).toFixed(3)} with your draft`}</span>}
              </p>
              <Band a={d.alignment} />
              <p className="tnum mt-1.5 text-xs/inherit text-muted">
                target {d.alignment.target_band ? `${d.alignment.target_band[0]}–${d.alignment.target_band[1]}` : DASH} (p50–p85 of cited docs) · {d.alignment.percentile_vs_cited_docs === null ? DASH : `p${d.alignment.percentile_vs_cited_docs}`}
              </p>
            </div>
            <div>
              <p className="text-xs/inherit text-muted">Concept coverage</p>
              <p className="tnum text-2xl font-semibold text-fg">
                {d.coverage.present_nodes ?? DASH} <span className="text-base font-normal text-muted">/ {d.coverage.required_nodes ?? DASH}</span>
              </p>
              <p className="mt-1 text-xs/inherit text-muted">Concepts in 30%+ of cited documents</p>
            </div>
            <div className="rounded-md bg-surface-2 px-3 py-2">
              <p className="flex items-center gap-1.5 text-xs/inherit text-muted">
                If every recommendation is applied <Badge>estimate</Badge>
              </p>
              <p className="tnum text-ui text-fg">{d.projection ? `≈ +${d.projection.diminished_sum.toFixed(3)} alignment` : DASH}</p>
              <p className="mt-1 text-2xs text-muted">{METRIC_COPY.projected_gain_caveat}</p>
            </div>
          </div>

          <div className="grid gap-0 lg:grid-cols-[1.1fr_1fr]">
            <div className="border-b border-line p-4 lg:border-r lg:border-b-0">
              <h4 className="mb-2 text-xs/inherit font-semibold tracking-wide text-muted uppercase">Recommendations</h4>
              <ol className="space-y-3">
                {renderableRecommendations(d.recommendations).map((r) => (
                  <li key={r.id} className={cx("rounded-md border px-3 py-2.5", r.present_in_content ? "border-ok/30 bg-ok-bg/40" : "border-line")}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="tnum grid size-5 place-items-center rounded-full bg-primary-soft text-2xs font-semibold text-primary-ink">{r.priority_rank ?? DASH}</span>
                      <span className="text-ui font-medium text-fg">{r.phrase}</span>
                      {/* `severity` is served as null until the API rates it: nothing is rendered for it, not a badge and not a placeholder value. */}
                      <span className="text-2xs text-muted">{r.node_type.replace(/_/g, " ")}</span>
                      {r.present_in_content && (
                        <span className="inline-flex items-center gap-1 text-xs/inherit text-ok">
                          <Icon name="check" size={12} /> in your draft
                        </span>
                      )}
                      <span className="tnum ml-auto text-xs/inherit text-fg-2" title={METRIC_COPY.projected_gain_caveat}>
                        {r.projected_gain === null ? DASH : `≈ +${r.projected_gain.toFixed(3)}`} <span className="text-2xs text-muted">est.</span>
                      </span>
                    </div>
                    <p className="mt-1 text-xs/inherit text-fg-2">In {fmtPct(r.corpus_doc_ratio)} of cited documents</p>
                    {r.warning && (
                      <p className="mt-1.5 flex items-center gap-1.5 text-xs/inherit text-warn">
                        <Icon name="alert" size={12} /> {r.warning}
                      </p>
                    )}
                    {r.evidence.map((e) => (
                      <blockquote key={e.url} className="mt-1.5 border-l-2 border-line-strong pl-2 text-xs/inherit text-fg-2">
                        “{e.snippet}”{" "}
                        <a href={e.url} target="_blank" rel="noreferrer noopener" className="text-primary-ink hover:underline">
                          {e.domain}
                        </a>
                      </blockquote>
                    ))}
                    <div className="mt-2 flex gap-2">
                      <Button size="sm" variant="ghost" className="h-7 px-2 text-xs/inherit" onClick={() => copy(r.phrase, push, "Phrase")}>
                        <Icon name="copy" size={12} /> Copy phrase
                      </Button>
                    </div>
                  </li>
                ))}
              </ol>
            </div>

            <div className="space-y-3 p-4">
              <div className="flex items-baseline justify-between gap-2">
                <label htmlFor={`draft-${id}`} className="text-xs/inherit font-semibold tracking-wide text-muted uppercase">
                  Test a change
                </label>
                <span className="text-2xs text-muted" aria-live="polite">
                  {recomputing ? "Recomputing…" : d.draft_status === "failed" ? "The recompute failed — edit the draft to try again" : ms !== null ? `Saved in ${ms} ms · 0 credits` : "Free and unlimited"}
                </span>
              </div>
              <textarea
                id={`draft-${id}`}
                value={draft}
                onChange={(e) => onDraft(e.target.value)}
                spellCheck={false}
                placeholder="Paste the page text you want to measure. It is only measured, never rewritten."
                className="h-80 w-full resize-y rounded-md border border-line bg-surface p-3 font-mono text-xs/inherit leading-relaxed text-fg focus:border-primary focus:outline-none"
              />
              <p className="text-2xs text-muted">{d.anti_filler_policy.explanation} This is not a page editor — apply the patch on your site.</p>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="primary" onClick={() => makePatch.mutate()} disabled={!canBuild}>
                  Build copy-ready patch
                </Button>
                {!canBuild && !makePatch.isPending && (
                  <span className="text-xs/inherit text-muted" {...(empty ? { "data-draft-empty": "" } : {})}>
                    {storedUnseen ? "A draft from an earlier visit is stored but not shown here. Edit the draft to build a patch from what you see." : empty ? "Paste the page text to measure; an empty draft is not sent." : !inSync || recomputing ? "Waiting for the recompute." : "Change the draft first."}
                  </span>
                )}
              </div>
              {patch && (
                <div className="space-y-2 rounded-md border border-line bg-surface-2 p-3">
                  {patch.requires_human_review && (
                    <p className="flex items-start gap-1.5 text-xs/inherit text-warn">
                      <Icon name="alert" size={13} className="mt-0.5" /> {patch.review_reason ?? "A person must review this patch before it is used."}
                    </p>
                  )}
                  <div className="text-xs/inherit text-fg-2">
                    <p>If your live page no longer matches these, rebuild the patch.</p>
                    <ul className="mt-1 space-y-0.5">
                      {patch.preconditions.map((c) => (
                        <li key={`${c.kind}-${c.value ?? ""}`}>
                          <code className="font-mono text-2xs">{c.kind}</code> {c.value === null ? <span className="text-muted">no value — the file must not exist yet</span> : <code className="font-mono text-2xs">{c.value}</code>}
                        </li>
                      ))}
                    </ul>
                  </div>
                  {patch.requires_human_review && (
                    <label className="flex items-center gap-2 text-xs/inherit text-fg">
                      <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="size-3.5 accent-[var(--n-primary)]" />
                      I&apos;ve checked these claims are accurate and current
                    </label>
                  )}
                  <Button size="sm" onClick={() => copy(patch.content_after, push, "Patch")} disabled={patch.requires_human_review && !ack}>
                    <Icon name="copy" size={13} /> Copy patch
                  </Button>
                </div>
              )}
              <details className="text-xs/inherit">
                <summary className="cursor-pointer text-fg-2">Per-section alignment</summary>
                <table className="mt-2 w-full">
                  <tbody className="tnum divide-y divide-line">
                    {d.content.chunks.map((c) => (
                      <tr key={c.chunk_index}>
                        <td className="py-1.5 text-fg">{c.heading_path.at(-1)}</td>
                        <td className="py-1.5 text-right text-fg-2">{c.token_count} tokens</td>
                        <td className={cx("py-1.5 text-right", c.weakest ? "font-medium text-warn" : "text-fg-2")}>
                          {num(c.alignment)}
                          {c.weakest && " · weakest"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
