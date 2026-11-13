/**
 * DEMO ONLY. The command bar's three endpoints (api-specification §10): the bounded entity index, the parse, and the separate execute.
 * The parse reads the same grammar the client uses and writes nothing; execute needs the single-use parse id (bound to workspace and
 * user, 10 minutes) and runs a deep scan or a task through the demo's own routes, so the demo's guards (price, wallet) are the ones that answer.
 */
import type { CommandExecuted, CommandParse } from "@/lib/api/contract";
import { cleanInput, matchIntents, type Match } from "@/lib/command/grammar";
import type { CommandIntent } from "@/lib/command/intents";
import { demoFetch } from "../backend";
import { json, problem, workspaceOf, type Ctx, type Route } from "../http";
import { planValue } from "../plans";
import { promptsOf } from "../prompts";
import { state } from "../state";

const LIMIT = 200;
const NAME_MAX = 120;
const TTL_MS = 10 * 60_000;

type Handling = "execute" | "open_screen" | "client";
const SPEC: Record<CommandIntent, { label: string; handling: Handling; perm: string | null; mutating: boolean; screen?: NonNullable<CommandExecuted["target"]>["screen"]; prefill?: Record<string, string> }> = {
  filter_find: { label: "Filter and find", handling: "client", perm: "project:read", mutating: false },
  compare: { label: "Compare", handling: "client", perm: "project:read", mutating: false },
  navigate: { label: "Go to", handling: "client", perm: null, mutating: false },
  run_visibility_scan: { label: "Run a visibility scan", handling: "open_screen", perm: "lookup:execute", mutating: true, screen: "tools.visibility_scan", prefill: { project: "project_name" } },
  run_prompt_research: { label: "Run prompt research", handling: "open_screen", perm: "prompt:write", mutating: true, screen: "tools.prompt_research", prefill: { project: "project_name" } },
  run_competitor_finder: { label: "Run the competitor finder", handling: "open_screen", perm: "lookup:execute", mutating: true, screen: "tools.competitor_finder", prefill: { project: "project_name" } },
  run_aux_audit: { label: "Run an AUX audit", handling: "open_screen", perm: "aux:trigger", mutating: true, screen: "tools.aux_audit", prefill: { project: "project_name" } },
  run_deep_scan: { label: "Run a deep scan", handling: "execute", perm: "tracking:trigger", mutating: true },
  create_project: { label: "Create a project", handling: "open_screen", perm: "project:create", mutating: true, screen: "projects.new", prefill: { name: "name" } },
  create_task: { label: "Create a task", handling: "execute", perm: "task:create", mutating: true },
  show_tasks: { label: "Show tasks", handling: "client", perm: "task:read", mutating: false },
  build_report: { label: "Build a report", handling: "open_screen", perm: "export:data", mutating: true, screen: "reports.new", prefill: { project: "project_name" } },
  explain_metric: { label: "Explain a metric", handling: "client", perm: null, mutating: false },
  invite_member: { label: "Invite a member", handling: "open_screen", perm: "member:invite", mutating: true, screen: "members.invite", prefill: { email: "email", role: "role" } },
};

interface ParseRecord {
  workspaceId: string;
  userId: string;
  actionId: string;
  intent: CommandIntent;
  projectId: string | null;
  projectName: string | null;
  slots: Record<string, string>;
  expires: number;
}
const records = new Map<string, ParseRecord>();

const SUGGESTIONS = ["show tasks", "run deep scan on acme", "create a project called acme"];
const projectsOf = (ctx: Ctx) => [...state().projects.values()].filter((p) => p.workspaceId === ctx.workspaceId);

function roleOf(ctx: Ctx) {
  return workspaceOf(ctx)?.members.find((m) => m.userId === ctx.userId)?.role ?? null;
}

export const commandRoutes: Route[] = [
  [
    "GET",
    /^\/v1\/command\/entities$/,
    (ctx) => {
      const projects = projectsOf(ctx);
      const cut = (rows: { kind: "project" | "competitor" | "prompt" | "tool_run"; id: string; name: string; project_id: string | null }[]) => rows.slice(0, LIMIT).map((r) => ({ ...r, name: r.name.slice(0, NAME_MAX) }));
      const rows = {
        project: projects.map((p) => ({ kind: "project" as const, id: p.id, name: p.name, project_id: null })),
        competitor: projects.flatMap((p) => p.competitors.map((c, i) => ({ kind: "competitor" as const, id: `${p.id.slice(0, 24)}${String(i).padStart(12, "0")}`, name: c.name, project_id: p.id }))),
        prompt: projects.flatMap((p) => promptsOf(p).map((x) => ({ kind: "prompt" as const, id: x.id, name: x.text, project_id: p.id }))),
        tool_run: (state().toolRuns.get(ctx.workspaceId ?? "") ?? []).map((t) => ({ kind: "tool_run" as const, id: t.tool_run_id, name: t.title, project_id: null })),
      };
      return json({
        entities: [...cut(rows.project), ...cut(rows.competitor), ...cut(rows.prompt), ...cut(rows.tool_run)],
        limit_per_kind: LIMIT,
        truncated: { project: rows.project.length > LIMIT, competitor: rows.competitor.length > LIMIT, prompt: rows.prompt.length > LIMIT, tool_run: rows.tool_run.length > LIMIT },
      });
    },
  ],
  [
    "POST",
    /^\/v1\/command\/parse$/,
    (ctx) => {
      const query = (ctx.body as { query?: unknown } | null)?.query;
      if (typeof query !== "string" || !query.trim()) return problem(400, "validation_failed", "Type something to parse.", { issues: [{ path: ["query"], message: "Required" }] });
      const nlpKey = `${ctx.workspaceId}|${new Date().toISOString().slice(0, 10)}`;
      state().dailyNlpParses.set(nlpKey, (state().dailyNlpParses.get(nlpKey) ?? 0) + 1);
      const matches = matchIntents(cleanInput(query));
      const top = matches[0];
      const tied = top ? matches.filter((m: Match) => m.confidence === top.confidence) : [];
      const base = { parse_id: crypto.randomUUID(), cost: { credits: 0 as const }, cached: false, entities: [] as CommandParse["entities"] };
      if (!top || tied.length !== 1) {
        const body: CommandParse = { ...base, resolved_by: null, intent: "unresolved", confidence: 0, slots: {}, candidates: tied.length > 1 ? tied.map((m: Match) => ({ intent: m.intent, confidence: m.confidence, slots: m.slots })) : [], suggestions: tied.length > 1 ? [] : [...SUGGESTIONS], actions: [] };
        return json(body);
      }
      const spec = SPEC[top.intent];
      const ws = workspaceOf(ctx)!;
      const wanted = top.slots["project"]?.toLowerCase();
      const bound = wanted === undefined ? null : (projectsOf(ctx).find((p) => p.name.toLowerCase() === wanted || p.slug === wanted) ?? null);
      const role = roleOf(ctx);
      const forbidden = spec.perm !== null && spec.mutating && role === "viewer" ? `forbidden:${spec.perm}` : null;
      const price = top.intent === "run_deep_scan" ? planValue(ws.plan, "deep_scan.credits") : null;
      const disabled = forbidden ?? (top.intent === "run_deep_scan" && typeof price !== "number" ? "feature_not_in_plan:deep_scan.credits" : null);
      const actionId = top.intent;
      records.set(base.parse_id, { workspaceId: ws.id, userId: ctx.userId ?? "", actionId, intent: top.intent, projectId: bound?.id ?? null, projectName: bound?.name ?? null, slots: top.slots, expires: Date.now() + TTL_MS });
      const body: CommandParse = {
        ...base,
        resolved_by: "grammar",
        intent: top.intent,
        confidence: top.confidence,
        slots: top.slots,
        candidates: [],
        suggestions: [],
        entities: bound ? [{ slot: "project", kind: "project", id: bound.id, name: bound.name }] : [],
        actions: [{ action_id: actionId, kind: top.intent, label: spec.label, is_mutating: spec.mutating, requires_confirmation: spec.mutating, required_permission: spec.perm, handling: spec.handling, disabled_reason: disabled, credit_estimate: typeof price === "number" ? { credits: price } : null }],
      };
      return json(body);
    },
  ],
  [
    "POST",
    /^\/v1\/command\/execute$/,
    async (ctx) => {
      const b = ctx.body as { parse_id?: string; action_id?: string; project_id?: string };
      const rec = b.parse_id ? records.get(b.parse_id) : undefined;
      if (!ctx.req.headers.get("idempotency-key")) return problem(400, "validation_failed", "Idempotency-Key is required.");
      if (!rec || rec.workspaceId !== ctx.workspaceId || rec.userId !== ctx.userId || rec.expires < Date.now()) return problem(409, "conflict", "this parse id is unknown, expired or already used; parse again");
      if (rec.actionId !== b.action_id) return problem(400, "validation_failed", "action_id is not the action this parse offered", { issues: [{ path: ["action_id"], message: "does not match the parse" }] });
      const spec = SPEC[rec.intent];
      if (spec.handling === "client") return problem(400, "validation_failed", "this action has no server-side execution");
      if (spec.perm !== null && spec.mutating && roleOf(ctx) === "viewer") return problem(403, "forbidden", `Your role does not include ${spec.perm}.`);
      const projectId = rec.projectId ?? b.project_id ?? null;
      const done = (data: CommandExecuted) => {
        records.delete(b.parse_id!);
        return json(data);
      };
      if (spec.handling === "open_screen") {
        const prefill: Record<string, string> = {};
        for (const [slot, key] of Object.entries(spec.prefill ?? {})) {
          const v = slot === "project" ? (rec.projectName ?? rec.slots[slot]) : rec.slots[slot];
          if (v !== undefined) prefill[key] = v;
        }
        if (projectId) prefill["project_id"] = projectId;
        return done({ outcome: "open_screen", intent: rec.intent, resource: null, target: { screen: spec.screen!, prefill }, credits_charged: 0 });
      }
      if (!projectId) return problem(400, "validation_failed", "this action needs a project", { issues: [{ path: ["project_id"], message: "the parse bound no project; send project_id" }] });
      const inner = (path: string, body: unknown) =>
        demoFetch(new Request(`${ctx.url.origin}${path}`, { method: "POST", headers: ctx.req.headers, body: JSON.stringify(body) }));
      if (rec.intent === "run_deep_scan") {
        const r = await inner(`/v1/projects/${projectId}/runs`, {});
        if (!r.ok) return r;
        const run = ((await r.json()) as { data: { run_id: string } }).data;
        const charged = Number(ctx.req.headers.get("x-nominara-confirmed-credits") ?? 0);
        return done({ outcome: "executed", intent: rec.intent, resource: { type: "run", id: run.run_id }, target: null, credits_charged: charged });
      }
      const r = await inner(`/v1/projects/${projectId}/tasks`, { title: rec.slots["title"] });
      if (!r.ok) return r;
      const task = ((await r.json()) as { data: { task_id: string } }).data;
      return done({ outcome: "executed", intent: rec.intent, resource: { type: "task", id: task.task_id }, target: null, credits_charged: 0 });
    },
  ],
];
