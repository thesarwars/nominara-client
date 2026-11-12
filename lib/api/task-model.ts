import type { ServedTask, ServedTaskEvent } from "./contract";
import type { MemberRow, Task, TaskEvent } from "./pending";
import { patchView } from "./patch-view";
import { failureCopy } from "./task-review";

/**
 * The UI's Task / TaskEvent models, built from the rows GET /v1/projects/{id}/tasks and
 * /v1/tasks/{id}/events serve. A field the contract does not carry is ABSENT (null / empty), never
 * invented. Evidence, measured impact (null = not measured; a delta of 0 is a real measurement), the
 * copy-ready patch and the playbook slug are served on the row (STORY-194 AC6); the engine list is not,
 * so the Plan screen shows none.
 */
const SOURCE_LABEL: Record<ServedTask["source"], string> = {
  aux: "AUX finding",
  source: "Source gap",
  displacement: "Displacement",
  content: "Content",
};

/**
 * Where an auto task's evidence lives (FR-AP-UI-02). The served row names its evidence record (`evidence: {kind, id}`):
 * a finding anchors on the AUX screen by finding id, a source gap opens /sources?domain=<id>, a geo analysis opens its
 * tab, a displacement its screen. Only a row that names no evidence falls back to the rule code / source kind. A manual
 * task, or a source with no screen, has no evidence link: none is invented.
 */
export function evidenceHref(t: Task, base: string): string | null {
  if (t.source.href) return t.source.href;
  const ev = t.evidence;
  if (ev) {
    const id = encodeURIComponent(ev.id);
    if (ev.kind === "finding") return `${base}/aux?finding=${id}`;
    if (ev.kind === "source_gap") return `${base}/sources?domain=${id}`;
    if (ev.kind === "geo_analysis") return `${base}/geo?analysis=${id}`;
    return `${base}/competitors`;
  }
  if (t.source.type === "aux") return t.rule_code ? `${base}/aux?finding=${encodeURIComponent(t.rule_code)}` : null;
  if (t.source.type === "source") return `${base}/sources`;
  if (t.source.type === "displacement") return `${base}/competitors`;
  return null;
}

export function taskFromServed(t: ServedTask): Task {
  const manual = t.origin !== "auto";
  return {
    task_id: t.id,
    project_id: t.project_id,
    short_ref: t.short_ref,
    title: t.title,
    status: t.status,
    severity: t.severity,
    kind: t.kind,
    impact_score: t.impact_score,
    effort: t.effort ? (t.effort.toUpperCase() as NonNullable<Task["effort"]>) : null,
    rule_code: t.rule_code,
    source: manual ? { type: "manual", label: t.origin === "command_bar" ? "Added from the command bar" : "Added by hand", href: null } : { type: t.source, label: SOURCE_LABEL[t.source], href: null },
    affects_engines: [],
    assignee: t.assignee_id,
    goal_id: t.goal_id,
    due_date: t.due_at ? t.due_at.slice(0, 10) : null,
    created_at: t.created_at,
    completed_at: t.completed_at,
    seeding: t.seeding,
    review: t.review,
    measured: t.measured_impact ? { delta: t.measured_impact.delta, confidence: t.measured_impact.confidence, window_days: t.measured_impact.window_days, caveat: t.measured_impact.caveat } : null,
    dismissed: t.dismissed_reason ? { reason: t.dismissed_reason, resurfaces_at: t.resurface_at } : null,
    patch: t.patch ? patchView(t.patch) : null,
    playbook_slug: t.playbook_slug,
    evidence: t.evidence,
  };
}

const EVENT_KIND: Record<ServedTaskEvent["event"], TaskEvent["kind"]> = {
  created: "created",
  status_changed: "status",
  assigned: "assigned",
  commented: "comment",
  priority_changed: "status",
  goal_linked: "goal",
  completed: "completed",
  reopened: "status",
  dismissed: "status",
  evidence_refreshed: "measured",
  due_changed: "due",
  verification_submitted: "verification_submitted",
  verification_failed: "verification_failed",
};

const EVENT_TEXT: Record<ServedTaskEvent["event"], (e: ServedTaskEvent) => string> = {
  created: () => "Created",
  status_changed: (e) => (e.to_value ? `Moved to ${e.to_value.replace("_", " ")}` : "Status changed"),
  assigned: (e) => (e.to_value ? "Assigned" : "Unassigned"),
  commented: (e) => e.comment_body ?? "",
  priority_changed: () => "Priority changed",
  goal_linked: (e) => (e.to_value ? "Added to a goal" : "Removed from its goal"),
  completed: () => "Completed — baseline captured, milestone pinned",
  reopened: () => "Reopened",
  dismissed: (e) => (e.to_value ? `Dismissed: ${e.to_value}` : "Dismissed"),
  evidence_refreshed: () => "Evidence refreshed",
  due_changed: (e) => (e.to_value ? `Due ${e.to_value.slice(0, 10)}` : "Due date cleared"),
  verification_submitted: (e) => (typeof e.payload?.url === "string" ? `Submitted ${e.payload.url} for verification` : "Submitted a post for verification"),
  verification_failed: (e) => `Verification failed: ${failureCopy(typeof e.payload?.reason === "string" ? e.payload.reason : null)}`,
};

export function eventFromServed(e: ServedTaskEvent): TaskEvent {
  return {
    event_id: e.id,
    kind: EVENT_KIND[e.event],
    actor: e.actor.display_name ?? (e.actor.type === "system" ? "Nominara" : "Someone"),
    actor_id: e.actor.id ?? null,
    at: e.occurred_at,
    text: EVENT_TEXT[e.event](e),
  };
}

/** The actor to show: the served name, else the member the id resolves to (name, then email), else the fallback. */
export function actorLabel(e: TaskEvent, members: MemberRow[]): string {
  if (e.actor !== "Someone" || !e.actor_id) return e.actor;
  const m = members.find((x) => x.user_id === e.actor_id);
  return m?.name || m?.email || e.actor;
}
