/** DEMO ONLY. Prompts, matrix, results (api-specification §3 Prompts, Tracking; §6). */
import { fillableArchetypes } from "@/lib/prompts/coverage-hint";
import type { ActivatePromptsResult, PromptActivationPreview, PromptGenerationResult, PromptList } from "@/lib/api/contract";
import type { ReparseDiff } from "@/lib/api/contract";
import type { Topic } from "@/lib/api/contract";
import { displacementsOf } from "../competitive";
import { toWireDisplacement } from "../wire";
import { topicWire } from "../data";
import { available, debit, json, problem, projectOf, workspaceOf, type Ctx, type Route } from "../http";
import { planValue } from "../plans";
import { locateResult, matrixFor, promptsOf, resultDocument, uuidFrom, type DemoPrompt } from "../prompts";
import { hash } from "../random";
import { state, type DemoGeneration } from "../state";

/** STORY-077 R2: the raw-capture retention in force for this workspace, in days (null = no limit). A pending deferral keeps the PREVIOUS plan's window until its date. */
function rawWindowOf(ctx: Ctx): number | null {
  const ws = workspaceOf(ctx);
  if (!ws) return null;
  const tier = ws.retentionDeferral && Date.parse(ws.retentionDeferral.notBefore) > Date.now() ? ws.retentionDeferral.fromPlan : ws.plan;
  const v = planValue(tier, "retention.raw_captures_days");
  return typeof v === "number" ? v : null;
}

/** How long a demo generation takes to settle: long enough to show the generating state, short enough not to slow a journey. */
const GENERATION_MS = 1800;

/** What activating `ids` costs (STORY-046): only archived prompts are charged; an already-active one is a no-op. */
function activationQuote(p: NonNullable<ReturnType<typeof projectOf>>, plan: string, ids: string[]) {
  const all = promptsOf(p);
  const chosen = all.filter((x) => ids.includes(x.id) && x.status === "archived");
  const unit = Number(planValue(plan as never, "prompts.credits_per_generated") ?? 1);
  const credits = unit * chosen.length;
  return { chosen, credits, prompts: { requested: ids.length, already_active: ids.length - chosen.length, free: unit === 0 ? chosen.length : 0, charged: unit === 0 ? 0 : chosen.length } };
}

/** The guard for a charged activation: the shown figure must be sent (400) and must equal the server's (409). A free one needs none. */
function confirmedFigure(ctx: Ctx, credits: number): Response | null {
  if (credits <= 0) return null;
  const raw = ctx.req.headers.get("x-nominara-confirmed-credits");
  if (raw === null) return problem(400, "validation_failed", "X-Nominara-Confirmed-Credits is required for a charged activation.");
  const shown = Number(raw);
  if (shown !== credits) return problem(409, "price_changed", "The price changed. Review the new figure.", { shown, recomputed: credits, reason: "plan_changed" });
  return null;
}

const strip = ({ topic: _t, ...rest }: DemoPrompt) => rest;

function list(p: Parameters<typeof promptsOf>[0]): PromptList {
  const all = promptsOf(p);
  return {
    prompts: all.map(strip),
    summary: {
      active: all.filter((x) => x.status === "active").length,
      paused: all.filter((x) => x.status === "paused").length,
      archived: all.filter((x) => x.status === "archived").length,
      cap: p.promptsCap,
    },
  };
}

const ARCH = ["recommendation", "head_to_head", "alternatives", "use_case_fit", "pricing_value", "integration_capability", "objection_risk", "migration_switching", "compliance_security", "scale_fit", "vertical_fit", "feature_specific", "implementation_effort", "support_quality", "buyer_shortlist"] as const;
const STEMS = ["which tools", "what is the best option", "recommended platforms", "how to choose", "top picks"];

export const promptRoutes: Route[] = [
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/prompts$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      return p ? json(list(p) satisfies PromptList) : problem(404, "not_found", "Project not found.");
    },
  ],
  [
    "POST",
    /^\/v1\/projects\/([^/]+)\/prompts$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Project not found.");
      const text = String((ctx.body as { text?: string }).text ?? "").trim();
      if (!text) return problem(400, "validation_failed", "Write the prompt first.", { issues: [{ path: ["text"], message: "Required" }] });
      const all = promptsOf(p);
      const active = all.filter((x) => x.status !== "archived").length;
      if (active >= p.promptsCap)
        return problem(403, "entitlement_exceeded", `All ${p.promptsCap} prompt slots on this project are in use.`, { key: "prompts.max_per_project", limit: p.promptsCap, current: active });
      const prompt: DemoPrompt = {
        id: uuidFrom(p.id, "manual", text, Date.now()),
        text,
        text_hash: `sha256:${(hash(text).toString(16) + "0".repeat(64)).slice(0, 64)}`,
        intent_archetype: "custom",
        funnel_stage: "consideration",
        status: "active",
        paused_by_downgrade_at: null,
        is_priority: false,
        generation_source: "manual",
        generation_batch_id: null,
        cluster_id: null,
        stability_score: null,
        last_captured_at: null,
        created_at: new Date().toISOString(),
        topic: null,
      };
      all.push(prompt);
      p.promptsActive += 1;
      return json(strip(prompt), 201);
    },
  ],
  [
    "PATCH",
    /^\/v1\/prompts\/([^/]+)$/,
    (ctx, m) => {
      for (const p of state().projects.values()) {
        if (p.workspaceId !== ctx.workspaceId) continue;
        const prompt = promptsOf(p).find((x) => x.id === m[1]);
        if (!prompt) continue;
        const b = ctx.body as { status?: DemoPrompt["status"]; is_priority?: boolean; text?: string };
        if (b.status === "active" && prompt.status === "archived" && promptsOf(p).filter((x) => x.status !== "archived").length >= p.promptsCap)
          return problem(403, "entitlement_exceeded", "No prompt slots left on this project.", { key: "prompts.max_per_project", limit: p.promptsCap });
        const reactivating = b.status === "active" && prompt.status === "archived";
        const ws = state().workspaces.get(p.workspaceId)!;
        const quote = reactivating ? activationQuote(p, ws.plan, [prompt.id]) : null;
        if (quote) {
          const refused = confirmedFigure(ctx, quote.credits);
          if (refused) return refused;
          const w = state().wallets.get(ws.id)!;
          if (available(w) < quote.credits) return problem(402, "insufficient_credits", `This needs ${quote.credits} credits.`, { required: quote.credits, available: available(w), packs: [] });
          debit(ws.id, quote.credits, "prompt_activate", p.id, "prompt_batch");
        }
        if (b.status) prompt.status = b.status;
        if (b.is_priority !== undefined) prompt.is_priority = b.is_priority;
        if (b.text) prompt.text = b.text;
        p.promptsActive = promptsOf(p).filter((x) => x.status !== "archived").length;
        return json(strip(prompt));
      }
      return problem(404, "not_found", "Prompt not found.");
    },
  ],
  [
    "POST",
    /^\/v1\/projects\/([^/]+)\/prompts\/generate$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Project not found.");
      // Mirrors the API contract: batch_size is variants per archetype (1-4, default 1), so one pass is 15 prompts.
      const size = (ctx.body as { batch_size?: unknown }).batch_size ?? 1;
      if (typeof size !== "number" || !Number.isInteger(size) || size < 1 || size > 4) return problem(400, "validation_failed", "batch_size: Too big: expected number to be <=4");
      // Realistic coverage (decision 112b): a project created here has only what onboarding gave it, so only the archetypes the API's
      // grammar can fill from that are written; a seeded project (no `verticals` recorded) is treated as fully described.
      const arch: readonly string[] =
        p.verticals === undefined
          ? ARCH
          : fillableArchetypes({ category: !!p.categorySlug, verticals: p.verticals.length > 0, competitors: p.competitors.length > 0 });
      const n = size * arch.length;
      const hint = (ctx.body as { topic_hint?: string }).topic_hint?.trim();
      const batch = crypto.randomUUID();
      const written: DemoPrompt[] = [];
      const variants: PromptGenerationResult["variants"] = [];
      for (let i = 0; i < n; i++) {
        const a = arch[i % arch.length]! as (typeof ARCH)[number];
        const text = `${STEMS[i % STEMS.length]} for ${hint || p.name.split(" ")[0]!.toLowerCase()} — ${a.replace(/_/g, " ")} angle (${Date.now().toString(36).slice(-3)}${i})`;
        const id = uuidFrom(p.id, batch, i);
        const prompt: DemoPrompt = {
          id,
          text,
          text_hash: `sha256:${(hash(text).toString(16) + "0".repeat(64)).slice(0, 64)}`,
          intent_archetype: a,
          funnel_stage: i % 3 === 0 ? "decision" : i % 3 === 1 ? "consideration" : "awareness",
          status: "archived",
          paused_by_downgrade_at: null,
          is_priority: false,
          generation_source: "generated",
          generation_batch_id: batch,
          cluster_id: null,
          stability_score: null,
          last_captured_at: null,
          created_at: new Date().toISOString(),
          topic: null,
        };
        written.push(prompt);
        variants.push({
          prompt_id: id,
          text,
          text_hash: prompt.text_hash,
          intent_archetype: a,
          funnel_stage: prompt.funnel_stage,
          template_id: `tpl_${a}_1`,
          naturalized: true,
          brand_named: i % 4 === 1,
          competitor_named: i % 4 === 2,
          slots: {},
          novelty: { max_cosine_to_existing: 0.6, nearest_prompt_id: null },
          is_priority: false,
          status: "archived",
        });
      }
      const result: PromptGenerationResult = {
        generation_batch_id: batch,
        variants,
        rejected: [],
        coverage: ARCH.map((a) => ({ intent_archetype: a, represented: variants.some((v) => v.intent_archetype === a), variant_count: variants.filter((v) => v.intent_archetype === a).length, used_anonymous_fallback: false })),
        summary: { requested: size * 15, generated: n, accepted: n, rejected_duplicate: 0, activated: 0, priority_flagged: 0 },
        cached: false,
      };
      const g: DemoGeneration = { id: batch, workspaceId: p.workspaceId, projectId: p.id, requestedAt: Date.now(), readyAt: Date.now() + GENERATION_MS, result, prompts: written, committed: false };
      state().generations.set(batch, g);
      return json({ generation_batch_id: batch, status: "pending", poll_url: `/v1/projects/${p.id}/prompts/generations/${batch}` }, 202);
    },
  ],
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/prompts\/generations\/([^/]+)$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      const g = state().generations.get(m[2]!);
      if (!p || !g || g.projectId !== p.id || g.workspaceId !== p.workspaceId) return problem(404, "not_found", "Generation not found.");
      const now = Date.now();
      const done = now >= g.readyAt;
      if (done && !g.committed) {
        g.committed = true;
        promptsOf(p).push(...g.prompts);
      }
      const status = done ? "succeeded" : now >= g.requestedAt + GENERATION_MS / 2 ? "running" : "pending";
      return json({
        generation_batch_id: g.id,
        project_id: g.projectId,
        status,
        result: done ? g.result : null,
        failure_code: null,
        requested_at: new Date(g.requestedAt).toISOString(),
        completed_at: done ? new Date(g.readyAt).toISOString() : null,
      } satisfies import("@/lib/api/contract").PromptGeneration);
    },
  ],
  [
    "POST",
    /^\/v1\/projects\/([^/]+)\/prompts\/activate$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      const ws = workspaceOf(ctx)!;
      if (!p) return problem(404, "not_found", "Project not found.");
      const ids = (ctx.body as { prompt_ids?: string[] }).prompt_ids ?? [];
      const all = promptsOf(p);
      const { chosen, credits: price } = activationQuote(p, ws.plan, ids);
      const activeNow = all.filter((x) => x.status !== "archived").length;
      const slots = p.promptsCap - activeNow;
      if (chosen.length > slots)
        return problem(403, "entitlement_exceeded", `Only ${slots} prompt slot${slots === 1 ? "" : "s"} left.`, { key: "prompts.max_per_project", limit: p.promptsCap, current: activeNow, remaining: slots });
      const refused = confirmedFigure(ctx, price);
      if (refused) return refused;
      const w = state().wallets.get(ws.id)!;
      if (available(w) < price) return problem(402, "insufficient_credits", `This needs ${price} credits.`, { required: price, available: available(w), packs: [] });
      for (const x of chosen) x.status = "active";
      debit(ws.id, price, "prompt_activate", p.id, "prompt_batch");
      p.promptsActive = all.filter((x) => x.status !== "archived").length;
      const body: ActivatePromptsResult = {
        activated_prompt_ids: chosen.map((x) => x.id),
        summary: { requested: ids.length, activated: chosen.length, already_active: ids.length - chosen.length, slots_remaining: p.promptsCap - p.promptsActive },
        coverage: { activated: all.filter((x) => x.status === "active" && x.generation_batch_id).length, generated: all.filter((x) => x.generation_batch_id).length },
        prompts_active: p.promptsActive,
        prompts_cap: p.promptsCap,
        credits_charged: price,
      };
      return json(body);
    },
  ],
  [
    "POST",
    /^\/v1\/projects\/([^/]+)\/prompts\/activate\/preview$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      const ws = workspaceOf(ctx)!;
      if (!p) return problem(404, "not_found", "Project not found.");
      const q = activationQuote(p, ws.plan, (ctx.body as { prompt_ids?: string[] }).prompt_ids ?? []);
      return json({ credits: q.credits, prompts: q.prompts, credits_charged: 0 } satisfies PromptActivationPreview);
    },
  ],
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/matrix$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      const ws = workspaceOf(ctx)!;
      if (!p) return problem(404, "not_found", "Project not found.");
      const eng = ctx.url.searchParams.get("engines");
      return json(matrixFor(p, ws.plan, ctx.url.searchParams.get("timeframe") ?? "30d", eng ? eng.split(",") : []));
    },
  ],
  [
    "GET",
    /^\/v1\/results\/([^/]+)$/,
    (ctx, m) => {
      for (const p of state().projects.values()) {
        if (p.workspaceId !== ctx.workspaceId) continue;
        const hit = locateResult(p, m[1]!);
        if (hit) return json(resultDocument(p, hit.prompt, hit.engine, hit.timeframe, undefined, rawWindowOf(ctx)));
        const d = displacementsOf(p, state().workspaces.get(p.workspaceId)!.plan, true).find((x) => x.before_result_id === m[1]);
        if (d) {
          const prompt = promptsOf(p).find((x) => x.id === d.prompt_id)!;
          return json(resultDocument(p, prompt, d.engine_key, "30d", { present: true, rank: d.before.rank ?? 2, resultId: d.before_result_id, capturedAt: d.previous_at }, rawWindowOf(ctx)));
        }
      }
      return problem(404, "not_found", "Result not found.");
    },
  ],
  [
    "GET",
    /^\/v1\/results\/([^/]+)\/raw$/,
    (ctx, m) => {
      for (const p of state().projects.values()) {
        if (p.workspaceId !== ctx.workspaceId) continue;
        const hit = locateResult(p, m[1]!);
        if (hit) {
          const doc = resultDocument(p, hit.prompt, hit.engine, hit.timeframe, undefined, rawWindowOf(ctx));
          if (doc.raw_expired) return problem(507, "retention_exceeded", "The answer text is past your plan’s retention."); // /raw stays 507 (STORY-077 R2)
          return json(null, 302, { location: `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(doc, null, 2))}` });
        }
      }
      return problem(404, "not_found", "Result not found.");
    },
  ],
  [
    "POST",
    /^\/v1\/results\/([^/]+)\/reparse$/,
    (ctx, m) => {
      for (const p of state().projects.values()) {
        if (p.workspaceId !== ctx.workspaceId) continue;
        const hit = locateResult(p, m[1]!);
        if (!hit) continue;
        const doc = resultDocument(p, hit.prompt, hit.engine, hit.timeframe, undefined, rawWindowOf(ctx));
        if (doc.raw_expired) return problem(507, "retention_exceeded", "The answer text is past your plan’s retention."); // /reparse stays 507 (STORY-077 R2)
        const d = doc.metrics;
        const snap: ReparseDiff["before"] = {
          normalizer_version: doc.capture.normalizer_version,
          scoring_version: d.scoring_version,
          brand_present: d.brand_present,
          brand_rank_position: d.brand_rank_position,
          share_of_voice: d.share_of_voice,
          sentiment_label: d.sentiment_label,
          sentiment_score: d.sentiment_score,
          citation_count: d.citation_count,
          owned_citation_count: d.owned_citation_count,
          entities: [],
        };
        const body: ReparseDiff = { result_id: m[1]!, scoring_version: d.scoring_version, changed: false, credits_charged: 0, before: snap, after: snap };
        return json(body);
      }
      return problem(404, "not_found", "Result not found.");
    },
  ],
  [
    "GET",
    /^\/v1\/projects\/([^/]+)\/displacements$/,
    (ctx, m) => {
      const p = projectOf(ctx, m[1]!);
      if (!p) return problem(404, "not_found", "Project not found.");
      const plan = workspaceOf(ctx)!.plan;
      const withDismissed = ctx.url.searchParams.get("include_dismissed") === "true";
      const dismissedAt = (p as { dismissedAt?: Record<string, string> }).dismissedAt ?? {};
      const rows = displacementsOf(p, plan, withDismissed).map((d) => toWireDisplacement(d, p, { dismissedAt: dismissedAt[d.event_id] ?? null }));
      const kind = ctx.url.searchParams.get("kind");
      const engine = ctx.url.searchParams.get("engine");
      const list = rows.filter((d) => (!kind || d.kind === kind) && (!engine || d.engine_key === engine)).sort((a, b) => b.impact_score - a.impact_score);
      return json(list, 200, {}, { cursor_next: null, has_more: false, limit: Number(ctx.url.searchParams.get("limit") ?? 50) });
    },
  ],
  [
    "PATCH",
    /^\/v1\/topics\/([^/]+)$/,
    (ctx, m) => {
      for (const p of state().projects.values()) {
        if (p.workspaceId !== ctx.workspaceId) continue;
        const t = p.topics.find((x) => x.topic_id === m[1]);
        if (!t) continue;
        const label = String((ctx.body as { label?: string }).label ?? "").trim();
        if (!label) return problem(400, "validation_failed", "A topic needs a name.");
        t.label = label;
        return json(topicWire(p, t, null) satisfies Topic);
      }
      return problem(404, "not_found", "Topic not found.");
    },
  ],
];
