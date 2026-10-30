"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import type { Task } from "@/lib/api/pending";
import { unwrap } from "@/lib/api/errors";
import { completeErrorCopy, needsPostUrl } from "@/lib/api/task-review";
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
    onError: (e: Error, t) => {
      // A seeding task is completed with the address of the post: open the task, where the form is.
      if (needsPostUrl(e)) return openUrlForm(t.task_id);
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

  return (
    <div className="mx-auto w-full max-w-page space-y-4 px-6 py-6">
      <section aria-labelledby="plan-h" className="rounded-lg border border-line bg-surface">
        <header className="flex flex-wrap items-center gap-3 px-4 pt-4">
          <div>
            <h1 id="plan-h" className="text-ui font-semibold tracking-wide text-fg uppercase">
              Action plan
            </h1>
            <p className="text-xs text-muted">Ordered by impact. Every generated task links to the evidence that created it.</p>
          </div>
          <div className="ml-auto flex gap-2">
            <Button size="sm" onClick={() => setNewGoal(true)}>
              <Icon name="target" size={13} /> Set a goal
            </Button>
            <Button size="sm" variant="primary" onClick={() => setNewTask(true)}>
              <Icon name="plus" size={13} /> Task
            </Button>
          </div>
        </header>
        <div className="p-4">
          {goals.isLoading ? (
            <Skeleton className="h-16 w-full" />
          ) : !goal ? (
            <p className="text-ui text-muted">No goal yet. Set one to group and order tasks by what they contribute to it.</p>
          ) : (
            <div className="rounded-md border border-line px-4 py-3">
              <div className="flex flex-wrap items-center gap-3">
                <Icon name="target" size={15} className="text-primary" />
                <span className="text-2xs font-semibold tracking-wide text-muted uppercase">Goal</span>
                {goals.data!.length > 1 ? (
                  <Select value={goal.id} onChange={(e) => setParam("goal", e.target.value)} aria-label="Goal" className="max-w-sm">
                    {goals.data!.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.title}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <span className="text-sm/inherit font-medium text-fg">“{goal.title}”</span>
                )}
                <span className="ml-auto text-xs/inherit text-muted">{goal.target_date ? `target ${fmtDate(goal.target_date, tz)}` : "no target date"}</span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="block h-2 w-56 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                  <span className="block h-full rounded-full bg-primary" style={{ width: `${progress ?? 0}%` }} />
                </span>
                <span className="tnum text-ui font-medium text-fg">{progress === null ? "—" : `${Math.round(progress)}%`}</span>
                <span className="tnum text-ui text-fg-2">
                  {goal.kind === "topic_authority" ? "Visibility on this topic" : "Visibility Score"} {goal.baseline?.value ?? "—"} → {goal.current?.value ?? "—"} (target {goal.target.target_value}) · {goal.tasks_done} of {goal.tasks_total} tasks done{goal.baseline?.cells != null && goal.current?.cells != null ? GOAL_COPY.basedOn(goal.baseline.cells, goal.current.cells) : ""}{goal.sample_state === "insufficient" ? " · not enough answers yet to show progress" : ""}
                </span>
              </div>
              {goalTasks.length > 0 && (
                <ol className="mt-3 space-y-1 border-t border-line pt-2">
                  {goalTasks.map((t) => (
                    <li key={t.task_id} className="flex items-center gap-3 text-ui">
                      <span className="tnum w-6 text-right font-semibold text-fg">{t.impact_score}</span>
                      <button type="button" onClick={() => setParam("task", t.task_id)} className="min-w-0 flex-1 truncate text-left text-fg-2 hover:text-fg hover:underline">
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

      <section aria-label="Tasks" className="rounded-lg border border-line bg-surface">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
          <Select value={status} onChange={(e) => setParam("status", e.target.value === "open" ? null : e.target.value)} aria-label="Status">
            <option value="open">Open</option>
            <option value="todo">To do</option>
            <option value="in_progress">In progress</option>
            <option value="in_review">In review</option>
            <option value="done">Done</option>
            <option value="dismissed">Dismissed</option>
            <option value="all">All statuses</option>
          </Select>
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
          <span className="ml-auto text-xs/inherit text-muted">
            {openCount} open · {doneCount} done
          </span>
          <Select value={sort} onChange={(e) => setParam("sort", e.target.value === "impact" ? null : e.target.value)} aria-label="Sort">
            <option value="impact">Sort: impact</option>
            <option value="priority">Sort: priority</option>
            <option value="age">Sort: age</option>
            {goal && <option value="goal">Sort: goal first</option>}
          </Select>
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
              <li key={t.task_id} className={cx("px-4 py-3", t.status === "dismissed" && "opacity-70")}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="w-26">
                    <StatusChip status={t.status} />
                  </span>
                  <span className="tnum w-6 text-right text-ui font-semibold text-fg">{t.impact_score}</span>
                  <span className="w-19">
                    <SeverityBadge severity={t.severity} />
                  </span>
                  <span className="w-20 text-xs/inherit text-fg-2">{t.kind}</span>
                  <button type="button" onClick={() => setParam("task", t.task_id)} className="min-w-0 flex-1 truncate text-left text-ui font-medium text-fg hover:underline">
                    {t.title}
                  </button>
                  <span className="tnum text-xs/inherit text-muted">{t.effort ?? "—"}</span>
                  <span className="w-24 truncate text-right text-xs/inherit text-fg-2">{t.assignee ? (members.data?.find((m) => m.user_id === t.assignee)?.name ?? "Unknown member") : "—"}</span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs/inherit text-muted sm:pl-83">
                  {evidenceHref(t, base) ? (
                    <Link href={evidenceHref(t, base)!} className="hover:text-fg hover:underline">
                      {t.source.label}
                    </Link>
                  ) : (
                    <span>{t.source.label}</span>
                  )}
                  {t.affects_engines.length > 0 && <span>affects {t.affects_engines.map((e) => engineLabel(e)).join(", ")}</span>}
                  {t.due_date && <span>due {fmtDate(t.due_date, tz)}</span>}
                  {t.goal_id && t.goal_id === goal?.id && <span className="text-primary-ink">goal</span>}
                  {t.status === "done" && (
                    <span className="text-fg-2">
                      done {fmtDate(t.completed_at, tz)} · pinned
                      {t.measured ? (
                        <>
                          {" "}
                          · <span className="tnum font-medium text-fg">{t.measured.delta > 0 ? "+" : ""}
                          {t.measured.delta}</span> visibility over {t.measured.window_days} d · {t.measured.confidence} confidence · <span title={METRIC_COPY.milestone_caveat}>observational</span>
                        </>
                      ) : (
                        " · re-measured at +48 h and +14 d"
                      )}
                    </span>
                  )}
                  {t.status === "in_review" && t.review && <ReviewLine review={t.review} />}
                  {t.status === "dismissed" && t.dismissed && <span>dismissed · {t.dismissed.resurfaces_at ? `back for review ${fmtDate(t.dismissed.resurfaces_at, tz)}` : "not scheduled to resurface"}</span>}
                  <span className="ml-auto flex gap-1.5">
                    {t.patch && OPEN.includes(t.status) && (
                      <Button size="sm" className="h-7 px-2.5 text-xs/inherit" onClick={() => setParam("task", t.task_id)}>
                        <Icon name="copy" size={12} /> Copy patch
                      </Button>
                    )}
                    {t.playbook_domain && OPEN.includes(t.status) && (
                      <Link href={`${base}/sources?playbook=${t.playbook_domain}`} className="inline-flex h-7 items-center rounded-md border border-line px-2.5 text-xs/inherit font-medium text-fg-2 hover:bg-surface-2">
                        Playbook
                      </Link>
                    )}
                    {t.status === "todo" && (
                      <Button size="sm" className="h-7 px-2.5 text-xs/inherit" onClick={() => start.mutate(t)} disabled={start.isPending}>
                        Start
                      </Button>
                    )}
                    {t.status === "in_progress" && (
                      <Button size="sm" variant="primary" className="h-7 px-2.5 text-xs/inherit" onClick={() => done.mutate(t)} disabled={done.isPending}>
                        Mark done
                      </Button>
                    )}
                    {t.status === "in_review" && t.review?.state === "unverified" && (
                      <Button size="sm" className="h-7 px-2.5 text-xs/inherit" onClick={() => openUrlForm(t.task_id)}>
                        {REVIEW_COPY.submitAnother}
                      </Button>
                    )}
                    {t.status === "done" && (
                      <Link href={`${base}/overview#growth-map`} className="inline-flex h-7 items-center rounded-md border border-line px-2.5 text-xs/inherit font-medium text-fg-2 hover:bg-surface-2">
                        View on map
                      </Link>
                    )}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="border-t border-line px-4 py-2 text-2xs text-muted">There is no manual ordering and no deploy control: copy a patch and apply it on your site. Completing a task pins a milestone and re-measures at +48 h and +14 d.</p>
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
          <input id="nt-title" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} className="h-9 w-full rounded-md border border-line px-2.5 focus:border-primary focus:outline-none" />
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
            <input value={goalForm.title} onChange={(e) => setGoalForm({ ...goalForm, title: e.target.value })} required maxLength={160} placeholder="Be recommended for…" className="h-9 w-full rounded-md border border-line px-2.5 focus:border-primary focus:outline-none" />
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
              <input type="number" min={1} max={100} value={goalForm.target} onChange={(e) => setGoalForm({ ...goalForm, target: e.target.value })} required className="h-8 w-full rounded-md border border-line px-2.5 focus:border-primary focus:outline-none" />
            </label>
            <label className="block">
              <span className="mb-1 block text-fg-2">By (optional)</span>
              <input type="date" value={goalForm.target_date} onChange={(e) => setGoalForm({ ...goalForm, target_date: e.target.value })} className="h-8 w-full rounded-md border border-line px-2.5 focus:border-primary focus:outline-none" />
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
