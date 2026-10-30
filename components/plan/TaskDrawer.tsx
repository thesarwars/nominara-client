"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import type { Goal } from "@/lib/api/contract";
import type { MemberRow, Task } from "@/lib/api/pending";
import { unwrap } from "@/lib/api/errors";
import { addComment, completeTask, getTaskEvents, updateTask } from "@/lib/api/tasks";
import { actorLabel, evidenceHref } from "@/lib/api/task-model";
import { completeErrorCopy, needsPostUrl } from "@/lib/api/task-review";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { REVIEW_COPY } from "@/lib/copy/task-review";
import { engineLabel } from "@/lib/engines";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { useToasts } from "@/components/feedback/toast";
import { PatchBlock } from "@/components/patch/PatchBlock";
import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Drawer";
import { Icon } from "@/components/ui/Icon";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/States";
import { SeverityBadge, StatusChip } from "./bits";
import { PostUrlForm, ReviewPanel } from "./Review";

/**
 * A task in full (?task={id}): status, assignee, goal, due date, the rule and evidence that created
 * it, its patch or playbook, the measured result with its caveat, and the comment timeline.
 */
export function TaskDrawer({ task, goals, members, ws, projectId, base, tz, askUrl, onAskUrl, onClose }: { task: Task | null; goals: Goal[]; members: MemberRow[]; ws: string; projectId: string; base: string; tz: string; /** The post-URL form is open (a seeding task is completed with the address of the post). */ askUrl: boolean; onAskUrl: (open: boolean) => void; onClose: () => void }) {
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const [dismissing, setDismissing] = useState(false);
  const [reason, setReason] = useState("");
  const [comment, setComment] = useState("");
  const events = useQuery({ queryKey: qk.taskEvents(ws, task?.task_id ?? ""), queryFn: async () => unwrap(await getTaskEvents(task!.task_id)), enabled: !!task });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: qk.tasks(ws, projectId) });
    qc.invalidateQueries({ queryKey: qk.goals(ws, projectId) });
    qc.invalidateQueries({ queryKey: qk.taskEvents(ws, task?.task_id ?? "") });
    qc.invalidateQueries({ queryKey: qk.actionItems(ws) });
    qc.invalidateQueries({ queryKey: qk.summary(ws) });
  };
  const patch = useMutation({
    mutationFn: async (body: Parameters<typeof updateTask>[1]) => unwrap(await updateTask(task!.task_id, body)),
    onSuccess: () => {
      refresh();
      setDismissing(false);
      setReason("");
    },
    onError: (e: Error) => push({ title: "Couldn't update the task", body: e.message, tone: "critical" }),
  });
  const complete = useMutation({
    mutationFn: async (url?: string) => unwrap(await completeTask(task!.task_id, url)),
    onSuccess: (r) => {
      refresh();
      onAskUrl(false);
      if (r.task.status === "in_review") return push({ title: REVIEW_COPY.submitted, body: REVIEW_COPY.submittedBody });
      qc.invalidateQueries({ queryKey: qk.growthMap(ws, projectId) });
      push({ title: "Done — milestone pinned", body: r.verification ? `Re-measured ${fmtDate(r.verification.at_48h, tz)} and ${fmtDate(r.verification.at_14d, tz)}. ${METRIC_COPY.milestone_caveat}` : `No re-measurement is scheduled. ${METRIC_COPY.milestone_caveat}` });
    },
    onError: (e: Error, url) => {
      // The API says this task is completed with the address of the post: ask for it, rather than show an error.
      if (needsPostUrl(e)) return onAskUrl(true);
      // With the form open the refusal is shown next to the field; otherwise it is a toast.
      if (url === undefined) push({ title: "Couldn't complete the task", body: completeErrorCopy(e), tone: "critical" });
    },
  });
  const post = useMutation({
    mutationFn: async () => unwrap(await addComment(task!.task_id, comment.trim())),
    onSuccess: () => {
      setComment("");
      qc.invalidateQueries({ queryKey: qk.taskEvents(ws, task?.task_id ?? "") });
    },
    onError: (e: Error) => push({ title: "Couldn't post the comment", body: e.message, tone: "critical" }),
  });

  const t = task;
  const closed = t?.status === "done" || t?.status === "dismissed";
  const inReview = t?.status === "in_review";
  const showForm = !!t && askUrl && !closed && t.review?.state !== "pending";
  const formError = complete.error && !needsPostUrl(complete.error) ? completeErrorCopy(complete.error) : null;
  const verified = t?.status === "done" && (events.data ?? []).some((e) => e.kind === "verification_submitted");
  return (
    <Drawer open={!!t} onOpenChange={(o) => !o && onClose()} title={t ? t.title : ""} subtitle={t ? `${t.short_ref} · created ${fmtDate(t.created_at, tz)}` : undefined}>
      {t && (
        <div className="space-y-5 text-ui">
          <div className="flex flex-wrap items-center gap-2">
            <StatusChip status={t.status} />
            <SeverityBadge severity={t.severity} />
            <span className="text-fg-2">{t.kind}</span>
            <span className="tnum text-muted">impact {t.impact_score} · effort {t.effort ?? "—"}</span>
          </div>

          <section className="grid gap-3 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-xs/inherit text-muted">Assignee</span>
              <Select value={t.assignee ?? ""} onChange={(e) => patch.mutate({ assignee: e.target.value || null })} disabled={patch.isPending} className="w-full">
                <option value="">Unassigned</option>
                {members.map((m) => (
                  <option key={m.user_id} value={m.user_id}>
                    {m.name}
                  </option>
                ))}
              </Select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs/inherit text-muted">Goal</span>
              <Select value={t.goal_id ?? ""} onChange={(e) => patch.mutate({ goal_id: e.target.value || null })} disabled={patch.isPending} className="w-full">
                <option value="">No goal</option>
                {goals.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.title}
                  </option>
                ))}
              </Select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs/inherit text-muted">Due date</span>
              <input
                type="date"
                value={t.due_date ?? ""}
                onChange={(e) => patch.mutate({ due_date: e.target.value || null })}
                disabled={patch.isPending}
                className="h-8 w-full rounded-md border border-line bg-surface px-2 text-ui text-fg focus:border-primary focus:outline-none"
              />
            </label>
          </section>

          <section className="space-y-1">
            <h3 className="text-xs/inherit font-semibold tracking-wide text-muted uppercase">Why this task exists</h3>
            <p className="text-fg-2">
              {t.rule_code ? (
                <>
                  Rule <span className="font-mono text-xs/inherit text-fg">{t.rule_code}</span> ·{" "}
                </>
              ) : null}
              {evidenceHref(t, base) ? (
                <Link href={evidenceHref(t, base)!} className="inline-flex items-center gap-1 font-medium text-primary-ink hover:underline">
                  {t.source.label} <Icon name="arrowRight" size={12} />
                </Link>
              ) : (
                t.source.label
              )}
            </p>
            {t.affects_engines.length > 0 && <p className="text-fg-2">Affects {t.affects_engines.map((e) => engineLabel(e)).join(", ")}</p>}
          </section>

          {t.patch && (
            <section className="space-y-2">
              <h3 className="text-xs/inherit font-semibold tracking-wide text-muted uppercase">Copy-ready patch</h3>
              <PatchBlock patch={t.patch} />
            </section>
          )}
          {t.playbook_domain && (
            <Link href={`${base}/sources?playbook=${t.playbook_domain}`} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line px-3 font-medium text-fg-2 hover:bg-surface-2">
              Playbook — {t.playbook_domain} <Icon name="arrowRight" size={12} />
            </Link>
          )}

          {inReview && t.review && <ReviewPanel review={t.review} onSubmitAnother={() => onAskUrl(true)} />}
          {showForm && <PostUrlForm busy={complete.isPending} error={formError} onSubmit={(url) => complete.mutate(url)} onCancel={() => onAskUrl(false)} />}

          {t.status === "done" && (
            <section className="rounded-md border border-line px-3 py-2">
              {verified && <p className="mb-1 font-medium text-fg">{REVIEW_COPY.verifiedNote}</p>}
              {t.measured ? (
                <p className="text-fg">
                  <span className="tnum font-semibold">
                    {t.measured.delta > 0 ? "+" : ""}
                    {t.measured.delta}
                  </span>{" "}
                  visibility over {t.measured.window_days} d · {t.measured.confidence} confidence
                </p>
              ) : (
                <p className="text-fg-2">Baseline captured {fmtDate(t.completed_at, tz)}. Re-measured at +48 h and +14 d.</p>
              )}
              <p className="mt-1 text-xs/inherit text-muted">{METRIC_COPY.milestone_caveat}</p>
              <Link href={`${base}/overview#growth-map`} className="mt-1 inline-flex items-center gap-1 text-xs/inherit font-medium text-primary-ink hover:underline">
                View on the Growth Map <Icon name="arrowRight" size={12} />
              </Link>
            </section>
          )}
          {t.status === "dismissed" && t.dismissed && (
            <p className="rounded-md bg-surface-2 px-3 py-2 text-fg-2">
              Dismissed: {t.dismissed.reason} · {t.dismissed.resurfaces_at ? `back for review ${fmtDate(t.dismissed.resurfaces_at, tz)}` : "not scheduled to resurface"}
            </p>
          )}

          <section className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
            {t.status === "todo" && (
              <Button size="sm" onClick={() => patch.mutate({ status: "in_progress" })} disabled={patch.isPending}>
                <Icon name="play" size={12} /> Start
              </Button>
            )}
            {!closed && !inReview && !showForm && (
              <Button size="sm" variant="primary" onClick={() => complete.mutate(undefined)} disabled={complete.isPending} title="Captures the baseline, pins a milestone and schedules re-measurement at +48 h and +14 d">
                <Icon name="check" size={13} /> Mark done
              </Button>
            )}
            {!closed && !dismissing && (
              <Button size="sm" variant="ghost" onClick={() => setDismissing(true)}>
                Dismiss…
              </Button>
            )}
          </section>
          {dismissing && (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (reason.trim()) patch.mutate({ status: "dismissed", dismiss_reason: reason.trim() });
              }}
            >
              <label htmlFor="dismiss-reason" className="block text-fg-2">
                Why dismiss it? It leaves the open count, stays audited, and comes back for review in 180 days.
              </label>
              <textarea id="dismiss-reason" value={reason} onChange={(e) => setReason(e.target.value)} required maxLength={500} className="h-20 w-full rounded-md border border-line p-2 focus:border-primary focus:outline-none" />
              <div className="flex gap-2">
                <Button size="sm" type="submit" variant="primary" disabled={!reason.trim() || patch.isPending}>
                  Dismiss
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setDismissing(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          )}

          <section className="space-y-3 border-t border-line pt-4">
            <h3 className="text-xs/inherit font-semibold tracking-wide text-muted uppercase">Activity</h3>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (comment.trim()) post.mutate();
              }}
            >
              <label htmlFor="task-comment" className="sr-only">
                Comment
              </label>
              <input id="task-comment" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={4000} placeholder="Add a comment" className="h-8 min-w-0 flex-1 rounded-md border border-line px-2.5 focus:border-primary focus:outline-none" />
              <Button size="sm" type="submit" disabled={!comment.trim() || post.isPending}>
                Comment
              </Button>
            </form>
            {events.isLoading ? (
              <Skeleton className="h-24 w-full" />
            ) : (
              <ol className="space-y-2">
                {(events.data ?? []).map((e) => (
                  <li key={e.event_id} className="flex gap-2">
                    <Icon name={e.kind === "comment" ? "mail" : e.kind === "completed" || e.kind === "measured" ? "check" : e.kind === "verification_failed" ? "alert" : "clock"} size={13} className="mt-0.5 text-muted" />
                    <div className="min-w-0">
                      <p className={e.kind === "comment" ? "whitespace-pre-wrap text-fg" : "text-fg-2"}>{e.text}</p>
                      <p className="text-2xs text-muted">
                        {actorLabel(e, members)} · {fmtDateTime(e.at, tz)}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      )}
    </Drawer>
  );
}
