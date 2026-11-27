"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import type { Task } from "@/lib/api/pending";
import { unwrap } from "@/lib/api/errors";
import { completeErrorCopy } from "@/lib/api/task-review";
import { getTopics } from "@/lib/api/projects";
import { completeTask, createGoal, createTask, listGoals, listTasks, updateTask } from "@/lib/api/tasks";
import { listMembers } from "@/lib/api/workspaces";
import { evidenceHref } from "@/lib/api/task-model";
import { GOAL_COPY, METRIC_COPY } from "@/lib/copy/metrics";
import { REVIEW_COPY } from "@/lib/copy/task-review";
import { engineLabel } from "@/lib/engines";
import { fmtDate } from "@/lib/format";
import { qk, STALE } from "@/lib/query/keys";
import { useToasts } from "@/components/feedback/toast";
import { useProject } from "@/components/project/useProject";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Overlay";
import { Select } from "@/components/ui/Select";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/States";
import { cx } from "@/components/ui/cx";
import { SeverityBadge, StatusChip } from "./bits";
import { ReviewLine } from "./Review";
import { TaskDrawer } from "./TaskDrawer";
import { useWorkspaceTimezone } from "@/lib/session";

type Sort = "impact" | "priority" | "age" | "goal";
const SEV_RANK = { critical: 0, high: 1, medium: 2, low: 3 } as const;
/** in_review is unfinished work: a seeding task whose post is being verified must not drop out of the open list or count. */
const OPEN: Task["status"][] = ["todo", "in_progress", "in_review"];
/** How often the list is re-read while at least one post awaits its check. */
const REVIEW_POLL_MS = 5000;
const KINDS = ["content", "technical", "authority", "monitoring"] as const;

/**
 * Action Plan — /p/{project}/plan (page-inventory §11, D5): a simple to-do list ordered by impact.
 * Five statuses (in_review is a seeding task whose post URL is being verified), no manual ordering, every auto task linked to its evidence, patches but no deploy.
 */
export function PlanSection() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const { slug, project, ws } = useProject();
  const pid = project?.id ?? "";
  const enabled = !!ws && !!project;
  const tz = useWorkspaceTimezone();
  const base = `/p/${slug}`;
  // While a submitted post is being verified the list is re-read every few seconds, and only then: the job's answer is not pushed to this screen yet.
  const tasks = useQuery({
    queryKey: qk.tasks(ws ?? "", pid),
    queryFn: async () => unwrap(await listTasks(pid)),
    enabled,
    staleTime: STALE.tasks,
    refetchInterval: (query) => (query.state.data?.some((t) => t.review?.state === "pending") ? REVIEW_POLL_MS : false),
  });
  const goals = useQuery({ queryKey: qk.goals(ws ?? "", pid), queryFn: async () => unwrap(await listGoals(pid)), enabled });
  const members = useQuery({ queryKey: qk.members(ws ?? ""), queryFn: async () => unwrap(await listMembers(ws!)), enabled });
  const topics = useQuery({ queryKey: qk.topics(ws ?? "", pid), queryFn: async () => unwrap(await getTopics(pid)), enabled });

  /** The task whose post-URL form is open in the drawer. */
  const [askUrlFor, setAskUrlFor] = useState<string | null>(null);
  const [newTask, setNewTask] = useState(false);
  const [newGoal, setNewGoal] = useState(false);
  const [title, setTitle] = useState("");
  const [goalForm, setGoalForm] = useState({ title: "", topic_id: "", target: "", target_date: "" });

  // Status, type, assignee and sort live in the URL (FR-AP-UI-07), so a link reproduces the view; defaults are left out of it.
  const statusParam = search.get("status");
  const status: "open" | Task["status"] | "all" = statusParam === "all" || statusParam === "todo" || statusParam === "in_progress" || statusParam === "in_review" || statusParam === "done" || statusParam === "dismissed" ? statusParam : "open";
  const kindParam = search.get("type");
  const kind = KINDS.includes(kindParam as (typeof KINDS)[number]) ? (kindParam as string) : "";
  const assignee = search.get("assignee") ?? "";
  const sortParam = search.get("sort");
  const sort: Sort = sortParam === "priority" || sortParam === "age" || sortParam === "goal" ? sortParam : "impact";
  const goalId = search.get("goal") ?? goals.data?.[0]?.id ?? "";
  const taskId = search.get("task");
  const goal = goals.data?.find((g) => g.id === goalId) ?? null;
  const setParam = (k: string, v: string | null) => {
    const q = new URLSearchParams(search.toString());
    if (v) q.set(k, v);
    else q.delete(k);
    router.replace(`${pathname}?${q}`, { scroll: false });
  };

  const openUrlForm = (id: string) => {
    setAskUrlFor(id);
    setParam("task", id);
  };

  const refresh = () => {
    qc.invalidateQueries({ queryKey: qk.tasks(ws ?? "", pid) });
    qc.invalidateQueries({ queryKey: qk.goals(ws ?? "", pid) });
    qc.invalidateQueries({ queryKey: qk.actionItems(ws ?? "") });
    qc.invalidateQueries({ queryKey: qk.summary(ws ?? "") });
  };
  const start = useMutation({ mutationFn: async (t: Task) => unwrap(await updateTask(t.task_id, { status: "in_progress" })), onSuccess: refresh, onError: (e: Error) => push({ title: "Couldn't start the task", body: e.message, tone: "critical" }) });
  const done = useMutation({
    mutationFn: async (t: Task) => unwrap(await completeTask(t.task_id)),
    onSuccess: (r) => {
      refresh();
      if (r.task.status === "in_review") return push({ title: REVIEW_COPY.submitted, body: REVIEW_COPY.submittedBody });
      qc.invalidateQueries({ queryKey: qk.growthMap(ws ?? "", pid) });
      push({ title: "Done — milestone pinned", body: r.verification ? `Re-measured ${fmtDate(r.verification.at_48h, tz)} and ${fmtDate(r.verification.at_14d, tz)}. ${METRIC_COPY.milestone_caveat}` : `No re-measurement is scheduled. ${METRIC_COPY.milestone_caveat}` });
    },
    onError: (e: Error) => {
      push({ title: "Couldn't complete the task", body: completeErrorCopy(e), tone: "critical" });
    },
  });
  const addTask = useMutation({
    mutationFn: async () => unwrap(await createTask(pid, { title: title.trim(), goal_id: goal?.id ?? null })),
    onSuccess: (t) => {
      refresh();
      setNewTask(false);
      setTitle("");
      setParam("task", t.task_id);
    },
    onError: (e: Error) => push({ title: "Couldn't add the task", body: e.message, tone: "critical" }),
  });
  const addGoal = useMutation({
    mutationFn: async () => unwrap(await createGoal(pid, { title: goalForm.title.trim(), kind: goalForm.topic_id ? "topic_authority" : "engine_score", target_value: Number(goalForm.target), ...(goalForm.topic_id ? { prompt_cluster_id: goalForm.topic_id } : {}), ...(goalForm.target_date ? { target_date: goalForm.target_date } : {}) })),
    onSuccess: (g) => {
      refresh();
      setNewGoal(false);
      setGoalForm({ title: "", topic_id: "", target: "", target_date: "" });
      setParam("goal", g.id);
    },
    onError: (e: Error) => push({ title: "Couldn't set the goal", body: e.message, tone: "critical" }),
  });

  const all = useMemo(() => tasks.data ?? [], [tasks.data]);
  const list = useMemo(() => {
    const f = all.filter((t) => (status === "all" ? true : status === "open" ? OPEN.includes(t.status) : t.status === status) && (!kind || t.kind === kind) && (!assignee || (assignee === "-" ? !t.assignee : t.assignee === assignee)));
    const byImpact = (a: Task, b: Task) => b.impact_score - a.impact_score;
    if (sort === "priority") return f.sort((a, b) => (a.severity ? SEV_RANK[a.severity] : 4) - (b.severity ? SEV_RANK[b.severity] : 4) || byImpact(a, b));
    if (sort === "age") return f.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
    if (sort === "goal") return f.sort((a, b) => Number(b.goal_id === goalId) - Number(a.goal_id === goalId) || byImpact(a, b));
    return f.sort(byImpact);
  }, [all, status, kind, assignee, sort, goalId]);

  if (!project || !ws) return <Skeleton className="m-6 h-96" />;
  const openCount = all.filter((t) => OPEN.includes(t.status)).length;
  const doneCount = all.filter((t) => t.status === "done").length;
  const progress = goal?.progress_pct ?? null;
  const drawerTask = taskId ? (all.find((t) => t.task_id === taskId) ?? null) : null;
  /** The goal's open tasks, ordered by what they contribute (impact) — FR-AP-UI-03. */
  const goalTasks = goal ? all.filter((t) => t.goal_id === goal.id && OPEN.includes(t.status)).sort((x, y) => y.impact_score - x.impact_score) : [];

  const ACT = "h-7 px-2.5 text-xs/inherit";
  const LINK_BTN = "inline-flex h-7 items-center rounded-md border border-line px-2.5 text-xs/inherit font-medium text-fg-2 hover:bg-surface-2";

  return (
    <div className="mx-auto w-full max-w-page space-y-4 px-6 py-6">
      <section aria-labelledby="plan-h" className="space-y-4">
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex flex-col gap-1.5">
            <p className="font-mono text-2xs tracking-widest text-muted uppercase">
              Action plan · {openCount} open · {doneCount} done
            </p>
            <h1 id="plan-h" className="text-3xl leading-tight font-semibold tracking-tight text-fg">
              What to do next
            </h1>
            <p className="text-ui text-fg-2">Ordered by impact. Every generated task links to the evidence that created it.</p>
          </div>
          <div className="ml-auto flex gap-2">
            <Button size="sm" onClick={() => setNewGoal(true)}>
              <Icon name="target" size={13} /> Set a goal
            </Button>
            <Button size="sm" variant="primary" onClick={() => setNewTask(true)}>
              <Icon name="plus" size={13} /> Task
            </Button>
          </div>
        </div>

        <div className="rounded-xl border border-line bg-surface p-5">
          {goals.isLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : !goal ? (
            <p className="text-ui text-muted">No goal yet. Set one to group and order tasks by what they contribute to it.</p>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <Icon name="target" size={15} className="text-primary" />
                <span className="font-mono text-2xs tracking-widest text-muted uppercase">Goal</span>
                {goals.data!.length > 1 ? (
                  <Select value={goal.id} onChange={(e) => setParam("goal", e.target.value)} aria-label="Goal" className="max-w-sm">
                    {goals.data!.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.title}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <span className="text-ui font-semibold text-fg">“{goal.title}”</span>
                )}
                <span className="ml-auto text-xs/inherit text-fg-2">{goal.target_date ? `target ${fmtDate(goal.target_date, tz)}` : "no target date"}</span>
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <span className="tnum font-mono text-4xl leading-none text-fg">{progress === null ? "—" : `${Math.round(progress)}%`}</span>
                <span className="block h-2.5 min-w-48 flex-1 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                  <span className="block h-full rounded-full bg-primary" style={{ width: `${progress ?? 0}%` }} />
                </span>
              </div>
              <div className="tnum grid gap-2.5 text-ui sm:grid-cols-2 lg:grid-cols-3">
                <p className="flex flex-col gap-0.5 rounded-lg bg-canvas px-3 py-2.5">
                  <span className="text-xs/inherit text-muted">{goal.kind === "topic_authority" ? "Visibility on this topic" : "Visibility Score"}</span>
                  <span className="font-mono font-semibold text-fg">
                    {goal.baseline?.value ?? "—"} → {goal.current?.value ?? "—"} (target {goal.target.target_value})
                  </span>
                </p>
                <p className="flex flex-col gap-0.5 rounded-lg bg-canvas px-3 py-2.5">
                  <span className="text-xs/inherit text-muted">Tasks</span>
                  <span className="font-mono font-semibold text-fg">
                    {goal.tasks_done} of {goal.tasks_total} tasks done
                  </span>
                </p>
                {(goal.baseline?.cells != null && goal.current?.cells != null) || goal.sample_state === "insufficient" ? (
                  <p className="flex flex-col gap-0.5 rounded-lg bg-canvas px-3 py-2.5">
                    <span className="text-xs/inherit text-muted">Sample</span>
                    <span className="text-fg-2">
                      {goal.baseline?.cells != null && goal.current?.cells != null ? GOAL_COPY.basedOn(goal.baseline.cells, goal.current.cells).replace(/^ · /, "") : ""}
                      {goal.sample_state === "insufficient" ? `${goal.baseline?.cells != null && goal.current?.cells != null ? " · " : ""}not enough answers yet to show progress` : ""}
                    </span>
                  </p>
                ) : null}
              </div>
              {goalTasks.length > 0 && (
                <ol className="space-y-0.5 border-t border-line pt-3">
                  {goalTasks.map((t) => (
                    <li key={t.task_id} className="flex items-center gap-3 text-ui">
                      <span className="tnum w-6 text-right font-mono font-semibold text-fg">{t.impact_score}</span>
                      <button type="button" onClick={() => setParam("task", t.task_id)} className="min-h-6 min-w-0 flex-1 truncate text-left text-fg-2 hover:text-fg hover:underline">
                        {t.title}
                      </button>
                      <StatusChip status={t.status} />
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </div>
      </section>

      <section aria-label="Tasks" className="overflow-hidden rounded-xl border border-line bg-surface">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-canvas px-4 py-2.5">
          <Select value={status} onChange={(e) => setParam("status", e.target.value === "open" ? null : e.target.value)} aria-label="Status">
            <option value="open">Open</option>
            <option value="todo">To do</option>
            <option value="in_progress">In progress</option>
            <option value="in_review">In review</option>
            <option value="done">Done</option>
            <option value="dismissed">Dismissed</option>
            <option value="all">All statuses</option>
          </Select>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Select value={kind} onChange={(e) => setParam("type", e.target.value || null)} aria-label="Type">
              <option value="">All types</option>
              <option value="content">Content</option>
              <option value="technical">Technical</option>
              <option value="authority">Authority</option>
              <option value="monitoring">Monitoring</option>
            </Select>
            <Select value={assignee} onChange={(e) => setParam("assignee", e.target.value || null)} aria-label="Assignee">
              <option value="">Anyone</option>
              <option value="-">Unassigned</option>
              {(members.data ?? []).map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.name}
                </option>
              ))}
            </Select>
            <Select value={sort} onChange={(e) => setParam("sort", e.target.value === "impact" ? null : e.target.value)} aria-label="Sort">
              <option value="impact">Sort: impact</option>
              <option value="priority">Sort: priority</option>
              <option value="age">Sort: age</option>
              {goal && <option value="goal">Sort: goal first</option>}
            </Select>
          </div>
        </div>
        {tasks.isLoading ? (
          <Skeleton className="m-4 h-64" />
        ) : tasks.isError ? (
          <div className="p-4">
            <ErrorState message={tasks.error.message} onRetry={() => tasks.refetch()} />
          </div>
        ) : list.length === 0 ? (
          <div className="p-4">
            <EmptyState title="Nothing here" body="No task matches these filters." />
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {list.map((t) => (
              <li key={t.task_id} className={cx("grid grid-cols-[2.5rem_minmax(0,1fr)] items-start gap-x-3 px-4 py-3.5 sm:grid-cols-[2.5rem_minmax(0,1fr)_auto]", t.status === "dismissed" && "opacity-70")}>
                <span className="tnum pt-0.5 font-mono text-base font-bold text-fg" title="Impact score">
                  {t.impact_score}
                </span>
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <SeverityBadge severity={t.severity} />
                    <span className="rounded border border-line px-1.5 font-mono text-2xs/5 text-fg-2">{t.kind}</span>
                    <button type="button" onClick={() => setParam("task", t.task_id)} className={cx("min-h-6 min-w-0 text-left text-ui font-medium text-fg hover:underline", t.status === "dismissed" && "line-through")}>
                      {t.title}
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs/inherit text-muted">
                    <StatusChip status={t.status} />
                    {evidenceHref(t, base) ? (
                      <Link href={evidenceHref(t, base)!} className="inline-flex min-h-6 items-center hover:text-fg hover:underline">
                        {t.source.label}
                      </Link>
                    ) : (
                      <span>{t.source.label}</span>
                    )}
                    <span>
                      effort <span className="tnum font-mono">{t.effort ?? "—"}</span>
                    </span>
                    <span>{t.assignee ? (members.data?.find((m) => m.user_id === t.assignee)?.name ?? "Unknown member") : "—"}</span>
                    {t.affects_engines.length > 0 && <span>affects {t.affects_engines.map((e) => engineLabel(e)).join(", ")}</span>}
                    {t.due_date && <span>due {fmtDate(t.due_date, tz)}</span>}
                    {t.goal_id && t.goal_id === goal?.id && <span className="text-primary-ink">goal</span>}
                  </div>
                  {t.status === "done" && (
                    <p className="text-xs/inherit text-fg-2">
                      done {fmtDate(t.completed_at, tz)} · pinned
                      {t.measured ? (
                        <>
                          {" "}
                          · <span className="tnum font-mono font-medium text-fg">{t.measured.delta > 0 ? "+" : ""}
                          {t.measured.delta}</span> visibility over {t.measured.window_days} d · {t.measured.confidence} confidence · <span title={METRIC_COPY.milestone_caveat}>observational</span>
                        </>
                      ) : (
                        " · re-measured at +48 h and +14 d"
                      )}
                    </p>
                  )}
                  {t.status === "in_review" && t.review && (
                    <p className="text-xs/inherit text-muted">
                      <ReviewLine review={t.review} />
                    </p>
                  )}
                  {t.status === "dismissed" && t.dismissed && <p className="text-xs/inherit text-muted">dismissed · {t.dismissed.resurfaces_at ? `back for review ${fmtDate(t.dismissed.resurfaces_at, tz)}` : "not scheduled to resurface"}</p>}
                </div>
                <span className="col-start-2 mt-2 flex flex-wrap justify-end gap-1.5 sm:col-start-3 sm:mt-0">
                  {t.patch && OPEN.includes(t.status) && (
                    <Button size="sm" className={ACT} onClick={() => setParam("task", t.task_id)}>
                      <Icon name="copy" size={12} /> Copy patch
                    </Button>
                  )}
                  {t.playbook_slug && OPEN.includes(t.status) && (
                    <Link href={`${base}/sources?playbook=${t.playbook_slug}`} className={LINK_BTN}>
                      Playbook
                    </Link>
                  )}
                  {t.status === "todo" && (
                    <Button size="sm" className={ACT} onClick={() => start.mutate(t)} disabled={start.isPending}>
                      Start
                    </Button>
                  )}
                  {t.status === "in_progress" && (
                    <Button size="sm" variant="primary" className={ACT} onClick={() => (t.seeding ? openUrlForm(t.task_id) : done.mutate(t))} disabled={done.isPending}>
                      Mark done
                    </Button>
                  )}
                  {t.status === "in_review" && t.review?.state === "unverified" && (
                    <Button size="sm" className={ACT} onClick={() => openUrlForm(t.task_id)}>
                      {REVIEW_COPY.submitAnother}
                    </Button>
                  )}
                  {t.status === "done" && (
                    <Link href={`${base}/overview#growth-map`} className={LINK_BTN}>
                      View on map
                    </Link>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="border-t border-line bg-canvas px-4 py-2.5 text-xs/inherit text-muted">There is no manual ordering and no deploy control: copy a patch and apply it on your site. Completing a task pins a milestone and re-measures at +48 h and +14 d.</p>
      </section>

      <TaskDrawer task={drawerTask} goals={goals.data ?? []} members={members.data ?? []} ws={ws} projectId={pid} base={base} tz={tz} askUrl={!!drawerTask && askUrlFor === drawerTask.task_id} onAskUrl={(on) => setAskUrlFor(on && drawerTask ? drawerTask.task_id : null)} onClose={() => {
          setAskUrlFor(null);
          setParam("task", null);
        }} />

      <Modal open={newTask} onOpenChange={setNewTask} title="New task" description={goal ? `Added to “${goal.title}”.` : "A task you write yourself."}>
        <form
          className="space-y-3 text-ui"
          onSubmit={(e) => {
            e.preventDefault();
            if (title.trim()) addTask.mutate();
          }}
        >
          <label htmlFor="nt-title" className="block text-fg-2">
            What needs doing?
          </label>
          <input id="nt-title" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} className="h-9 w-full rounded-md border border-line-input px-2.5 focus:border-primary focus:outline-none" />
          <div className="flex justify-end gap-2">
            <Button onClick={() => setNewTask(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={!title.trim() || addTask.isPending}>
              Add task
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={newGoal} onOpenChange={setNewGoal} title="Set a goal" description="Tasks group and order by what they contribute to it.">
        <form
          className="space-y-3 text-ui"
          onSubmit={(e) => {
            e.preventDefault();
            addGoal.mutate();
          }}
        >
          <label className="block">
            <span className="mb-1 block text-fg-2">Goal</span>
            <input value={goalForm.title} onChange={(e) => setGoalForm({ ...goalForm, title: e.target.value })} required maxLength={160} placeholder="Be recommended for…" className="h-9 w-full rounded-md border border-line-input px-2.5 focus:border-primary focus:outline-none" />
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-fg-2">Measured on</span>
              <Select value={goalForm.topic_id} onChange={(e) => setGoalForm({ ...goalForm, topic_id: e.target.value })} className="w-full">
                <option value="">Whole project</option>
                {(topics.data ?? []).map((t) => (
                  <option key={t.topic_id} value={t.topic_id}>
                    {t.label}
                  </option>
                ))}
              </Select>
            </label>
            <label className="block">
              <span className="mb-1 block text-fg-2">Target visibility</span>
              <input type="number" min={1} max={100} value={goalForm.target} onChange={(e) => setGoalForm({ ...goalForm, target: e.target.value })} required className="h-8 w-full rounded-md border border-line-input px-2.5 focus:border-primary focus:outline-none" />
            </label>
            <label className="block">
              <span className="mb-1 block text-fg-2">By (optional)</span>
              <input type="date" value={goalForm.target_date} onChange={(e) => setGoalForm({ ...goalForm, target_date: e.target.value })} className="h-8 w-full rounded-md border border-line-input px-2.5 focus:border-primary focus:outline-none" />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setNewGoal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={addGoal.isPending || !goalForm.title.trim() || !goalForm.target}>
              Set goal
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
