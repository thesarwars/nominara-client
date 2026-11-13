/** DEMO ONLY. STORY-031 AC11 — GET /v1/engines/status: every engine active with a closed breaker (the demo has no vendor outages). */
import type { EngineStatus, ProjectEngines, ProjectEnginesRead } from "@/lib/api/contract";
import { ENGINE_KEYS, ENGINE_LABEL, type EngineKey } from "@/lib/engines";
import { json, jsonPage, problem, projectOf, workspaceOf, type Route } from "../http";
import { PLAN_ENGINES } from "../plans";

/** Per-project overrides, in memory (the real route keeps overrides only; an engine with none shows the defaults: enabled, weight 1, one sample). */
const overrides = new Map<string, Map<string, { enabled: boolean; weight: number; sample_count: number }>>();

export const engineRoutes: Route[] = [
  [
    "GET",
    /^\/v1\/engines\/status$/,
    () => {
      const body: EngineStatus = {
        engines: ENGINE_KEYS.map((engine_key) => ({
          engine_key,
          status: "active",
          circuit_state: "closed",
          unavailable_since: null,
          window_minutes: 60,
          attempts: 0,
          successes: 0,
          blocks: 0,
          timeouts: 0,
          rate_limited: 0,
          p50_latency_ms: null,
          p95_latency_ms: null,
        })),
        generated_at: new Date().toISOString(),
      };
      return json(body, 200, { "cache-control": "private, max-age=30" });
    },
  ],
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/engine-health$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Project not found.");
      const mine = overrides.get(p.id);
      // The demo has no vendor outages (see /v1/engines/status): every engine the project has enabled is healthy.
      // A cursor-envelope list sorted by key, as the API pages it.
      const keys = PLAN_ENGINES[workspaceOf(ctx)!.plan].filter((k) => mine?.get(k)?.enabled !== false).sort();
      return jsonPage(keys.map((engine_key) => ({ engine_key, state: "healthy" as const, since: null })), ctx.url);
    },
  ],
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/engines$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Project not found.");
      const mine = overrides.get(p.id) ?? new Map<string, { enabled: boolean; weight: number; sample_count: number }>();
      const body: ProjectEnginesRead = {
        project_id: p.id,
        overrides: [...mine].map(([engine_key, o]) => ({ engine_key, ...o })),
        engines: ENGINE_KEYS.map((k) => ({ engine_key: k, display_name: ENGINE_LABEL[k as EngineKey], ...(mine.get(k) ?? { enabled: true, weight: 1, sample_count: 1 }) })),
      };
      return json(body);
    },
  ],
  [
    "PUT",
    /^\/v1\/projects\/([^/]+)\/engines$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Project not found.");
      const list = (ctx.body as { engines?: { engine_key: string; enabled?: boolean; weight?: number; sample_count?: number }[] } | undefined)?.engines;
      if (!Array.isArray(list) || list.length === 0) return problem(400, "validation_failed", "Name at least one engine.");
      const mine = overrides.get(p.id) ?? new Map();
      for (const e of list) {
        if (!(ENGINE_KEYS as readonly string[]).includes(e.engine_key)) return problem(400, "unsupported_engine", `${e.engine_key} is not an engine Nominara tracks.`);
        if (e.enabled === undefined && e.weight === undefined && e.sample_count === undefined) return problem(400, "validation_failed", "Each entry must change something.");
        if (e.weight !== undefined && !(e.weight > 0 && e.weight <= 5)) return problem(400, "validation_failed", "Weight must be above 0 and at most 5.");
        if (e.sample_count !== undefined && !(Number.isInteger(e.sample_count) && e.sample_count >= 1 && e.sample_count <= 5)) return problem(400, "validation_failed", "Samples must be a whole number from 1 to 5.");
        const cur = mine.get(e.engine_key) ?? { enabled: true, weight: 1, sample_count: 1 };
        mine.set(e.engine_key, { enabled: e.enabled ?? cur.enabled, weight: e.weight ?? cur.weight, sample_count: e.sample_count ?? cur.sample_count });
      }
      overrides.set(p.id, mine);
      const body: ProjectEngines = {
        project_id: p.id,
        engines: ENGINE_KEYS.map((k) => ({ engine_key: k, display_name: ENGINE_LABEL[k as EngineKey], ...(mine.get(k) ?? { enabled: true, weight: 1, sample_count: 1 }) })),
      };
      return json(body);
    },
  ],
];
