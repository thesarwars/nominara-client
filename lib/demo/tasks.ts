/** DEMO ONLY. The action plan: tasks (generated from findings) and goals, per project. */
import type { ActionItem, Goal, Task } from "@/lib/api/pending";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { PATCHES } from "./aux";
import { actionItems } from "./data";
import { uuidFrom } from "./prompts";
import { DAY } from "./random";
import type { DemoProject } from "./state";

type WithPlan = DemoProject & { tasks?: Task[]; goals?: Goal[] };

function sourceFor(rule: string, slug: string): Task["source"] {
  if (rule.startsWith("AUX")) return { type: "aux_finding", label: `AUX ${rule}`, href: `/p/${slug}/aux?finding=${rule}` };
  if (rule.includes("SOURCE")) return { type: "source_gap", label: "Source gap", href: `/p/${slug}/sources` };
  if (rule.includes("SOV") || rule.includes("COMPETITOR")) return { type: "displacement", label: "Displacement", href: `/p/${slug}/competitors` };
  if (rule.includes("SENTIMENT")) return { type: "sentiment", label: "Sentiment drivers (A6)", href: `/p/${slug}/geo?analysis=sentiment` };
  if (rule.includes("RENDER")) return { type: "rendering", label: "Rendering quality (D4)", href: `/p/${slug}/aux` };
  if (rule.includes("ENTITY")) return { type: "geo", label: "Entity readiness (A2)", href: `/p/${slug}/geo?analysis=entity` };
  return { type: "visibility_drop", label: "Visibility drop", href: `/p/${slug}/overview` };
}

export function tasksOf(p: WithPlan): Task[] {
  if (p.tasks) return p.tasks;
  const open = actionItems([p]);
  const prefix = p.name.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase();
  const now = p.lastRunAt ?? Date.now();
  const tasks: Task[] = open.map((a: ActionItem, i) => ({
    task_id: a.task_id,
    project_id: p.id,
    short_ref: `${prefix}-${140 + i}`,
    title: a.title,
    status: i === 2 ? "in_progress" : "todo",
    severity: a.severity,
    kind: a.kind,
    impact_score: a.impact_score,
    effort: a.effort,
    rule_code: a.rule_code,
    source: sourceFor(a.rule_code, p.slug),
    affects_engines: ["perplexity", "google_aio", "chatgpt"].slice(0, 1 + (i % 3)),
    assignee: i % 3 === 1 ? "Dana Kim" : i % 3 === 2 ? "Sam Patel" : null,
    goal_id: i < 2 && p.slug === "hubspot-crm" ? uuidFrom(p.id, "goal", 0) : null,
    due_date: null,
    created_at: new Date(now - (i + 1) * DAY).toISOString(),
    completed_at: null,
    measured: null,
    dismissed: null,
    patch: PATCHES[a.rule_code]?.(p) ?? null,
    playbook_domain: a.kind === "authority" ? (a.title.match(/[a-z0-9-]+\.(com|org|io)/)?.[0] ?? "reddit.com") : null,
  }));
  if (p.profile) {
    tasks.push({
      task_id: uuidFrom(p.id, "task", "done-1"),
      project_id: p.id,
      short_ref: `${prefix}-142`,
      title: "Add JSON-LD Product featureList",
      status: "done",
      severity: "high",
      kind: "content",
      impact_score: 68,
      effort: "S",
      rule_code: "AUX-R-014",
      source: sourceFor("AUX-R-014", p.slug),
      affects_engines: ["chatgpt", "perplexity", "google_aio"],
      assignee: "Sam Patel",
      goal_id: p.slug === "hubspot-crm" ? uuidFrom(p.id, "goal", 0) : null,
      due_date: null,
      created_at: new Date(now - 30 * DAY).toISOString(),
      completed_at: new Date(now - 14 * DAY).toISOString(),
      measured: p.slug === "hubspot-crm" ? { delta: 6.4, confidence: "medium", window_days: 14, caveat: METRIC_COPY.milestone_caveat } : null,
      dismissed: null,
      patch: null,
      playbook_domain: null,
    });
    tasks.push({
      task_id: uuidFrom(p.id, "task", "dismissed-1"),
      project_id: p.id,
      short_ref: `${prefix}-131`,
      title: "Add dateModified to 11 pages",
      status: "dismissed",
      severity: "low",
      kind: "monitoring",
      impact_score: 22,
      effort: "XS",
      rule_code: "AUX-R-030",
      source: sourceFor("AUX-R-030", p.slug),
      affects_engines: [],
      assignee: null,
      goal_id: null,
      due_date: null,
      created_at: new Date(now - 40 * DAY).toISOString(),
      completed_at: null,
      measured: null,
      dismissed: { reason: "Pages are evergreen legal copy; freshness does not apply.", resurfaces_at: new Date(now + 140 * DAY).toISOString() },
      patch: null,
      playbook_domain: null,
    });
  }
  p.tasks = tasks;
  return tasks;
}

export function goalsOf(p: WithPlan): Goal[] {
  if (p.goals) return p.goals;
  const tasks = tasksOf(p);
  const goals: Goal[] = [];
  if (p.slug === "hubspot-crm") {
    const id = uuidFrom(p.id, "goal", 0);
    const mine = tasks.filter((t) => t.goal_id === id);
    goals.push({
      goal_id: id,
      title: "Be recommended for enterprise CRM reliability",
      target_date: new Date(Date.now() + 24 * DAY).toISOString().slice(0, 10),
      topic_id: "t-scale",
      metric: { label: "Visibility on this topic", start: 61, current: 74, target: 80 },
      tasks_done: mine.filter((t) => t.status === "done").length,
      tasks_total: mine.length,
    });
  }
  p.goals = goals;
  return goals;
}

/** Open tasks in the shape of the cross-project queue. */
export function toActionItem(p: DemoProject, t: Task): ActionItem {
  const primary =
    t.patch ? { label: "Copy patch", href: `/p/${p.slug}/plan?task=${t.task_id}` } : t.playbook_domain ? { label: "Playbook", href: `/p/${p.slug}/sources?playbook=${t.playbook_domain}` } : t.source.type === "displacement" ? { label: "Diagnose", href: `/p/${p.slug}/competitors` } : null;
  return {
    task_id: t.task_id,
    severity: t.severity,
    kind: t.kind,
    project: { project_id: p.id, slug: p.slug, name: p.name },
    title: t.title,
    rule_code: t.rule_code,
    impact_score: t.impact_score,
    effort: t.effort,
    primary_action: t.rule_code === "AUX-R-001" ? { label: "Fix now", href: `/p/${p.slug}/aux` } : primary,
  };
}
