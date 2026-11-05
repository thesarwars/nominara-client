/** DEMO ONLY. The Tools resource family (api-specification §3 Tools, §9 SSE contract). */
import type { ScanEngineResult, ToolResult, ToolRunDetail } from "@/lib/api/pending";
import { available, debit, json, jsonPage, ledger, problem, walletHeaders, workspaceOf, type Ctx, type Route } from "../http";
import { engineLabel } from "@/lib/engines";
import { CREDIT_PACKS, planValue } from "../plans";
import { state, type DemoWorkspace } from "../state";
import { aggregate, SCAN_SAMPLE_STATEMENT, wireCompleted, wireEngine, auditTool, contractDetail, contractItem, compare, detailOf, discover, findCompetitors, notesFor, prefillFor, price, research, scanEngine, schemaCheck, siteFiles, store, toolEngines } from "../tools";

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

export const toolRoutes: Route[] = [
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
    "POST",
    /^\/v1\/tools\/prompt-research\/discover$/,
    (ctx) => {
      const ws = workspaceOf(ctx)!;
      const b = ctx.body as { topic?: string; brand?: string | null };
      if (!b.topic?.trim()) return problem(400, "validation_failed", "Enter a brand or a topic.");
      const result: ToolResult = { tool_key: "prompt_research", mode: "discover", topic: b.topic.trim(), candidates: discover(b.topic.trim(), b.brand ?? null), prefill: prefillFor(b.brand || b.topic.trim(), null, [], b.topic) };
      return json(store(ws, { tool_key: "prompt_research", title: `Prompt Research — discover “${b.topic.trim()}”`, status: "completed", credits_charged: 0, brand: b.brand ?? null, input_key: `discover|${b.topic.trim()}`.toLowerCase() }, { engines: [], notes: notesFor(result), result }), 201);
    },
  ],
  [
    "POST",
    /^\/v1\/tools\/prompt-research\/keep$/,
    (ctx) => {
      const ws = workspaceOf(ctx)!;
      const b = ctx.body as { tool_run_id?: string; prompt_ids?: string[] };
      const d = b.tool_run_id ? detailOf(ws, b.tool_run_id) : null;
      if (!d || d.result.tool_key !== "prompt_research" || d.result.mode !== "discover") return problem(404, "not_found", "Discovery run not found.");
      const fresh = d.result.candidates.filter((c) => (b.prompt_ids ?? []).includes(c.id) && !c.kept);
      const credits = fresh.length * price.keep(ws.plan);
      const blocked = guard(ctx, ws, credits, false);
      if (blocked) return blocked;
      for (const c of fresh) c.kept = true;
      d.credits_charged += credits;
      const row = (state().toolRuns.get(ws.id) ?? []).find((r) => r.tool_run_id === d.tool_run_id);
      if (row) row.credits_charged = d.credits_charged;
      d.result.prefill.prompts = d.result.candidates.filter((c) => c.kept).map((c) => c.text);
      state().toolDetails.set(d.tool_run_id, d);
      debit(ws.id, credits, "prompt_keep", null, "tool_run");
      return json(d, 200, walletHeaders(ws.id));
    },
  ],
  [
    "POST",
    /^\/v1\/tools\/prompt-research\/run$/,
    (ctx) => {
      const ws = workspaceOf(ctx)!;
      const prompts = ((ctx.body as { prompt_texts?: string[] }).prompt_texts ?? []).map((p) => p.trim()).filter(Boolean);
      if (!prompts.length) return problem(400, "validation_failed", "Pick at least one prompt.");
      if (prompts.length > 10) return problem(400, "validation_failed", "Up to 10 prompts per run.");
      const engines = toolEngines(ws.plan);
      const credits = prompts.length * engines.length * price.answer();
      const blocked = guard(ctx, ws, credits, true);
      if (blocked) return blocked;
      return streamed(
        ws,
        credits,
        "prompt_research_run",
        async (send, id) => {
          for (const [i, p] of prompts.entries()) {
            await sleep(250);
            send("scan.engine_result", { prompt_index: i, prompt: p, engines });
          }
          const r = research(prompts, engines);
          const result: ToolResult = { tool_key: "prompt_research", mode: "run", prompts, engines, ...r, prefill: prefillFor(r.entities[0]?.label ?? "Project", null, prompts, prompts.join(" ")) };
          return {
            captured: true,
            detail: () => store(ws, { tool_key: "prompt_research", title: `Prompt Research — ${prompts.length} prompt${prompts.length === 1 ? "" : "s"} on ${engines.length} engines`, status: "completed", credits_charged: credits, brand: null, input_key: `run|${prompts.join("|")}`.toLowerCase() }, { engines, notes: notesFor(result), result }, id),
            final: { status: "completed" },
          };
        },
        engines,
      );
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
      const result: ToolResult = { tool_key: "competitor_finder", url, category: f.category, query: f.query, engine, captured_at: new Date().toISOString(), entities: f.entities, prefill: { project_name: new URL(url).hostname.replace(/^www\./, "").split(".")[0]!, root_url: url, prompts: [f.query], competitors: f.entities.map((e) => e.label) } };
      debit(ws.id, credits, "competitor_finder", null, "tool_run");
      return json(store(ws, { tool_key: "competitor_finder", title: `Competitor Finder — ${new URL(url).hostname}`, status: "completed", credits_charged: credits, brand: new URL(url).hostname, input_key: `finder|${url}`.toLowerCase() }, { engines: [engine], notes: notesFor(result), result }), 201, walletHeaders(ws.id));
    },
  ],
  [
    "POST",
    /^\/v1\/tools\/aux-audit$/,
    (ctx) => {
      const ws = workspaceOf(ctx)!;
      const b = ctx.body as { mode?: "site_files" | "full"; url?: string };
      let url: URL;
      try {
        url = new URL(b.url ?? "");
      } catch {
        return problem(400, "validation_failed", "Enter a full URL, like https://example.com.");
      }
      const mode = b.mode === "full" ? "full" : "site_files";
      const a = auditTool(ws, mode, url.toString());
      const credits = mode === "full" ? price.audit(a.verified ? Math.max(a.pages, 1) : 1) : 0;
      const blocked = guard(ctx, ws, credits, mode === "full");
      if (blocked) return blocked;
      const prior = (state().toolRuns.get(ws.id) ?? []).find((r) => r.input_key === `aux|site_files|${a.domain}` && Date.now() - Date.parse(r.created_at) < 86_400_000);
      const result: ToolResult = {
        tool_key: "aux_audit",
        mode,
        domain: a.domain,
        url: url.toString(),
        verified: a.verified,
        cached: mode === "site_files" && !!prior,
        site_files: siteFiles(a.domain, a.project),
        score: a.score,
        findings: a.findings,
        excluded_rules: mode === "full" && !a.verified ? a.excluded : [],
        raw_vs_rendered: mode === "full" ? { raw_tokens: 612, rendered_tokens: 1037 } : null,
        pages: a.pages,
        prefill: { project_name: a.domain.split(".")[0]!, root_url: `https://${a.domain}`, prompts: [], competitors: [] },
      };
      debit(ws.id, credits, "aux_audit_tool", null, "tool_run");
      return json(store(ws, { tool_key: "aux_audit", title: `AUX Audit — ${a.domain} (${mode === "full" ? "full" : "site files"})`, status: "completed", credits_charged: credits, brand: a.domain, input_key: `aux|${mode}|${a.domain}` }, { engines: [], notes: notesFor(result), result }), 201, walletHeaders(ws.id));
    },
  ],
  [
    "POST",
    /^\/v1\/tools\/schema-builder$/,
    (ctx) => {
      const ws = workspaceOf(ctx)!;
      const url = (ctx.body as { url?: string }).url ?? "";
      let findings;
      try {
        findings = schemaCheck(ws.id, new URL(url).toString());
      } catch {
        return problem(400, "validation_failed", "Enter a full URL.");
      }
      if (!findings) return problem(404, "not_found", "That page hasn't been fetched by an audit in this workspace. Run an AUX audit on it first, or paste the JSON-LD.");
      const result: ToolResult = { tool_key: "schema_builder", url, findings };
      return json(store(ws, { tool_key: "schema_builder", title: `Schema Builder — check ${new URL(url).pathname}`, status: "completed", credits_charged: 0, brand: new URL(url).hostname, input_key: `schema|${url}` }, { engines: [], notes: notesFor(result), result }), 201);
    },
  ],
  [
    "POST",
    /^\/v1\/tools\/compare-runs$/,
    (ctx) => {
      const ws = workspaceOf(ctx)!;
      const b = ctx.body as { a?: string; b?: string };
      const x = b.a ? detailOf(ws, b.a) : null;
      const y = b.b ? detailOf(ws, b.b) : null;
      if (!x || !y) return problem(404, "not_found", "Run not found.");
      if (x.tool_key !== y.tool_key || x.input_key !== y.input_key) return problem(422, "validation_failed", "Compare two runs of the same tool with the same input.");
      return json(compare(x, y));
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
