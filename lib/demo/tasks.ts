/** DEMO ONLY. The action plan: tasks (generated from findings) and goals, per project. */
import type { ActionItem } from "@/lib/api/contract";
import type { Goal } from "@/lib/api/contract";
import type { Task } from "@/lib/api/pending";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { PATCHES, findingsOf } from "./aux";
import { displacementsOf } from "./competitive";
import type { Tier } from "./plans";
import { actionItems, type DemoActionItem } from "./data";
import { uuidFrom } from "./prompts";
import { DAY } from "./random";
import type { DemoProject } from "./state";

/** Projects whose demo carries one active goal and a measured milestone. */
const GOAL_DEMO = new Set(["hubspot-crm", "stripe-payments"]);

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
  const tasks: Task[] = open.map((a: DemoActionItem, i) => ({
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
    goal_id: i < 2 && GOAL_DEMO.has(p.slug) ? uuidFrom(p.id, "goal", 0) : null,
    due_date: null,
    created_at: new Date(now - (i + 1) * DAY).toISOString(),
    completed_at: null,
    review: null,
    measured: null,
    dismissed: null,
    patch: PATCHES[a.rule_code]?.(p) ?? null,
    playbook_slug: a.kind === "authority" ? (a.title.match(/[a-z0-9-]+\.(com|org|io)/)?.[0] ?? "reddit.com") : null,
    seeding: a.kind === "authority",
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
      goal_id: GOAL_DEMO.has(p.slug) ? uuidFrom(p.id, "goal", 0) : null,
      due_date: null,
      created_at: new Date(now - 30 * DAY).toISOString(),
      completed_at: new Date(now - 14 * DAY).toISOString(),
      review: null,
      measured: GOAL_DEMO.has(p.slug) ? { delta: 6.4, confidence: "medium", window_days: 14, caveat: METRIC_COPY.milestone_caveat } : null,
      dismissed: null,
      patch: null,
      playbook_slug: null,
      seeding: false,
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
      review: null,
      measured: null,
      dismissed: { reason: "Pages are evergreen legal copy; freshness does not apply.", resurfaces_at: new Date(now + 140 * DAY).toISOString() },
      patch: null,
      playbook_slug: null,
      seeding: false,
    });
  }
  p.tasks = tasks;
  return tasks;
}

export function goalsOf(p: WithPlan): Goal[] {
  if (p.goals) return p.goals;
  const tasks = tasksOf(p);
  const goals: Goal[] = [];
  const spec = p.slug === "hubspot-crm"
    ? { title: "Be recommended for enterprise CRM reliability", cluster: "t-scale", base: 61, now: 74, target: 80, days: 24 }
    : p.slug === "stripe-payments"
      ? { title: "Be recommended for global payments", cluster: "t-global", base: 58, now: 69, target: 78, days: 30 }
      : null;
  if (spec) {
    const id = uuidFrom(p.id, "goal", 0);
    const mine = tasks.filter((t) => t.goal_id === id);
    goals.push({
      id,
      project_id: p.id,
      title: spec.title,
      kind: "topic_authority",
      target: { metric: "visibility_score", target_value: spec.target, prompt_cluster_id: uuidFrom(p.id, "cluster", spec.cluster) },
      baseline: { value: spec.base, cells: 120, at: new Date(Date.now() - 20 * DAY).toISOString() },
      current: { value: spec.now, cells: 120, at: new Date().toISOString() },
      progress_pct: Math.round(((spec.now - spec.base) / (spec.target - spec.base)) * 10000) / 100,
      sample_state: "sufficient",
      status: "active",
      target_date: new Date(Date.now() + spec.days * DAY).toISOString().slice(0, 10),
      achieved_at: null,
      tasks_done: mine.filter((t) => t.status === "done").length,
      tasks_total: mine.length,
      created_at: new Date(Date.now() - 20 * DAY).toISOString(),
    });
  }
  p.goals = goals;
  return goals;
}

/** Open tasks in the wire shape of the cross-project queue (contract ActionItem). */
/**
 * `primary_action.target` carries the contract's meaning per kind (actionItemPrimaryActionSchema):
 * open_playbook -> playbook slug, diagnose -> displacements.id, copy_patch -> aux_findings.id,
 * open_task -> tasks.id. When the evidence row a kind points at does not exist, the action falls
 * back to open_task rather than naming an id that resolves to nothing.
 */
export function toActionItem(p: DemoProject, t: Task, plan: Tier): ActionItem {
  const displacement = t.source.type === "displacement" ? displacementsOf(p, plan, true)[0] : undefined;
  const finding = t.patch || t.rule_code === "AUX-R-001" ? findingsOf(p).find((f) => f.rule_code === t.rule_code) : undefined;
  const primary: ActionItem["primary_action"] = t.playbook_slug
    ? { kind: "open_playbook", target: `seed-${t.playbook_slug.replace(/\./g, "-")}` }
    : displacement
      ? { kind: "diagnose", target: displacement.event_id }
      : finding
        ? { kind: "copy_patch", target: finding.finding_id }
        : { kind: "open_task", target: t.task_id };
  const source: ActionItem["source"] = (t.rule_code ?? "").startsWith("AUX") ? "aux" : t.source.type === "displacement" ? "displacement" : t.playbook_slug ? "source" : "content";
  return {
    id: t.task_id,
    short_ref: t.short_ref,
    project_id: p.id,
    project_name: p.name,
    project_slug: p.slug,
    code: t.rule_code,
    title: t.title,
    severity: t.severity,
    source,
    kind: t.kind,
    impact: t.impact_score,
    effort: t.effort ? (t.effort.toLowerCase() as NonNullable<ActionItem["effort"]>) : null,
    primary_action: primary,
    created_at: t.created_at,
    // The demo queue never collapses across projects: every row stands for its own project only.
    project_count: 1,
    projects: [{ id: p.id, name: p.name, slug: p.slug }],
  };
}
