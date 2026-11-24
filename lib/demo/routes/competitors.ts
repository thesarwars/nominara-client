/** DEMO ONLY. Competitive panel, tracking, displacement actions (page-inventory §7). */
import type { Milestone } from "@/lib/api/contract";
import type { Task } from "@/lib/api/pending";
import { competitorPanel, displacementsOf } from "../competitive";
import { json, problem, projectOf, topicsRefusal, workspaceOf, type Route } from "../http";
import { planValue } from "../plans";
import { uuidFrom } from "../prompts";
import { state, type DemoProject } from "../state";
import { tasksOf } from "../tasks";

type Extra = DemoProject & { extraMilestones?: Milestone[]; dismissedDisplacements?: string[]; dismissedAt?: Record<string, string>; recoveryPlans?: string[] };

function milestone(p: Extra, kind: string, title: string) {
  (p.extraMilestones ??= []).push({
    milestone_id: crypto.randomUUID(),
    occurred_at: new Date().toISOString(),
    kind,
    title,
    detail: "Changes the share-of-voice denominator — a configuration change, not performance.",
    severity: "info",
    source: null,
    affected_engines: [],
    measured_impact: null,
    visible_in_portal: true,
  });
}

function findDisplacement(ws: string | null, id: string, includeDismissed = false) {
  for (const p of state().projects.values()) {
    if (p.workspaceId !== ws) continue;
    const plan = state().workspaces.get(p.workspaceId)!.plan;
    const d = displacementsOf(p, plan, includeDismissed).find((x) => x.event_id === id);
    if (d) return { p: p as Extra, d };
  }
  return null;
}

export const competitorRoutes: Route[] = [
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/competitors\/panel$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      // STORY-090 AC8: `topics` is judged as the scorecards judge it (an unknown or foreign id is a 400, never a smaller selection).
      const refused = p ? topicsRefusal(ctx.url, p) : null;
      if (refused) return refused;
      return p ? json(competitorPanel(p, workspaceOf(ctx)!.plan, (["7d", "30d", "90d"].includes(ctx.url.searchParams.get("timeframe") ?? "") ? ctx.url.searchParams.get("timeframe") : "30d") as "7d" | "30d" | "90d", workspaceOf(ctx)!.timezone)) : problem(404, "not_found", "Project not found.");
    },
  ],
  [
    "POST",
    /^\/v1\/projects\/([^/]+)\/competitors$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!) as Extra | null;
      if (!p) return problem(404, "not_found", "Project not found.");
      const cap = Number(planValue(workspaceOf(ctx)!.plan, "competitors.max_per_project") ?? 0);
      if (p.competitors.length >= cap) return problem(403, "entitlement_exceeded", `This project already tracks ${cap} competitors.`, { key: "competitors.max_per_project", limit: cap, current: p.competitors.length });
      const name = String((ctx.body as { name?: string }).name ?? "").trim();
      if (!name) return problem(400, "validation_failed", "Name the competitor.");
      // As the API (CompetitorTrackingService): one already tracked is a 409, not a second row.
      if (p.competitors.some((c) => c.name.toLowerCase() === name.toLowerCase())) return problem(409, "conflict", "this competitor is already tracked");
      p.competitors.push({ name, base: 55, drift: 0.01 });
      milestone(p, "competitor_added", `Started tracking ${name}`);
      // Backfilled from stored mention facts: no capture, 0 credits (FR-CO-02a).
      return json({ entity_id: uuidFrom("comp", name), name, backfilled_days: 90, credits_charged: 0 }, 201);
    },
  ],
  [
    "DELETE",
    /^\/v1\/projects\/([^/]+)\/competitors\/([^/]+)$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!) as Extra | null;
      if (!p) return problem(404, "not_found", "Project not found.");
      const i = p.competitors.findIndex((c) => uuidFrom("comp", c.name) === m[2]);
      if (i < 0) return problem(404, "not_found", "Competitor not found.");
      const [gone] = p.competitors.splice(i, 1);
      milestone(p, "competitor_added", `Stopped tracking ${gone!.name}`);
      return json(null);
    },
  ],
  [
    "POST",
    /^\/v1\/displacements\/([^/]+)\/recovery-plan$/,
    (ctx, m) => {
      const hit = findDisplacement(ctx.workspaceId, m[1]!);
      if (!hit) return problem(404, "not_found", "Displacement not found.");
      const { p, d } = hit;
      if ((p.recoveryPlans ??= []).includes(d.event_id)) return problem(409, "conflict", "A recovery plan already exists for this loss.");
      p.recoveryPlans.push(d.event_id);
      const titles = [
        ...d.citation_gap.map((g) => `Get cited on ${g.url.split("/")[0]} — ${g.note}`),
        ...d.concept_gap.slice(0, 1).map((c) => `Cover “${c.phrase}” on ${c.absent_from}`),
      ].slice(0, d.recovery_task_count);
      const list = tasksOf(p);
      const created: Task[] = titles.map((title, i) => ({
        task_id: uuidFrom(d.event_id, "recovery", i),
        project_id: p.id,
        short_ref: `${p.name.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase()}-${300 + list.length + i}`,
        title,
        status: "todo",
        severity: i === 0 ? "high" : "medium",
        kind: title.startsWith("Cover") ? "content" : "authority",
        impact_score: d.impact_score - i * 6,
        effort: "M",
        rule_code: "TG-DISPLACEMENT-RECOVER",
        source: { type: "displacement", label: `Displacement on ${d.engine_key}`, href: `/p/${p.slug}/competitors?displacement=${d.event_id}` },
        affects_engines: [d.engine_key],
        assignee: null,
        goal_id: null,
        due_date: null,
        created_at: new Date().toISOString(),
        completed_at: null,
        review: null,
        measured: null,
        dismissed: null,
        patch: null,
        playbook_slug: title.startsWith("Get cited") ? title.split(" ")[3]! : null,
        seeding: title.startsWith("Get cited"),
      }));
      list.push(...created);
      return json(created, 201);
    },
  ],
  [
    "POST",
    /^\/v1\/displacements\/([^/]+)\/dismiss$/,
    (ctx, m) => {
      const hit = findDisplacement(ctx.workspaceId, m[1]!);
      if (!hit) return problem(404, "not_found", "Displacement not found.");
      const at = new Date().toISOString();
      (hit.p.dismissedDisplacements ??= []).push(hit.d.event_id);
      (hit.p.dismissedAt ??= {})[hit.d.event_id] = at;
      return json({ id: hit.d.event_id, dismissed_at: at });
    },
  ],
  [
    "POST",
    /^\/v1\/displacements\/([^/]+)\/restore$/,
    (ctx, m) => {
      const hit = findDisplacement(ctx.workspaceId, m[1]!, true);
      if (!hit) return problem(404, "not_found", "Displacement not found.");
      const id = hit.d.event_id;
      hit.p.dismissedDisplacements = (hit.p.dismissedDisplacements ?? []).filter((x) => x !== id);
      delete (hit.p.dismissedAt ??= {})[id];
      return json({ id, dismissed_at: null });
    },
  ],
];
