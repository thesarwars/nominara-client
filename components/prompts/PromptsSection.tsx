"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import type { MatrixRow, PromptListItem } from "@/lib/api/contract";
import { ApiError, unwrap } from "@/lib/api/errors";
import { rowRefusalText } from "@/lib/billing/plan-change";
import { getTopics } from "@/lib/api/projects";
import { createPrompt, getDisplacements, getMatrix, listPrompts, renameTopic, updatePrompt } from "@/lib/api/prompts";
import { ROW_PAD, useDensity } from "@/lib/design/density";
import { engineLabel } from "@/lib/engines";
import { fmtInt, fmtScore } from "@/lib/format";
import { minPlanFor, PLAN_NAME } from "@/lib/plans/snapshot";
import { qk, STALE } from "@/lib/query/keys";
import { useCan } from "@/lib/permissions/useCan";
import { useWalletSink, useWorkspaceTimezone } from "@/lib/session";
import { useDegradedEngines, useDisabledEngines } from "@/components/project/useDegradedEngines";
import { useProject, useProjectFilters } from "@/components/project/useProject";
import { inputCls } from "@/components/onboarding/Frame";
import { PauseBadge } from "@/components/billing/PauseBadge";
import { Button } from "@/components/ui/Button";
import { DensityToggle } from "@/components/ui/DensityToggle";
import { Icon } from "@/components/ui/Icon";
import { PermissionReason, reasonId } from "@/components/ui/PermissionReason";
import { RowMenu } from "@/components/ui/RowMenu";
import { Select } from "@/components/ui/Select";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { GenerateDialog } from "./GenerateDialog";
import { GscCandidates } from "./GscCandidates";
import { LiveAnswerDrawer } from "./LiveAnswerDrawer";
import { ReactivateDialog } from "./ReactivateDialog";
import { DataSourceTag } from "@/components/metrics";
import { POSITION_CLASS_WORD, POSITION_CLASSES, UNSTABLE_PROMPT_COPY, UNSTABLE_STABILITY_BELOW } from "@/lib/copy/metrics";
import { MatrixCell, MatrixLegend } from "./MatrixCell";

const UNSTABLE = UNSTABLE_STABILITY_BELOW;

/**
 * Share of the answers we HAVE that name the brand. A cell with `brand_present: null` (failed, blocked, pending, or not yet parsed)
 * is a missing measurement, not an absence: counting it would make an outage read as a visibility collapse. A cache-answered cell
 * (`skipped`) is an answer and counts.
 */
function rowPresence(r: MatrixRow): number | null {
  const measured = r.cells.filter((c) => c.brand_present !== null);
  if (!measured.length) return null;
  return measured.filter((c) => c.brand_present).length / measured.length;
}

/**
 * Prompts — /p/{project}/prompts (page-inventory §6, FR-PA-01a…08): which questions do I win and lose?
 * One matrix payload for the grid; the prompt list adds topic and stability per row.
 */
export function PromptsSection() {
  const density = useDensity("matrix");
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const qc = useQueryClient();
  const { slug, project, ws, wallet } = useProject();
  const { filters, set: setFilters } = useProjectFilters(slug);
  const sink = useWalletSink(ws);
  const pid = project?.id ?? "";
  const enabled = !!ws && !!project;
  // Every write on this screen is prompt:write (generate, activate, create, PATCH); manager is scoped to its projects.
  const write = useCan("prompt:write", { projectId: pid || null });
  const writeReason = reasonId(write, "prompt-write-reason");
  const tz = useWorkspaceTimezone();
  const disabledEngines = useDisabledEngines(ws);
  const availability = useDegradedEngines(ws);
  const mq = { timeframe: ["7d", "30d", "90d"].includes(filters.timeframe) ? filters.timeframe : "30d", engines: filters.engines.join(",") };

  const matrix = useQuery({ queryKey: qk.matrix(ws ?? "", pid, mq), queryFn: async () => unwrap(await getMatrix(pid, mq), sink), enabled, staleTime: STALE.matrix, placeholderData: (p) => p });
  const prompts = useQuery({ queryKey: qk.prompts(ws ?? "", pid), queryFn: async () => unwrap(await listPrompts(pid), sink), enabled });
  const topics = useQuery({ queryKey: qk.topics(ws ?? "", pid), queryFn: async () => unwrap(await getTopics(pid)), enabled });
  const disp = useQuery({ queryKey: qk.displacements(ws ?? "", pid), queryFn: async () => unwrap(await getDisplacements(pid)), enabled });

  const [generating, setGenerating] = useState(false);
  const [reactivating, setReactivating] = useState<{ id: string; text: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [editingTopic, setEditingTopic] = useState<{ id: string; label: string } | null>(null);

  // Local filters, mirrored to the URL so a copied link reproduces the view.
  const pres = search.get("presence") ?? "";
  const sent = search.get("sentiment") ?? "";
  const intent = search.get("intent") ?? "";
  const stab = search.get("stability") ?? "";
  const position = search.get("position") ?? "";
  const sort = search.get("sort") ?? "worst";
  const setParam = (k: string, v: string) => {
    const q = new URLSearchParams(search.toString());
    if (v) q.set(k, v);
    else q.delete(k);
    router.replace(`${pathname}?${q}`, { scroll: false });
  };

  const byId = useMemo(() => new Map((prompts.data?.prompts ?? []).map((x) => [x.id, x])), [prompts.data]);
  const dispByCell = useMemo(() => new Map((disp.data ?? []).filter((d) => !d.recovered_at).map((d) => [`${d.prompt_id}|${d.engine_key}`, d])), [disp.data]);

  const rows = useMemo(() => {
    const list = (matrix.data?.prompts ?? []).filter((r) => {
      const meta = byId.get(r.prompt_id);
      if (filters.topics.length && !filters.topics.includes(meta?.cluster_id ?? "")) return false;
      if (pres === "present" && !r.cells.some((c) => c.brand_present)) return false;
      // "Not mentioned anywhere" needs at least one measured absence: a row whose cells all failed is unknown, not absent.
      if (pres === "absent" && (r.cells.some((c) => c.brand_present) || !r.cells.some((c) => c.brand_present === false))) return false;
      if (sent && !r.cells.some((c) => c.sentiment_label === sent)) return false;
      if (intent && r.intent_archetype !== intent) return false;
      // Where the brand sits in an answer: some engine places it that way. A cell with no placement (null) matches nothing.
      if (position && !r.cells.some((c) => c.position_class === position)) return false;
      if (stab === "unstable" && !((meta?.stability_score ?? 1) < UNSTABLE)) return false;
      if (stab === "stable" && (meta?.stability_score ?? 0) < UNSTABLE) return false;
      return true;
    });
    return [...list].sort((a, b) =>
      sort === "alpha" ? a.text.localeCompare(b.text) : sort === "priority" ? Number(b.is_priority) - Number(a.is_priority) : sort === "best" ? (rowPresence(b) ?? -1) - (rowPresence(a) ?? -1) : (rowPresence(a) ?? 2) - (rowPresence(b) ?? 2),
    );
  }, [matrix.data, byId, filters.topics, pres, sent, intent, position, stab, sort]);

  const summary = prompts.data?.summary;
  const cap = summary?.cap ?? project?.prompts_cap ?? 0;
  const activeCount = (summary?.active ?? 0) + (summary?.paused ?? 0);
  const slots = Math.max(0, cap - activeCount);
  const atCap = summary !== undefined && slots === 0;
  const archived = (prompts.data?.prompts ?? []).filter((x) => x.status === "archived");
  const gscPlan = minPlanFor("integrations.gsc", (v) => v === true);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: qk.prompts(ws ?? "", pid) });
    qc.invalidateQueries({ queryKey: qk.matrix(ws ?? "", pid) });
    qc.invalidateQueries({ queryKey: qk.projects(ws ?? "") });
  };
  // STORY-077: a refused row action (a resume past the plan's cap after a downgrade, 403 entitlement_exceeded) is SAID,
  // never swallowed; the next action clears it.
  const [rowError, setRowError] = useState<string | null>(null);
  const patch = useMutation({
    mutationFn: async (a: { id: string; body: Parameters<typeof updatePrompt>[1] }) => unwrap(await updatePrompt(a.id, a.body)),
    onMutate: () => setRowError(null),
    onSuccess: invalidate,
    // Review round 4: the sentence is chosen by what was ASKED (a resume, a priority flag), never by the error alone.
    onError: (e: Error, a) => setRowError(e instanceof ApiError && e.problem.code === "entitlement_exceeded" ? rowRefusalText(a.body, e.problem.details, e.message, fmtInt) : e.message),
  });
  const add = useMutation({
    mutationFn: async () => unwrap(await createPrompt(pid, draft)),
    onSuccess: () => {
      setDraft("");
      setAdding(false);
      setAddError(null);
      invalidate();
    },
    onError: (e: Error) => setAddError(e.message),
  });
  const rename = useMutation({
    mutationFn: async (t: { id: string; label: string }) => unwrap(await renameTopic(t.id, t.label)),
    onSuccess: () => {
      setEditingTopic(null);
      qc.invalidateQueries({ queryKey: qk.topics(ws ?? "", pid) });
    },
  });

  const openId = search.get("prompt");
  const openEngine = search.get("engine");
  const openCell = openId && openEngine ? matrix.data?.prompts.find((r) => r.prompt_id === openId)?.cells.find((c) => c.engine_key === openEngine) : undefined;
  const openCellUrl = (promptId: string, engine: string) => {
    const q = new URLSearchParams(search.toString());
    q.set("prompt", promptId);
    q.set("engine", engine);
    router.replace(`${pathname}?${q}`, { scroll: false });
  };
  const closeDrawer = () => {
    const q = new URLSearchParams(search.toString());
    q.delete("prompt");
    q.delete("engine");
    router.replace(`${pathname}?${q}`, { scroll: false });
  };

  if (!project || !ws) return <Skeleton className="m-6 h-96" />;

  return (
    <div className="mx-auto w-full max-w-page space-y-4 px-6 py-6">
      <section className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <div className="flex flex-col gap-1.5">
          <p className="font-mono text-2xs tracking-widest text-muted uppercase">
            Prompts ·{" "}
            <span className="tnum">
              {summary ? (
                <>
                  <span className="font-semibold text-fg">{activeCount}</span> of {cap} active · {summary.archived} archived
                </>
              ) : (
                "—"
              )}
            </span>
          </p>
          <h1 className="text-3xl leading-tight font-semibold tracking-tight text-fg">Which questions you win and lose</h1>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {atCap ? (
            <span className="text-ui text-muted">
              All {cap} slots are in use —{" "}
              <button type="button" onClick={() => setShowArchived(true)} className="font-medium text-primary-ink hover:underline">
                archive some
              </button>
              ,{" "}
              <Link href="/settings/billing?addon=extra_project" className="font-medium text-primary-ink hover:underline">
                add a project
              </Link>{" "}
              or{" "}
              <Link href="/settings/plan" className="font-medium text-primary-ink hover:underline">
                upgrade
              </Link>
              .
            </span>
          ) : (
            <>
              <Button size="sm" variant="primary" onClick={() => setGenerating(true)} disabled={!write.allowed || summary === undefined} aria-describedby={writeReason}>
                <Icon name="plus" size={14} /> Generate prompts
              </Button>
              <Button size="sm" onClick={() => setAdding((a) => !a)} disabled={!write.allowed} aria-describedby={writeReason}>
                <Icon name="plus" size={14} /> Add manually — free
              </Button>
              <PermissionReason id="prompt-write-reason" can={write} />
            </>
          )}
        </div>
        {adding && (
          <form
            className="flex w-full flex-wrap items-start gap-2 rounded-lg border border-line bg-surface p-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (draft.trim()) add.mutate();
            }}
          >
            <label htmlFor="new-prompt" className="sr-only">
              New prompt
            </label>
            <input id="new-prompt" className={cx(inputCls, "min-w-70 flex-1")} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Write it the way a buyer would ask an AI assistant" maxLength={500} />
            <Button type="submit" variant="primary" disabled={!write.allowed || !draft.trim() || add.isPending}>
              Add — free
            </Button>
            {addError && <p className="w-full text-ui text-critical">{addError}</p>}
          </form>
        )}
      </section>

      {rowError && (
        <p role="alert" className="text-ui text-critical">
          {rowError}
        </p>
      )}

      {topics.data && topics.data.length > 0 && (
        <section aria-label="Topics" className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-2xs tracking-widest text-muted uppercase">Topics</span>
          {topics.data.map((t) => {
            const on = filters.topics.includes(t.topic_id);
            if (editingTopic?.id === t.topic_id)
              return (
                <form
                  key={t.topic_id}
                  onSubmit={(e) => {
                    e.preventDefault();
                    rename.mutate(editingTopic);
                  }}
                  className="inline-flex items-center gap-1"
                >
                  <input autoFocus aria-label="Topic name" className="h-8 rounded-md border border-primary bg-surface px-2 text-xs/inherit" value={editingTopic.label} onChange={(e) => setEditingTopic({ ...editingTopic, label: e.target.value })} />
                  <Button size="sm" type="submit">
                    Save
                  </Button>
                </form>
              );
            return (
              <span key={t.topic_id} className={cx("inline-flex h-9 items-center gap-1.5 rounded-full border pr-1.5 pl-3 text-ui", on ? "border-primary bg-primary-soft text-primary-ink" : "border-line bg-surface text-fg-2")}>
                <button type="button" aria-pressed={on} onClick={() => setFilters({ topics: on ? filters.topics.filter((x) => x !== t.topic_id) : [...filters.topics, t.topic_id] })} className="inline-flex h-8 items-center gap-2">
                  <span className="font-semibold">{t.label}</span> <span className="tnum text-muted">({t.prompt_count})</span>
                  {t.visibility_score !== undefined && <span className="tnum font-mono text-xs/inherit font-medium text-fg">{fmtScore(t.visibility_score)}</span>}
                </button>
                <button type="button" aria-label={`Rename ${t.label}`} onClick={() => setEditingTopic({ id: t.topic_id, label: t.label })} className="grid size-6 place-items-center rounded-full text-muted hover:bg-surface-2">
                  <Icon name="pencil" size={12} />
                </button>
              </span>
            );
          })}
          <span className="text-ui text-muted">Clusters are automatic; names are yours to edit.</span>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2">
          <Icon name="filter" size={14} className="text-muted" />
          <Select aria-label="Presence" value={pres} onChange={(e) => setParam("presence", e.target.value)}>
            <option value="">Presence: all</option>
            <option value="present">Mentioned somewhere</option>
            <option value="absent">Not mentioned anywhere</option>
          </Select>
          <Select aria-label="Sentiment" value={sent} onChange={(e) => setParam("sentiment", e.target.value)}>
            <option value="">Sentiment: all</option>
            <option value="positive">Positive somewhere</option>
            <option value="neutral">Neutral somewhere</option>
            <option value="negative">Negative somewhere</option>
          </Select>
          <Select aria-label="Position class" value={position} onChange={(e) => setParam("position", e.target.value)}>
            <option value="">Position class</option>
            {POSITION_CLASSES.map((c) => (
              <option key={c} value={c}>
                {POSITION_CLASS_WORD[c][0]!.toUpperCase() + POSITION_CLASS_WORD[c].slice(1)}
              </option>
            ))}
          </Select>
          <Select aria-label="Intent" value={intent} onChange={(e) => setParam("intent", e.target.value)}>
            <option value="">Intent: all</option>
            {[...new Set((matrix.data?.prompts ?? []).map((r) => r.intent_archetype))].sort().map((a) => (
              <option key={a} value={a}>
                {a.replace(/_/g, " ")}
              </option>
            ))}
          </Select>
          <Select aria-label="Stability" value={stab} onChange={(e) => setParam("stability", e.target.value)}>
            <option value="">Stability: all</option>
            <option value="stable">Stable</option>
            <option value="unstable">Unstable</option>
          </Select>
          <Select aria-label="Sort" value={sort} onChange={(e) => setParam("sort", e.target.value)} className="ml-auto">
            <option value="worst">Sort: worst first</option>
            <option value="best">Sort: best first</option>
            <option value="priority">Sort: priority first</option>
            <option value="alpha">Sort: A–Z</option>
          </Select>
          <DensityToggle surface="matrix" />
          <p className="ml-1 font-mono text-xs/inherit text-muted">{fmtInt(rows.length)} prompts shown</p>
      </div>

      <section className="overflow-hidden rounded-lg border border-line bg-surface">

        {matrix.isLoading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : matrix.isError ? (
          <ErrorState message={matrix.error.message} onRetry={() => matrix.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title={matrix.data?.prompts.length ? "No prompts match these filters" : "No prompts yet"} body={matrix.data?.prompts.length ? "Clear a filter to see more." : "Generate a batch or add one by hand."} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-230 text-ui" aria-label="Prompt matrix" data-density={density}>
              <thead className="border-b border-line bg-canvas text-left font-mono text-2xs tracking-wider text-muted uppercase">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Prompt</th>
                  {matrix.data!.engine_keys.map((e) => (
                    <th key={e} className="px-1.5 py-2.5 text-center font-medium">
                      {engineLabel(e)}
                      <DataSourceTag source={matrix.data?.engines?.find((x) => x.engine_key === e)?.data_source} className="ml-1.5" />
                      {disabledEngines.has(e) ? (
                        <span className="ml-1.5 inline-flex items-center gap-0.5 font-normal text-subtle" title="This engine is not running yet; its cells will stay empty.">
                          <Icon name="ban" size={11} /> not running
                        </span>
                      ) : e in availability.degraded ? (
                        <span className="ml-1.5 inline-flex items-center gap-0.5 font-normal text-warn" title="The engine is degraded; new captures may be late or missing.">
                          <Icon name="alert" size={11} /> degraded
                        </span>
                      ) : e in availability.delayed ? (
                        <span className="ml-1.5 inline-flex items-center gap-0.5 font-normal text-warn" title="The engine is rate-limited or retrying; captures are delayed, not lost.">
                          <Icon name="clock" size={11} /> delayed
                        </span>
                      ) : null}
                    </th>
                  ))}
                  <th className="px-4 py-2.5 text-right font-medium" title="Share of measured answers that mention you">
                    Presence
                  </th>
                  <th className="w-10" aria-label="Actions" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => {
                  const meta: PromptListItem | undefined = byId.get(r.prompt_id);
                  const unstable = (meta?.stability_score ?? 1) < UNSTABLE;
                  const displaced = matrix.data!.engine_keys.map((e) => dispByCell.get(`${r.prompt_id}|${e}`)).filter(Boolean);
                  const presence = rowPresence(r);
                  const gate = write.allowed ? {} : { disabled: true, reason: write.reason };
                  return (
                    <tr key={r.prompt_id} className={cx(meta?.status === "paused" && "opacity-60")}>
                      <td className={cx("max-w-115 px-4 align-top", ROW_PAD[density])}>
                        <p className="font-medium text-fg">“{r.text}”</p>
                        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-2xs text-muted">
                          <span>{r.intent_archetype.replace(/_/g, " ")}</span>·<span>{r.funnel_stage}</span>
                          {r.is_priority && (
                            <span className="inline-flex items-center gap-0.5 text-warn">
                              <Icon name="star" size={11} /> priority
                            </span>
                          )}
                          {meta?.stability_score !== null && meta?.stability_score !== undefined && <span>stab {meta.stability_score.toFixed(2)}</span>}
                          {meta && <PauseBadge status={meta.status} paused_by_downgrade_at={meta.paused_by_downgrade_at} />}
                          {unstable && (
                            <span className="inline-flex items-center gap-0.5 text-warn" title={UNSTABLE_PROMPT_COPY.rowTitle}>
                              <Icon name="alert" size={11} /> {UNSTABLE_PROMPT_COPY.rowLabel}
                            </span>
                          )}
                          {displaced.map((d) => (
                            <Link key={d!.id} href={`/p/${slug}/competitors?displacement=${d!.id}`} className="inline-flex items-center gap-0.5 font-medium text-critical hover:underline">
                              <Icon name="flag" size={11} /> displaced on {engineLabel(d!.engine_key)} → diagnose
                            </Link>
                          ))}
                        </p>
                      </td>
                      {r.cells.map((c) => (
                        <td key={c.engine_key} className={cx("px-1 text-center align-top", ROW_PAD[density])}>
                          <MatrixCell cell={c} timeZone={tz} engineDisabled={disabledEngines.has(c.engine_key)} onOpen={() => openCellUrl(r.prompt_id, c.engine_key)} />
                        </td>
                      ))}
                      <td className={cx("tnum px-4 text-right align-top font-mono font-semibold text-fg", ROW_PAD[density])}>{presence === null ? "—" : presence.toFixed(2)}</td>
                      <td className={cx("px-2 align-top", ROW_PAD[density])}>
                        <RowMenu
                          label={`Actions for ${r.text}`}
                          actions={[
                            { label: r.is_priority ? "Remove priority" : "Mark as priority", ...gate, onSelect: () => patch.mutate({ id: r.prompt_id, body: { is_priority: !r.is_priority } }) },
                            meta?.status === "paused"
                              ? { label: "Resume tracking", ...gate, onSelect: () => patch.mutate({ id: r.prompt_id, body: { status: "active" } }) }
                              : { label: "Pause tracking", ...gate, onSelect: () => patch.mutate({ id: r.prompt_id, body: { status: "paused" } }) },
                            { label: "Archive (frees a slot)", tone: "critical", ...gate, onSelect: () => patch.mutate({ id: r.prompt_id, body: { status: "archived" } }) },
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        </section>
      <div className="px-1">
        <MatrixLegend />
      </div>

      <section className="overflow-hidden rounded-lg border border-line bg-surface">
        <button type="button" onClick={() => setShowArchived((s) => !s)} aria-expanded={showArchived} className="flex w-full items-center justify-between px-4 py-3 text-left">
          <span className="font-mono text-2xs tracking-widest text-fg-2 uppercase">
            Archived and candidate prompts <span className="tnum font-normal text-muted">({archived.length})</span>
          </span>
          <Icon name={showArchived ? "chevronDown" : "chevronRight"} size={14} className="text-muted" />
        </button>
        {showArchived && (
          <ul className="divide-y divide-line border-t border-line">
            {archived.length === 0 && <li className="px-4 py-3 text-ui text-muted">Nothing archived.</li>}
            {archived.map((x) => (
              <li key={x.id} className="flex items-center gap-3 px-4 py-2 text-ui">
                <span className="flex-1 text-fg-2">“{x.text}”</span>
                <span className="text-2xs text-muted">{x.generation_source}</span>
                <Button size="sm" disabled={!write.allowed || slots === 0 || patch.isPending} onClick={() => setReactivating({ id: x.id, text: x.text })} title={slots === 0 ? "No free slots" : undefined} aria-describedby={write.reason ? `reactivate-reason-${x.id}` : undefined}>
                  Reactivate
                </Button>
                <PermissionReason id={`reactivate-reason-${x.id}`} can={write} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <GscCandidates
        ws={ws}
        projectId={pid}
        timeframe={mq.timeframe}
        canWrite={write.allowed}
        slots={slots}
        existing={(prompts.data?.prompts ?? []).map((x) => x.text)}
        onAdded={invalidate}
        unlockPlan={gscPlan ? PLAN_NAME[gscPlan] : undefined}
      />

      <GenerateDialog
        open={generating}
        onOpenChange={setGenerating}
        ws={ws}
        projectId={pid}
        slots={slots}
        cap={cap}
        available={wallet.data?.available ?? 0}
        slug={slug}
      />
      <ReactivateDialog ws={ws ?? ""} projectId={pid} prompt={reactivating} onClose={() => setReactivating(null)} />
      <LiveAnswerDrawer
        ws={ws}
        projectId={pid}
        projectSlug={slug}
        resultId={openCell?.result_id ?? null}
        displacement={openId && openEngine ? (dispByCell.get(`${openId}|${openEngine}`) ?? null) : null}
        timeZone={tz}
        stability={openId ? (byId.get(openId)?.stability_score ?? null) : null}
        onClose={closeDrawer}
      />
    </div>
  );
}
