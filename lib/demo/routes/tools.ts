/** DEMO ONLY. The Tools resource family (api-specification §3 Tools, §9 SSE contract). */
import type { ScanEngineResult, ToolResult, ToolRunDetail } from "@/lib/api/pending";
import { available, debit, json, jsonPage, ledger, problem, walletHeaders, workspaceOf, type Ctx, type Route } from "../http";
import { engineLabel } from "@/lib/engines";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { CREDIT_PACKS, planValue } from "../plans";
import { PLAN_NAME } from "@/lib/plans/snapshot";
import { CONSEQUENCE } from "@/lib/tools/schema";
import { state, type DemoWorkspace } from "../state";
import { FINDER_SCOPE_STATEMENT, PR, PR_DID_NOT_CHECK, startSettling, aggregate, SCAN_SAMPLE_STATEMENT, wireCompleted, wireEngine, auxToolResult, contractDetail, contractItem, detailOf, discover, findCompetitors, notesFor, prefillFor, price, research, scanEngine, store, toolEngines } from "../tools";

/** The plan's page cap the API enforces (src/lib/aux/page-selection.ts: provisional, the same on every plan). */
const AUX_PAGE_CAP = 25;
const enc = new TextEncoder();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const today = () => new Date().toISOString().slice(0, 10);

/** Daily cap first (abuse control, independent of balance), then the wallet (plans-and-entitlements §6). */
function guard(ctx: Ctx, ws: DemoWorkspace, credits: number, captureBacked: boolean): Response | null {
  const shown = Number(ctx.req.headers.get("x-nominara-confirmed-credits"));
  if (credits > 0 && shown !== credits) return problem(409, "price_changed", "The price changed. Review the new figure.", { shown, recomputed: credits, reason: "input_changed" });
  const cap = planValue(ws.plan, "credits.lookups_per_day_max");
  const key = `${ws.id}|${today()}`;
  if (captureBacked && typeof cap === "number" && (state().dailyLookups.get(key) ?? 0) >= cap) {
    const t = new Date();
    return problem(429, "daily_limit_reached", `You've used all ${cap} scans for today. Resets at midnight UTC.`, { action_code: "lookup", used: cap, limit: cap, resets_at: new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() + 1)).toISOString(), note: "Buying credits does not lift the daily cap." });
  }
  const w = state().wallets.get(ws.id)!;
  if (available(w) < credits) return problem(402, "insufficient_credits", `This needs ${credits} credits. Your wallet has ${available(w)} available.`, { required: credits, available: available(w), packs: CREDIT_PACKS }, { kind: "purchase_credits", url: "/settings/billing" });
  if (captureBacked && typeof cap === "number") state().dailyLookups.set(key, (state().dailyLookups.get(key) ?? 0) + 1);
  return null;
}

function sse(run: (send: (event: string, data: unknown) => void) => Promise<void>, headers: Record<string, string>): Response {
  const stream = new ReadableStream({
    async start(controller) {
      await run((event, data) => controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)));
      controller.close();
    },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform", ...headers } });
}

/** Reserve → stream → commit; a run that captured nothing releases the hold and is not charged. */
function streamed(ws: DemoWorkspace, credits: number, action: string, emit: (send: (e: string, d: unknown) => void, id: string) => Promise<{ captured: boolean; storeFailed?: boolean; detail: () => ToolRunDetail; final: Record<string, unknown> }>, engines: string[]) {
  const w = state().wallets.get(ws.id)!;
  w.reserved += credits;
  ledger(ws.id, { entry_type: "reserve", action_code: action, credits: -credits, reference_type: "tool_run" });
  const id = crypto.randomUUID();
  return sse(async (send) => {
    send("scan.accepted", { tool_run_id: id, engines, credits: { reserved: credits, rate: "flat", available_after: available(w) }, one_sample_per_engine: true, sample_statement: SCAN_SAMPLE_STATEMENT });
    const r = await emit(send, id);
    w.reserved -= credits;
    if (r.captured) debit(ws.id, credits, action, null, "tool_run");
    else ledger(ws.id, { entry_type: "release", action_code: action, credits, reference_type: "tool_run", reason: "nothing_captured" });
    const d = r.captured || r.storeFailed ? r.detail() : null;
    // A scan's terminal event carries its own `credits` block (the wire shape); the prompt-research run keeps the flat `charged`.
    send("scan.completed", { tool_run_id: d?.tool_run_id ?? id, ...r.final, ...("credits" in r.final ? {} : { charged: r.captured ? credits : 0 }) });
  }, walletHeaders(ws.id));
}

/** nominara-api src/lib/tools/tool-catalog.ts PRICING + MODES: the catalog is a pure function of the plan, so the demo derives it from the same snapshot. */
function catalogFor(ws: DemoWorkspace) {
  const unlocker = (["free", "starter", "growth", "business", "enterprise"] as const).find((t) => planValue(t, "aux.scheduled_audits") !== false && planValue(t, "aux.scheduled_audits") !== "none");
  const fullOn = planValue(ws.plan, "aux.scheduled_audits") !== false && planValue(ws.plan, "aux.scheduled_audits") !== "none";
  const gate = fullOn ? { enabled: true, unlocked_by_plan: null } : { enabled: false, unlocked_by_plan: unlocker ? { key: unlocker, display_name: PLAN_NAME[unlocker] } : null };
  const open = { enabled: true, unlocked_by_plan: null };
  const tool = (tool_key: string, rate: string, credits: number | null, modes: unknown[] = []) => ({ tool_key, pricing: { rate, credits }, ...open, modes });
  return [
    tool("visibility_scan", "flat", price.scan()),
    tool("prompt_research", "per_unit", null),
    tool("competitor_finder", "flat", price.finder()),
    tool("aux_audit", "per_page_band", null, [
      { mode: "site_files", credits: 0, ...open },
      { mode: "full", credits: null, ...gate },
    ]),
    tool("schema_builder", "free", 0),
    tool("compare_runs", "free", 0),
  ];
}

export const toolRoutes: Route[] = [
  [
    "GET",
    /^\/v1\/tools$/,
    (ctx) => {
      const ws = workspaceOf(ctx)!;
      const t = new Date();
      const cap = planValue(ws.plan, "credits.lookups_per_day_max");
      const daily_lookups = { used: state().dailyLookups.get(`${ws.id}|${t.toISOString().slice(0, 10)}`) ?? 0, cap: typeof cap === "number" ? cap : null };
      const daily_resets_at = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() + 1)).toISOString();
      return json({ tools: catalogFor(ws), daily_lookups, daily_resets_at }, 200, walletHeaders(ws.id));
    },
  ],
  [
    "GET",
    /^\/v1\/tools\/visibility-scan\/estimate$/,
    (ctx) => {
      const ws = workspaceOf(ctx)!;
      const credits = price.scan();
      const have = available(state().wallets.get(ws.id)!);
      return json({
        tool_key: "visibility_scan",
        credits,
        rate: "flat",
        engines: toolEngines(ws.plan).map((e) => ({ engine_key: e, display_name: engineLabel(e) })),
        engines_selectable: false,
        sample_statement: SCAN_SAMPLE_STATEMENT,
        wallet: { available: have, available_after: have - credits, shortfall: Math.max(0, credits - have) },
        consumes: { project_slots: 0, prompt_slots: 0, scheduled_envelope: false },
      });
    },
  ],
  [
    "POST",
    /^\/v1\/tools\/visibility-scan$/,
    (ctx) => {
      const ws = workspaceOf(ctx)!;
      const b = ctx.body as { brand_name?: string; brand_url?: string | null; query_text?: string; competitors?: string[] };
      if (!b.brand_name?.trim() || !b.query_text?.trim()) return problem(400, "validation_failed", "Enter a brand and a question.");
      const brand = b.brand_name.trim();
      const query = b.query_text.trim();
      const url = b.brand_url?.trim() || null;
      const credits = price.scan();
      const blocked = guard(ctx, ws, credits, true);
      if (blocked) return blocked;
      const engines = toolEngines(ws.plan);
      const variant = (state().toolRuns.get(ws.id) ?? []).filter((r) => r.input_key === `${brand}|${query}`.toLowerCase()).length;
      return streamed(
        ws,
        credits,
        "visibility_scan",
        async (send, id) => {
          const t0 = Date.now();
          const rows: ScanEngineResult[] = engines.map((e) => scanEngine(brand, url, query, e, variant));
          // Only answered engines stream; a failed one is named in the terminal event's `engine_failures`, as the API does.
          for (const row of [...rows].filter((x) => x.status === "ok").sort((a, c) => (a.latency_ms ?? 9e9) - (c.latency_ms ?? 9e9))) {
            await sleep(row.cache_layer === "l1" ? 150 : 700);
            send("scan.engine_result", wireEngine(row));
          }
          const agg = aggregate(rows);
          const prefill = prefillFor(brand, url, [query], query);
          // The engines answer in parallel: the run lasts as long as the slowest one.
          const duration = Math.max(0, ...rows.map((x) => x.latency_ms ?? 0)) || Date.now() - t0;
          const result: ToolResult = { tool_key: "visibility_scan", brand, url, query, engines: rows, aggregate: agg, duration_ms: duration, prefill };
          const captured = agg.engines_succeeded.length > 0;
          return {
            captured,
            storeFailed: true,
            detail: () => store(ws, { tool_key: "visibility_scan", title: `Visibility Scan — ${brand} · “${query}”`, status: !captured ? "failed" : agg.engines_failed.length ? "partial" : "completed", credits_charged: captured ? credits : 0, brand, input_key: `${brand}|${query}`.toLowerCase() }, { engines, notes: notesFor(result), result }, id),
            final: wireCompleted(id, rows, agg, duration, credits, prefill),
          };
        },
        engines,
      );
    },
  ],
  [
    "GET",
    /^\/v1\/tools\/prompt-research\/estimate$/,
    (ctx) => {
      const ws = workspaceOf(ctx)!;
      const mode = ctx.url.searchParams.get("mode");
      const count = Number(ctx.url.searchParams.get("prompt_count"));
      if ((mode !== "keep" && mode !== "run") || !Number.isInteger(count) || count < 0 || count > PR.discover) return problem(400, "validation_failed", "Ask about keep or run, with a prompt count from 0 to 15.");
      const engines = mode === "run" ? toolEngines(ws.plan) : [];
      const perUnit = mode === "run" ? price.answer() : price.keep(ws.plan);
      const units = mode === "run" ? count * engines.length : count;
      const total = units * perUnit;
      const max = mode === "run" ? PR.maxRun : PR.maxKeep;
      const have = available(state().wallets.get(ws.id)!);
      return json({
        mode,
        prompt_count: count,
        max_prompts: max,
        within_cap: count <= max,
        engines: engines.map((e) => ({ engine_key: e, display_name: engineLabel(e) })),
        unit: mode === "run" ? "answer" : "prompt_kept",
        credits_per_unit: perUnit,
        units,
        total_credits: total,
        wallet: { available: have, available_after: have - total, shortfall: Math.max(0, total - have) },
        not_tracked: true,
        not_tracked_note: METRIC_COPY.tools_not_tracked,
      });
    },
  ],
  [
    "POST",
    /^\/v1\/tools\/prompt-research\/discover$/,
    (ctx) => {
      const b = ctx.body as { topic?: string; brand_name?: string };
      const topic = b.topic?.trim();
      const brand = b.brand_name?.trim();
      if (!topic && !brand) return problem(400, "validation_failed", "Enter a brand or a topic.");
      const candidates = discover(topic || brand!, brand || null);
      return json({
        candidates,
        requested: PR.discover,
        generated: candidates.length,
        credits_charged: 0,
        keep: { credits_per_prompt: price.keep(workspaceOf(ctx)!.plan), unavailable_reason: null, max_per_save: PR.maxKeep },
        not_tracked: true,
        did_not_check: PR_DID_NOT_CHECK,
      });
    },
  ],
  [
    "POST",
    /^\/v1\/tools\/prompt-research\/keep$/,
    (ctx) => {
      const ws = workspaceOf(ctx)!;
      const b = ctx.body as { prompts?: string[]; brand_name?: string; topic?: string };
      const prompts = (b.prompts ?? []).map((p) => p.trim()).filter(Boolean);
      if (!prompts.length) return problem(400, "validation_failed", "Keep at least one prompt.");
      if (prompts.length > PR.maxKeep) return problem(400, "validation_failed", `At most ${PR.maxKeep} prompts can be kept in one save.`);
      if (new Set(prompts.map((p) => p.toLowerCase())).size !== prompts.length) return problem(400, "validation_failed", "Each prompt may appear once.");
      const rate = price.keep(ws.plan);
      const credits = prompts.length * rate;
      const blocked = guard(ctx, ws, credits, false);
      if (blocked) return blocked;
      debit(ws.id, credits, "prompt_keep", null, "tool_run");
      const subject = b.brand_name?.trim() || b.topic?.trim() || "";
      const result: ToolResult = { tool_key: "prompt_research", mode: "keep", prompts, kept_count: prompts.length, credits_per_prompt: rate, prefill: { project_name: subject, root_url: null, prompts, competitors: [] } };
      const d = store(ws, { tool_key: "prompt_research", title: `Prompt Research — keep ${prompts.length}`, status: "completed", credits_charged: credits, brand: null, input_key: `keep|${prompts.join("|")}`.toLowerCase() }, { engines: [], notes: notesFor(result), result });
      return json({ tool_run_id: d.tool_run_id, kept_count: prompts.length, credits_per_prompt: rate, credits_charged: credits, prompts, convert_endpoint: `/v1/tools/runs/${d.tool_run_id}/convert`, not_tracked: true, did_not_check: PR_DID_NOT_CHECK }, 200, walletHeaders(ws.id));
    },
  ],
  [
    "POST",
    /^\/v1\/tools\/prompt-research\/run$/,
    (ctx) => {
      const ws = workspaceOf(ctx)!;
      const prompts = ((ctx.body as { prompt_texts?: string[] }).prompt_texts ?? []).map((p) => p.trim()).filter(Boolean);
      if (!prompts.length) return problem(400, "validation_failed", "Select at least one prompt.");
      if (prompts.length > PR.maxRun) return problem(400, "validation_failed", `A run is capped at ${PR.maxRun} prompts.`);
      if (new Set(prompts.map((p) => p.toLowerCase())).size !== prompts.length) return problem(400, "validation_failed", "Each prompt may appear once.");
      const engines = toolEngines(ws.plan);
      const answers = prompts.length * engines.length;
      const credits = answers * price.answer();
      const blocked = guard(ctx, ws, credits, true);
      if (blocked) return blocked;
      debit(ws.id, credits, "prompt_research_run", null, "tool_run");
      const r = research(prompts, engines);
      const result: ToolResult = { tool_key: "prompt_research", ...r, prefill: { project_name: "", root_url: null, prompts, competitors: [] } };
      const d = store(ws, { tool_key: "prompt_research", title: `Prompt Research — ${prompts.length} prompt${prompts.length === 1 ? "" : "s"}`, status: "running", credits_charged: credits, brand: null, input_key: `run|${prompts.join("|")}`.toLowerCase() }, { engines, notes: notesFor(result), result });
      // Nothing answered: refunded in full. Some failed: a partial, charged in full. The worker is the demo's settle-on-read.
      startSettling(d.tool_run_id, 2500, credits, () => {
        const status = r.answers.answered === 0 ? "failed" : r.answers.failed > 0 ? "partial" : "completed";
        const refund = status === "failed" ? credits : 0;
        const row = (state().toolRuns.get(ws.id) ?? []).find((x) => x.tool_run_id === d.tool_run_id);
        const stored = state().toolDetails.get(d.tool_run_id);
        for (const x of [row, stored]) if (x) Object.assign(x, { status, credits_charged: credits - refund });
        if (refund > 0) {
          state().wallets.get(ws.id)!.included += refund;
          ledger(ws.id, { entry_type: "refund", action_code: "prompt_research_run", credits: refund, reference_type: "tool_run", reason: "nothing_captured" });
        }
      });
      return json({ tool_run_id: d.tool_run_id, status: "running", prompts: prompts.length, engines, answers, credits: { charged: credits, per_answer: price.answer(), available_after: available(state().wallets.get(ws.id)!) }, poll: { run: `/v1/tools/runs/${d.tool_run_id}` }, not_tracked: true, did_not_check: PR_DID_NOT_CHECK }, 202, walletHeaders(ws.id));
    },
  ],
  [
    "POST",
    /^\/v1\/tools\/competitor-finder$/,
    (ctx) => {
      const ws = workspaceOf(ctx)!;
      const url = (ctx.body as { url?: string }).url?.trim() ?? "";
      try {
        new URL(url);
      } catch {
        return problem(400, "validation_failed", "Enter a full URL, like https://example.com.");
      }
      const credits = price.finder();
      const blocked = guard(ctx, ws, credits, true);
      if (blocked) return blocked;
      const engine = toolEngines(ws.plan)[0]!;
      const f = findCompetitors(url, engine);
      const host = new URL(url).hostname;
      const result: ToolResult = {
        tool_key: "competitor_finder",
        schema_version: 1,
        scope: { engine, query: f.query, captured_at: new Date().toISOString(), statement: FINDER_SCOPE_STATEMENT },
        entities: f.entities,
        competitors: f.entities.map((e) => e.name),
        prefill: { project_name: host.replace(/^www\./, "").split(".")[0]!, root_url: url, prompts: [f.query], competitors: f.entities.map((e) => e.name) },
      };
      debit(ws.id, credits, "competitor_finder", null, "tool_run");
      const d = store(ws, { tool_key: "competitor_finder", title: `Competitor Finder — ${host}`, status: "running", credits_charged: credits, brand: host, input_key: `finder|${url}`.toLowerCase() }, { engines: [engine], notes: notesFor(result), result });
      // The worker is the demo's settle-on-read: a capture that named nothing settles failed and is refunded in full.
      startSettling(d.tool_run_id, 2000, credits, () => {
        const named = f.entities.length > 0;
        const row = (state().toolRuns.get(ws.id) ?? []).find((x) => x.tool_run_id === d.tool_run_id);
        const stored = state().toolDetails.get(d.tool_run_id);
        for (const x of [row, stored]) if (x) Object.assign(x, { status: named ? "completed" : "failed", credits_charged: named ? credits : 0 });
        if (!named) {
          state().wallets.get(ws.id)!.included += credits;
          ledger(ws.id, { entry_type: "refund", action_code: "competitor_finder", credits, reference_type: "tool_run", reason: "nothing_captured" });
        }
      });
      return json({ tool_run_id: d.tool_run_id, status: "running", credits_charged: credits, engine: { engine_key: engine, display_name: engineLabel(engine) }, poll: `/v1/tools/runs/${d.tool_run_id}` }, 202, walletHeaders(ws.id));
    },
  ],
  [
    "GET",
    /^\/v1\/tools\/aux-audit\/estimate$/,
    (ctx) => {
      const raw = ctx.url.searchParams.get("pages");
      const pages = raw === null ? AUX_PAGE_CAP : Number(raw);
      if (!Number.isInteger(pages) || pages < 1 || pages > AUX_PAGE_CAP) return problem(400, "validation_failed", `pages must be a whole number from 1 to ${AUX_PAGE_CAP}, the most pages your plan audits at once`);
      const extra = Math.max(0, pages - 25);
      return json({
        mode: "full",
        pages,
        page_cap: AUX_PAGE_CAP,
        credits: price.audit(pages),
        band: { label: extra === 0 ? "up to 25 pages" : `${pages} pages (25 included, +1 credit per extra page)`, first_band_pages: 25, beyond_first_band: extra > 0, extra_pages: extra },
        pricing: { pages_priced: pages, base_credits: price.audit(25), base_page_band: 25, extra_page_credits: 1 },
        site_files_included: true,
        patches_free: true,
        price_depends_on_verification: false,
        credits_charged: 0,
      });
    },
  ],
  [
    "POST",
    /^\/v1\/tools\/aux-audit$/,
    (ctx) => {
      const ws = workspaceOf(ctx)!;
      const b = ctx.body as { mode?: "site_files" | "full"; url?: string; pages?: number };
      let url: URL;
      try {
        url = new URL(b.url ?? "");
      } catch {
        return problem(400, "validation_failed", "Enter a full URL, like https://example.com.");
      }
      const mode = b.mode === "full" ? "full" : "site_files";
      const pages = mode === "full" ? (b.pages ?? AUX_PAGE_CAP) : 0;
      if (mode === "full" && (!Number.isInteger(pages) || pages < 1 || pages > AUX_PAGE_CAP)) return problem(400, "validation_failed", `pages must be a whole number from 1 to ${AUX_PAGE_CAP}`);
      const credits = mode === "full" ? price.audit(pages) : 0;
      const blocked = guard(ctx, ws, credits, mode === "full");
      if (blocked) return blocked;
      const result = auxToolResult(ws, mode, url.toString(), pages);
      const host = result.host;
      // Site files are cached per host (24 h): a repeat is answered from the cache, completed in this very request, no fetch, no charge.
      const cached = mode === "site_files" && (state().toolRuns.get(ws.id) ?? []).some((r) => r.input_key === `aux|site_files|${host}` && Date.now() - Date.parse(r.created_at) < 86_400_000);
      debit(ws.id, credits, "aux_audit_tool", null, "tool_run");
      const stored: ToolResult = { tool_key: "aux_audit", ...result, prefill: { project_name: host.split(".")[0]!, root_url: `https://${host}`, prompts: [], competitors: [] } };
      const d = store(ws, { tool_key: "aux_audit", title: `AUX Audit — ${host} (${mode === "full" ? "full" : "site files"})`, status: cached ? "completed" : "running", credits_charged: credits, brand: host, input_key: `aux|${mode}|${host}` }, { engines: [], notes: notesFor(stored), result: stored });
      if (!cached) {
        // The worker is the demo's settle-on-read.
        startSettling(d.tool_run_id, 1500, credits, () => {
          const row = (state().toolRuns.get(ws.id) ?? []).find((x) => x.tool_run_id === d.tool_run_id);
          const det = state().toolDetails.get(d.tool_run_id);
          for (const x of [row, det]) if (x) Object.assign(x, { status: "completed" });
        });
      }
      return json(
        { tool_run_id: d.tool_run_id, mode, status: cached ? "completed" : "running", cached, credits_charged: credits, pages_requested: mode === "full" ? pages : null, scope: result.scope, domain_verified: result.domain_verified, poll: `/v1/tools/runs/${d.tool_run_id}` },
        202,
        walletHeaders(ws.id),
      );
    },
  ],
  [
    "POST",
    /^\/v1\/tools\/schema-builder$/,
    (ctx) => {
      // The served route (decision 78a): findings only. The demo keeps the client's wording as the "catalog" consequence.
      const ws = workspaceOf(ctx)!;
      const b = ctx.body as { mode?: "build" | "check"; entity_type?: string | null; vocab_version?: string; findings?: { rule_code: keyof typeof CONSEQUENCE; severity: string; position: { line: number; column: number } | null; field: string | null }[] };
      if (!b.mode || !Array.isArray(b.findings) || b.findings.some((f) => !(f.rule_code in CONSEQUENCE))) return problem(400, "validation_failed", "A save carries findings of the structured-data rules only.");
      const findings = b.findings.map((f) => ({ consequence: CONSEQUENCE[f.rule_code], title: f.rule_code, rule_code: f.rule_code, severity: f.severity, position: f.position, field: f.field }));
      const result: ToolResult = { tool_key: "schema_builder", schema_version: 1, mode: b.mode, entity_type: b.entity_type ?? null, vocab_version: b.vocab_version ?? "", findings } as ToolResult;
      const d = store(ws, { tool_key: "schema_builder", title: `Schema Builder — ${b.mode === "build" ? (b.entity_type ?? "build") : "check"}`, status: "completed", credits_charged: 0, brand: null, input_key: `schema|${b.mode}|${b.entity_type ?? ""}` }, { engines: [], notes: notesFor(result), result });
      return json({ id: d.tool_run_id, tool_key: "schema_builder", mode: b.mode, entity_type: b.entity_type ?? null, vocab_version: b.vocab_version ?? "", findings, credits_charged: 0, not_tracked: true, not_tracked_note: METRIC_COPY.tools_not_tracked, did_not_check: "Nothing was fetched and no page was compared.", statement: "Checked in your browser: the markup you pasted was not sent to Nominara, and only these findings were saved." }, 200);
    },
  ],
  [
    "POST",
    /^\/v1\/tools\/schema-builder\/url$/,
    (ctx) => {
      // STORY-083 AC5 (decision 82): free, asynchronous. The worker is the demo's settle-on-read; a host that names its own outcome shows every state.
      const ws = workspaceOf(ctx)!;
      if (!ctx.req.headers.get("idempotency-key")) return problem(400, "validation_failed", "An Idempotency-Key header is required.");
      let url: URL;
      try {
        url = new URL(String((ctx.body as { url?: string }).url ?? ""));
        if (!/^https?:$/.test(url.protocol)) throw new Error("scheme");
      } catch {
        return problem(400, "validation_failed", "Enter a full URL, like https://example.com.", { issues: [{ path: ["url"], message: "url must be an http(s) URL" }] });
      }
      if (/^(localhost|127\.|10\.|192\.168\.)/.test(url.hostname)) return problem(422, "unsafe_target", "That address cannot be checked: it points to a private or unsupported address.", { reason: "internal_address" });
      const host = url.hostname.replace(/^www\./, "");
      const reason = /unreachable/.test(host) ? "unreachable" : /refused/.test(host) ? "refused" : /error/.test(host) ? "http_error" : /plain/.test(host) ? "not_html" : null;
      const checked = {
        schema_version: 1 as const,
        source: "url" as const,
        state: "checked" as const,
        mode: "check" as const,
        entity_type: null,
        vocab_version: "aux-rules@2026.08",
        rules_evaluated: 8,
        page_truncated: /truncated/.test(host),
        findings: [
          { consequence: CONSEQUENCE["AUX-R-012"], title: "Price missing", rule_code: "AUX-R-012", severity: "high", position: { line: 14, column: 7 }, field: "offers.price" },
          { consequence: CONSEQUENCE["AUX-R-011"], title: "No profile links", rule_code: "AUX-R-011", severity: "medium", position: null, field: "sameAs" },
        ],
        findings_omitted: 0,
      };
      const final = (reason ? { schema_version: 1 as const, source: "url" as const, state: "unreachable" as const, reason } : checked) as unknown as ToolResult;
      const pendingResult = { schema_version: 1 as const, source: "url" as const, state: "pending" as const } as unknown as ToolResult;
      const d = store(ws, { tool_key: "schema_builder", title: `Schema Builder — ${host}`, status: "running", credits_charged: 0, brand: null, input_key: `schema-url|${host}` }, { engines: [], notes: ["Not tracked — a check is not scored into any project.", "One page only: the structured data of the page that was fetched."], result: pendingResult });
      startSettling(d.tool_run_id, 1500, 0, () => {
        const row = (state().toolRuns.get(ws.id) ?? []).find((x) => x.tool_run_id === d.tool_run_id);
        const det = state().toolDetails.get(d.tool_run_id);
        if (row) row.status = reason ? "failed" : "completed";
        if (det) Object.assign(det, { status: reason ? "failed" : "completed", result: final });
      });
      return json({ tool_run_id: d.tool_run_id, tool_key: "schema_builder", mode: "check", source: "url", status: "running", credits_charged: 0, poll: `/v1/tools/runs/${d.tool_run_id}` }, 202);
    },
  ],
  [
    "GET",
    /^\/v1\/tools\/runs$/,
    (ctx) => {
      const q = ctx.url.searchParams;
      const brand = q.get("brand")?.toLowerCase();
      const list = (state().toolRuns.get(ctx.workspaceId ?? "") ?? []).filter((r) => (!q.get("tool_key") || r.tool_key === q.get("tool_key")) && (!brand || r.title.toLowerCase().includes(brand)) && (q.get("pinned") !== "true" || r.pinned));
      return jsonPage(list.map((r) => contractItem(workspaceOf(ctx)!, r.tool_run_id)), ctx.url);
    },
  ],
  [
    "GET",
    /^\/v1\/tools\/runs\/([^/]+)$/,
    (ctx, m) => {
      const d = contractDetail(workspaceOf(ctx)!, m[1]!);
      return d ? json(d) : problem(404, "not_found", "Run not found.");
    },
  ],
  [
    "PATCH",
    /^\/v1\/tools\/runs\/([^/]+)$/,
    (ctx, m) => {
      const row = (state().toolRuns.get(ctx.workspaceId ?? "") ?? []).find((r) => r.tool_run_id === m[1]);
      if (!row) return problem(404, "not_found", "Run not found.");
      row.pinned = Boolean((ctx.body as { pinned?: boolean }).pinned);
      return json(contractDetail(workspaceOf(ctx)!, row.tool_run_id));
    },
  ],
  [
    "POST",
    /^\/v1\/tools\/runs\/([^/]+)\/convert$/,
    async (ctx, m) => {
      const ws = workspaceOf(ctx)!;
      const d = detailOf(ws, m[1]!);
      if (!d) return problem(404, "not_found", "Run not found.");
      const key = ctx.req.headers.get("idempotency-key");
      if (!key) return problem(400, "validation_failed", "Idempotency-Key header is required.", { field: "Idempotency-Key" });
      const slots = (prefill: { prompts: string[]; competitors: string[] }) => ({ project_slot: { used: 1, max: null, free: false }, prompt_slots: { carried: prefill.prompts.length, cap: null }, competitor_slots: { carried: prefill.competitors.length, cap: null }, credits: 0 as const });
      const carried = "prefill" in d.result ? d.result.prefill : { project_name: "", root_url: null, prompts: [] as string[], competitors: [] as string[] };
      if (d.converted_project_id) return json({ run_id: d.tool_run_id, project_id: d.converted_project_id, converted_at: d.created_at, already_converted: true, slot_cost: slots(carried), poll: { discovery: `/v1/projects/${d.converted_project_id}/discovery` } });
      const b = ctx.body as { name?: string; root_url?: string };
      const { demoFetch } = await import("../backend");
      const res = await demoFetch(new Request("http://demo.nominara.internal/v1/projects", { method: "POST", headers: { cookie: ctx.req.headers.get("cookie") ?? "", "content-type": "application/json", "idempotency-key": `convert-${d.tool_run_id}-${key}` }, body: JSON.stringify({ root_url: b.root_url ?? carried.root_url, name: b.name ?? carried.project_name, competitors: carried.competitors.map((name) => ({ name })) }) }));
      const body = await res.json();
      if (!res.ok) return new Response(JSON.stringify(body), { status: res.status, headers: { "content-type": "application/json" } });
      d.converted_project_id = body.data.project_id;
      state().toolDetails.set(d.tool_run_id, d);
      return json({ run_id: d.tool_run_id, project_id: d.converted_project_id, converted_at: new Date().toISOString(), already_converted: false, slot_cost: slots(carried), poll: { discovery: `/v1/projects/${d.converted_project_id}/discovery` } });
    },
  ],
];
