"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { CONFIRMABLE_FIELDS } from "@/lib/api/discovery-fields";
import { unwrap } from "@/lib/api/errors";
import { confirmDiscovery, getDiscovery } from "@/lib/api/projects";
import { retryFirstRun } from "@/lib/api/tracking";
import { activatePrompts, listPrompts, previewPromptActivation } from "@/lib/api/prompts";
import { activateFreeAllowance } from "@/lib/prompts/activate-free";
import { FIRST_CELL_MARK, FIRST_RESULTS_MARK } from "@/lib/onboarding/first-cell";
import { DISCOVERY_POLL_MS, discoveryLine, discoveryUnsettled } from "@/lib/onboarding/discovery";
import { RETRY_WAIT_MS, retryRefusal } from "@/lib/onboarding/free-retry";
import { engineLabel } from "@/lib/engines";
import { fmtInt } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { setLiveRun, useLiveRunForProject } from "@/lib/realtime/live-runs";
import { STEPS } from "@/components/onboarding/Frame";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { CategoryEditor } from "@/components/project/CategoryEditor";
import { categoryLabel, useBusinessCategories } from "@/components/project/CategoryPicker";

/**
 * Onboarding step 5 — First results (FR-ONB-05): live progress driven by run.progress, discovery
 * fields streaming in with their confidence, then a guided tour of the scorecards, the Growth Map
 * and the first auto-generated task. If every engine is degraded the panel SAYS SO and offers a
 * retry — never an empty dashboard.
 */
export function FirstResults({ ws, projectId, engineCount, freeAllowance = 0, onDone }: { ws: string; projectId: string; engineCount: number; freeAllowance?: number; onDone: () => void }) {
  const run = useLiveRunForProject(ws, projectId);
  const discovery = useQuery({
    queryKey: qk.discovery(ws, projectId),
    queryFn: async () => unwrap(await getDiscovery(projectId)),
    refetchInterval: (q) => (q.state.data && !discoveryUnsettled(q.state.data.discovery_status) ? false : DISCOVERY_POLL_MS),
  });
  const qc = useQueryClient();
  // A project created with 0 generation passes: discovery writes its prompts after creation, so the free allowance is
  // activated here once discovery has settled (free only; once per project per session, so a reload does not repeat it).
  const activated = useRef(false);
  const settledStatus = discovery.data?.discovery_status;
  useEffect(() => {
    if (freeAllowance <= 0 || activated.current || !discovery.data || discoveryUnsettled(settledStatus)) return;
    const key = `nm:free-activated:${projectId}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      /* storage unavailable: the ref still guards this mount */
    }
    activated.current = true;
    void activateFreeAllowance(projectId, freeAllowance, {
      list: listPrompts,
      preview: (ids) => previewPromptActivation(projectId, ids),
      activate: (ids) => activatePrompts(projectId, ids),
    }).then((n) => {
      if (n > 0) void qc.invalidateQueries({ queryKey: qk.prompts(ws, projectId) });
    });
  }, [freeAllowance, discovery.data, settledStatus, projectId, ws, qc]);
  const confirm = useMutation({
    mutationFn: async (field: string) => unwrap(await confirmDiscovery(projectId, { [field]: { decision: "accept" } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.discovery(ws, projectId) }),
  });
  const cats = useBusinessCategories();
  const retry = useFreeRetry(ws, projectId);
  const allDegraded = run?.state === "failed" && (run.failed_engines?.length ?? 0) >= engineCount;
  const d = discovery.data;

  // FR-ONB-05 timing: a new panel restarts the clock; the first render with a captured answer marks the first parsed cell, once.
  useEffect(() => {
    performance.clearMarks(FIRST_RESULTS_MARK);
    performance.clearMarks(FIRST_CELL_MARK);
    performance.mark(FIRST_RESULTS_MARK);
  }, []);
  const firstCell = (run?.captured ?? 0) >= 1;
  useEffect(() => {
    if (firstCell && performance.getEntriesByName(FIRST_CELL_MARK).length === 0) performance.mark(FIRST_CELL_MARK);
  }, [firstCell]);

  return (
    <section aria-labelledby="fr-h" className={`rounded-2xl border p-6 ${allDegraded ? "border-critical bg-critical-bg" : "border-line bg-surface"}`}>
      <p className="font-mono text-2xs tracking-widest text-muted uppercase">
        Step 5 of {STEPS.length} · {STEPS[4]}
      </p>
      <h2 id="fr-h" className="mt-1 text-xl font-semibold tracking-tight text-fg">
        {allDegraded ? "Every engine is unavailable right now" : run?.state === "completed" ? "Your first results are in" : "Getting your first answers"}
      </h2>
      {allDegraded ? (
        <div className="mt-2 space-y-3 text-ui text-fg-2">
          <p>All {engineCount} engines failed to answer ({run!.failed_engines!.map((e) => engineLabel(e)).join(", ")}). This is an upstream outage, not a problem with your project, and nothing was charged.</p>
          {retry.state.kind !== "gone" && (
            <>
              <p>
                Trying again is free, once, and nothing is charged.
              </p>
              <Button onClick={retry.run} disabled={retry.state.kind === "busy" || retry.state.kind === "wait"}>
                <Icon name="refresh" size={14} /> Try again — free
              </Button>
            </>
          )}
          {retry.state.kind === "wait" && (
            <p role="status" className="text-ui text-fg-2">
              {retry.state.words}
            </p>
          )}
          {(retry.state.kind === "gone" || retry.state.kind === "error") && (
            <p role="alert" className="text-ui text-critical">
              {retry.state.kind === "gone" ? retry.state.words : retry.state.message}
            </p>
          )}
        </div>
      ) : (
        <div className="mt-3 space-y-4">
          <div>
            <div className="flex justify-between font-mono text-xs/inherit tracking-wide text-fg-2">
              <span>{run ? `${fmtInt(run.captured)} of ${fmtInt(run.planned)} answers captured` : d?.discovery_status === "completed" ? "Starting the first scan…" : "Discovering your brand…"}</span>
              <span className="tnum">{run ? `${run.pct}%` : ""}</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={run?.pct ?? 0} aria-label="First scan progress">
              <div className="h-1.5 rounded-full bg-primary transition-[width]" style={{ width: `${run?.pct ?? 2}%` }} />
            </div>
            {run?.state === "running" && run.eta_seconds != null && run.eta_seconds > 0 && <p className="mt-1 text-xs/inherit text-muted">About {run.eta_seconds}s left. First answers usually appear within 90 seconds.</p>}
          </div>
          {d && discoveryLine(d.discovery_status, Object.keys(d.fields).length) && (
            <p role="status" className="text-ui text-fg-2">
              {discoveryLine(d.discovery_status, Object.keys(d.fields).length)}
            </p>
          )}
          {d && Object.keys(d.fields).length > 0 && (
            <ul className="grid gap-2 text-ui sm:grid-cols-3">
              {Object.entries(d.fields).map(([k, f]) => (
                <li key={k} className="rounded-xl border border-line bg-canvas px-3 py-2.5">
                  <span className="block font-mono text-2xs tracking-wide text-muted uppercase">{k.replace(/_/g, " ")}</span>
                  <span className="text-fg">{k === "category" && typeof f.value === "string" ? (categoryLabel(cats.data, f.value) ?? f.value) : String(f.value)}</span>
                  <span className={`ml-1 text-2xs ${d.low_confidence_fields.includes(k) ? "text-warn" : "text-muted"}`}>
                    {Math.round(f.confidence * 100)}%{d.low_confidence_fields.includes(k) ? " · confirm" : ""}
                  </span>
                  {(f.source || f.user_edited) && (
                    <span className="mt-0.5 block text-2xs text-muted">
                      {f.source ? `from ${f.source}` : null}
                      {f.source && f.user_edited ? " · " : null}
                      {f.user_edited ? "edited by you" : null}
                    </span>
                  )}
                  {d.low_confidence_fields.includes(k) && CONFIRMABLE_FIELDS.includes(k) && (
                    <Button size="sm" className="mt-1.5 w-full" onClick={() => confirm.mutate(k)} disabled={confirm.isPending}>
                      Confirm {k.replace(/_/g, " ")}
                    </Button>
                  )}
                  {k === "category" && (
                    <div className="mt-1.5">
                      <CategoryEditor ws={ws} projectId={projectId} current={typeof f.value === "string" ? f.value : null} lowConfidence={d.low_confidence_fields.includes(k)} showCurrent={false} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {d && d.competitors_proposed.length > 0 && (
            <div>
              <h3 className="font-mono text-2xs tracking-widest text-muted uppercase">Proposed competitors</h3>
              <ul className="mt-2 grid gap-2 text-ui sm:grid-cols-3">
                {d.competitors_proposed.map((c) => (
                  <li key={c.name} className="rounded-xl border border-line bg-canvas px-3 py-2.5">
                    <span className="text-fg">{c.name}</span> <span className="text-2xs text-muted">{Math.round(c.confidence * 100)}%</span>
                    <span className="mt-0.5 block text-2xs text-muted">
                      {c.basis_url && comparisonPage(c.basis_url) ? (
                        <>
                          found on{" "}
                          <a href={c.basis_url} target="_blank" rel="noreferrer noopener" className="text-primary-ink hover:underline">
                            {comparisonPage(c.basis_url)}
                          </a>
                        </>
                      ) : (
                        `from ${c.basis}`
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {confirm.isError && (
            <p role="alert" className="text-ui text-critical">
              {confirm.error instanceof Error && confirm.error.message ? confirm.error.message : "Couldn’t save that confirmation."}
            </p>
          )}
          {run?.state === "completed" && (
            <Button variant="primary" onClick={onDone}>
              Show me around
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

/** The comparison page a proposal was found on, as `host/path`. Anything that is not an http(s) address is not shown as a page. */
function comparisonPage(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? `${u.host}${u.pathname === "/" ? "" : u.pathname}` : null;
  } catch {
    return null;
  }
}

type RetryState = { kind: "idle" } | { kind: "busy" } | { kind: "wait"; words: string } | { kind: "gone"; words: string } | { kind: "error"; message: string };

/**
 * The free retry of a first run that failed completely (STORY-195 AC4, decision 96b). The API decides whether it applies: a refusal that can never
 * clear hides the control and says why; `run_in_progress` disables it for a moment; anything else shows the server's own words and leaves it available.
 * An accepted retry puts the new run's progress where the failure was, so the panel is never empty.
 */
function useFreeRetry(ws: string, projectId: string) {
  const qc = useQueryClient();
  const [state, setState] = useState<RetryState>({ kind: "idle" });
  useEffect(() => {
    if (state.kind !== "wait") return;
    const t = setTimeout(() => setState({ kind: "idle" }), RETRY_WAIT_MS);
    return () => clearTimeout(t);
  }, [state]);
  const run = async () => {
    setState({ kind: "busy" });
    const r = await retryFirstRun(projectId);
    if (r.ok) {
      const x = r.data;
      setLiveRun(qc, ws, { run_id: x.run_id, project_id: projectId, planned: x.planned, captured: x.captured, pct: x.pct, eta_seconds: x.eta_ms == null ? null : Math.round(x.eta_ms / 1000), state: "running" });
      return setState({ kind: "idle" });
    }
    const refusal = retryRefusal(r.error);
    setState(refusal ? { kind: refusal.kind, words: refusal.words } : { kind: "error", message: r.error.message });
  };
  return { state, run };
}

const TOUR = [
  { target: "visibility", title: "Your scorecards", body: "Each engine scores separately; the blend sits beside them, never alone. Arrows appear once 30 or more answers back a trend." },
  { target: "growth-map", title: "The Growth Map", body: "Your Visibility Score against each competitor and their median. Days without a measurement stay empty." },
  { target: "levers", title: "Your first task", body: "Findings turn into tasks, ranked by impact. The first one is waiting in Action Items." },
] as const;

/** Three-stop guided tour anchored to real elements. */
export function GuidedTour({ onClose }: { onClose: () => void }) {
  const [i, setI] = useState(0);
  const step = TOUR[i]!;
  useEffect(() => {
    const el = document.getElementById(step.target);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.add("ring-2", "ring-primary");
    return () => el.classList.remove("ring-2", "ring-primary");
  }, [step.target]);
  return (
    <div role="dialog" aria-label="Guided tour" className="fixed right-6 bottom-6 z-40 w-80 rounded-lg border border-line bg-surface p-4 shadow-pop">
      <p className="text-2xs text-muted">
        {i + 1} of {TOUR.length}
      </p>
      <p className="mt-1 text-sm/inherit font-semibold text-fg">{step.title}</p>
      <p className="mt-1 text-ui text-fg-2">{step.body}</p>
      <div className="mt-3 flex justify-between">
        <Button size="sm" variant="ghost" onClick={onClose}>
          Skip
        </Button>
        <Button size="sm" variant="primary" onClick={() => (i < TOUR.length - 1 ? setI(i + 1) : onClose())}>
          {i < TOUR.length - 1 ? "Next" : "Done"}
        </Button>
      </div>
    </div>
  );
}
