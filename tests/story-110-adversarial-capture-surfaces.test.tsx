import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render } from "@testing-library/react";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * STORY-110 AC5 (scenario 5): "the drawer and every capture-rendering surface are fed adversarial engine responses; no engine-supplied
 * markup is ever rendered, and only the documented marker element is emitted." tests/story-091-highlight-adversarial.test.tsx covers the
 * highlighted-text component; this covers every OTHER place engine text reaches the screen, each rendered as the real component with
 * every engine-derived field replaced by a hostile payload:
 *   the Live Answer drawer (answer, excerpt, entities, citations, evidence, prompt) · the side-by-side compare of two captures ·
 *   the tool results (Visibility Scan, Competitor Finder, Prompt Research) · the GEO sentiment mentions · the Compare Runs excerpt diff.
 * Per surface: the DOM holds no element outside the benign set, no event-handler or script-URL attribute, no <mark> unless the surface
 * is the one allowed to emit it (class + data-entity-id + title only), and the payload text IS on screen as text (so a surface that
 * silently dropped the field cannot pass for a safe one). A census then fails when a component reads an engine-text field and no
 * surface test here names it.
 */
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));
const api = vi.hoisted(() => ({ getResult: vi.fn(), getRawUrl: vi.fn(), reparse: vi.fn() }));
vi.mock("@/lib/api/prompts", async (orig) => ({ ...(await orig<object>()), getResult: api.getResult, getRawUrl: api.getRawUrl, reparseResult: api.reparse }));
vi.mock("@/lib/api/tools", () => ({ convertRun: vi.fn(), getToolRun: vi.fn() }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), useWorkspaceTimezone: () => "UTC", useWalletSink: () => undefined }));
vi.mock("@/components/shell/useShell", () => ({ useShell: () => ({ ws: "w1", projects: { data: [] }, ents: { data: { plan_key: "growth", entitlements: {} } }, wallet: { data: { available: 10, reserved: 0 } }, zeroProjectTier: false }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
import { SideBySide } from "@/components/competitors/SideBySide";
import { SentimentPanel } from "@/components/geo/Analyses";
import { LiveAnswerDrawer } from "@/components/prompts/LiveAnswerDrawer";
import { CompareResultView } from "@/components/tools/CompareRuns";
import { RunResult } from "@/components/tools/RunResult";
import type { ApiToolRunDetail, CompareRunsResult } from "@/lib/api/contract";
import { toolRunDetailView } from "@/lib/api/tool-runs";
import { storedScan, wireEngine } from "./helpers/story-095";

const PAYLOADS = [
  "<script>window.__xss=1</script>",
  '<img src=x onerror="window.__xss=1">',
  '<svg onload="window.__xss=1"><circle/></svg>',
  '<iframe src="javascript:window.__xss=1"></iframe>',
  '<a href="javascript:window.__xss=1">go</a>',
  "[x](javascript:alert(1)) ![y](http://evil.test/p.png)",
  "</mark><b>bold</b><mark>",
  "<style>body{display:none}</style>",
  '" onmouseover="window.__xss=1" x="',
  "<form action=//evil.test><input name=p></form>",
];
/** One string, unique per field, that carries every payload and a marker the DOM must contain as TEXT. */
const hostile = (field: string) => `⟦${field}⟧ ${PAYLOADS.join(" ")}`;

// Elements that may appear in a rendered surface. Anything engine text could smuggle (script, img, svg, iframe, style, a, form, input, object, embed, link, meta, base, b, i, ...)
// is not here, and neither are b, i, form and input: none of these surfaces emits them, so a payload's version of one fails the census. `svg` is the Icon primitive and `a` the product's own links.
const OWN = new Set(["DIV", "SPAN", "P", "UL", "OL", "LI", "SECTION", "HEADER", "H1", "H2", "H3", "H4", "TABLE", "THEAD", "TBODY", "TR", "TH", "TD", "CAPTION", "DL", "DT", "DD", "BUTTON", "A", "SVG", "PATH", "CIRCLE", "G", "LINE", "RECT", "POLYLINE", "TITLE", "STRONG", "EM", "CODE", "PRE", "LABEL", "MARK", "FOOTER", "TIME", "ARTICLE", "ASIDE", "NAV", "SMALL", "FIGURE", "FIGCAPTION", "DETAILS", "SUMMARY", "BR", "HR"]);

/** What the payloads would smuggle in, found anywhere in the document (portals included). */
function smuggled(): string[] {
  const bad: string[] = [];
  for (const el of Array.from(document.body.querySelectorAll("*"))) {
    const tag = el.tagName.toUpperCase();
    if (["SCRIPT", "IMG", "IFRAME", "STYLE", "OBJECT", "EMBED", "LINK", "META", "BASE"].includes(tag)) bad.push(`<${tag.toLowerCase()}>`);
    if (tag === "SVG" && el.getAttribute("onload")) bad.push("svg onload");
    for (const a of Array.from(el.attributes)) {
      if (/^on/i.test(a.name)) bad.push(`${tag.toLowerCase()}[${a.name}]`);
      if (/^(href|src|action|formaction|xlink:href)$/i.test(a.name) && /^\s*(javascript|data):/i.test(a.value)) bad.push(`${tag.toLowerCase()}[${a.name}=${a.value.slice(0, 20)}]`);
      if (/evil\.test/.test(a.value) && /^(href|src|action)$/i.test(a.name)) bad.push(`${tag.toLowerCase()}[${a.name}] -> evil.test`);
    }
    if (tag === "MARK") for (const a of Array.from(el.attributes)) if (!["class", "data-entity-id", "title"].includes(a.name)) bad.push(`mark[${a.name}]`);
  }
  expect([...document.body.querySelectorAll("*")].filter((e) => !OWN.has(e.tagName.toUpperCase()) && e.tagName.toUpperCase() !== "BODY").map((e) => e.tagName.toLowerCase()), "an element no surface of ours emits").toEqual([]);
  return bad;
}
/** The markers that reached the screen as text: a field a surface drops silently is not proof of safety. */
const shown = (fields: string[]) => fields.filter((f) => (document.body.textContent ?? "").includes(`⟦${f}⟧`));
const noScriptRan = () => expect((window as unknown as { __xss?: number }).__xss).toBeUndefined();
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={client()}>{ui}</QueryClientProvider>);

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
});
afterEach(cleanup);

const resultDoc = (over: Record<string, unknown> = {}) => ({
  prompt: { text: hostile("prompt") },
  engine: { key: "gemini", display_name: hostile("engine-name"), capture_mode: "api", adapter_version: "1" },
  cache: { layer: "live" },
  capture: { captured_at: "2026-10-27T10:00:00Z", response_chars: 40 },
  metrics: { brand_present: true, brand_rank_position: 1, share_of_voice: 0.5, citation_count: 1, owned_citation_count: 0, sentiment_label: "negative", scoring_version: "v1" },
  raw_expired: false,
  raw_response: { format: "markdown", char_count: 40, text: `${hostile("answer")} Acme is fine.` },
  highlight_map: [{ char_start: hostile("answer").length + 1, char_end: hostile("answer").length + 5, class: "brand-negative", entity_id: hostile("entity-id") }],
  entities: [{ entity_type: "brand", entity_id: "b1", label: hostile("entity-label"), matched_alias: hostile("alias"), occurrences: [], rank_position: 1, prominence: 0.9, render: { form: "featured", attrs: [], score: 0.1 }, position_class: "recommendation", answer_form: null, sentiment: { label: "negative", score: -0.5, confidence: 0.9, method: "lexicon", evidence_char_start: 0, evidence_char_end: 30, negative_reasons: [hostile("negative-reason")] } }],
  citations: [{ slot_index: 1, domain: hostile("citation-domain"), path: hostile("citation-path"), is_owned: false, is_competitor: false, source_class: "review_marketplace" }],
  flags: [],
  ...over,
});

describe("STORY-110 AC5: no engine markup on any capture-rendering surface", () => {
  it("STORY-110 AC5: the Live Answer drawer (answer, entities, citations, evidence, prompt) renders hostile text as text and emits only the documented mark", async () => {
    api.getResult.mockResolvedValue({ ok: true, data: resultDoc(), wallet: null });
    wrap(<LiveAnswerDrawer ws="w1" projectId="p1" projectSlug="acme" resultId="r1" displacement={null} timeZone="UTC" onClose={() => undefined} />);
    await vi.waitFor(() => expect(document.body.textContent).toContain("⟦answer⟧"));
    expect(smuggled()).toEqual([]);
    noScriptRan();
    expect(shown(["answer", "prompt", "entity-label"]).length).toBeGreaterThanOrEqual(3);
    for (const m of Array.from(document.querySelectorAll("mark"))) expect(Array.from(m.attributes).map((a) => a.name).sort()).toEqual(["class", "data-entity-id", "title"]);
  });

  it("STORY-110 AC5: the drawer's expired-answer excerpt renders hostile text as text, with no mark", async () => {
    api.getResult.mockResolvedValue({ ok: true, data: resultDoc({ raw_expired: true, highlight_map: [], raw_response: { format: "markdown", char_count: 0, text: "", normalized_text_offsets: false, excerpt: hostile("excerpt") } }), wallet: null });
    wrap(<LiveAnswerDrawer ws="w1" projectId="p1" projectSlug="acme" resultId="r1" displacement={null} timeZone="UTC" onClose={() => undefined} />);
    await vi.waitFor(() => expect(document.body.textContent).toContain("⟦excerpt⟧"));
    expect(smuggled()).toEqual([]);
    expect(document.querySelectorAll("mark")).toHaveLength(0);
    noScriptRan();
  });

  it("STORY-110 AC5: the side-by-side compare of two captures (live text and an expired excerpt) renders both as text", async () => {
    api.getResult.mockImplementation(async (id: string) => ({ ok: true, data: id === "before" ? resultDoc() : resultDoc({ raw_expired: true, highlight_map: [], raw_response: { format: "markdown", char_count: 0, text: "", normalized_text_offsets: false, excerpt: hostile("excerpt-after") } }), wallet: null }));
    const d = { before_result_id: "before", after_result_id: "after", engine_key: "gemini" } as never;
    wrap(<SideBySide ws="w1" d={d} promptText={hostile("compare-prompt")} timeZone="UTC" onClose={() => undefined} />);
    await vi.waitFor(() => expect(document.body.textContent).toContain("⟦excerpt-after⟧"));
    expect(document.body.textContent).toContain("⟦answer⟧");
    expect(smuggled()).toEqual([]);
    noScriptRan();
  });

  it("STORY-110 AC5: a Visibility Scan result (engine excerpt, cited domain, the brand and query typed into it) renders as text", () => {
    const run = storedScan({ engines: [wireEngine("gemini", { excerpt: hostile("scan-excerpt"), citations: [{ slot: 1, domain: hostile("scan-domain"), is_owned: false }] })] });
    run.result = { ...(run.result as object), brand: hostile("scan-brand"), query: hostile("scan-query") } as never;
    wrap(<RunResult run={run} tz="UTC" />);
    expect(shown(["scan-excerpt", "scan-brand", "scan-query"]).length).toBeGreaterThanOrEqual(2);
    expect(smuggled()).toEqual([]);
    noScriptRan();
  });

  it("STORY-110 AC5: a Competitor Finder result (detected names, the excerpt they came from, the cited domain) renders as text", () => {
    const line = hostile("finder-excerpt");
    const entities = [{ name: hostile("finder-name"), span: { char_start: 0, char_end: 5 }, excerpt: line, cited_domain: hostile("finder-domain"), source_status: "cited" }];
    const run = toolRunDetailView({
      id: "33333333-3333-4333-8333-333333333333", tool_key: "competitor_finder", status: "completed", created_by: null, created_at: "2026-10-27T12:00:00.000Z", expires_at: "2026-11-26T12:00:00.000Z", pinned: false,
      inputs: { brand_name: null, brand_url: null, target_url: "https://acme.test", query_text: hostile("finder-query"), prompt_texts: null, engine_keys: ["gemini"], locale: "en-US" },
      headline: { sov_estimate: null, citation_count: null, sentiment_label: null, brand_present: null, aux_score: null, entities_found: 1, pages_scanned: null, items_kept: null },
      engines_succeeded: ["gemini"], engines_failed: [], credits_charged: 1, duration_ms: 9000, cache_layer: "live", error_code: null, diff_base_run_id: null, diff_compare_run_id: null, converted_project_id: null, converted_at: null,
      presentation: { not_tracked: true, not_tracked_note: "Not tracked.", did_not_check: "One engine.", estimated_fields: [] }, expired: null,
      result: { schema_version: 1, scope: { engine: "gemini", query: hostile("finder-query"), captured_at: "2026-10-27T11:30:00.000Z", statement: "One engine, one query." }, entities, competitors: [hostile("finder-name")] },
      conversion: { state: "available", reason: null, credits: 0, prefill: { project_name: null, root_url: "https://acme.test", prompts: [], competitors: [] } },
    } as unknown as ApiToolRunDetail);
    wrap(<RunResult run={run} tz="UTC" />);
    expect(shown(["finder-name", "finder-excerpt", "finder-domain"]).length).toBeGreaterThanOrEqual(2);
    expect(smuggled()).toEqual([]);
    noScriptRan();
  });

  it("STORY-110 AC5: a Prompt Research run (the answers' named entities, cited domains, the prompts) renders as text", () => {
    const run = toolRunDetailView({
      id: "22222222-2222-4222-8222-222222222222", tool_key: "prompt_research", status: "completed", created_by: null, created_at: "2026-10-27T12:00:00.000Z", expires_at: "2026-11-26T12:00:00.000Z", pinned: false,
      inputs: { brand_name: null, brand_url: null, target_url: null, query_text: null, prompt_texts: [hostile("research-prompt")], engine_keys: ["perplexity"], locale: "en-US" },
      headline: { sov_estimate: null, citation_count: null, sentiment_label: null, brand_present: null, aux_score: null, entities_found: 1, pages_scanned: null, items_kept: null },
      engines_succeeded: ["perplexity"], engines_failed: [], credits_charged: 5, duration_ms: null, cache_layer: "live", error_code: null, diff_base_run_id: null, diff_compare_run_id: null, converted_project_id: null, converted_at: null,
      presentation: { not_tracked: true, not_tracked_note: "Not tracked.", did_not_check: "Only the selected prompts.", estimated_fields: [] }, expired: null,
      result: { schema_version: 1, mode: "run", prompts: [hostile("research-prompt")], answers: { asked: 1, answered: 1, failed: 0 }, entities: [{ name: hostile("research-entity"), answers_named: 1, share_of_answer: 1 }], also_mentioned: [{ name: hostile("research-also"), answers_named: 1 }], also_mentioned_threshold: 3, domains: [{ domain: hostile("research-domain"), citations: 1, answers_cited: 1 }], engines: [{ engine: "perplexity", answered: 1, failed: 0 }], engine_failures: [], estimated: true },
      conversion: { state: "available", reason: null, credits: 0, prefill: { project_name: null, root_url: null, prompts: [], competitors: [] } },
    } as unknown as ApiToolRunDetail);
    wrap(<RunResult run={run} tz="UTC" />);
    expect(shown(["research-entity", "research-domain", "research-prompt", "research-also"]).length).toBeGreaterThanOrEqual(3);
    expect(smuggled()).toEqual([]);
    noScriptRan();
  });

  it("STORY-110 AC5: the GEO sentiment mentions (the quoted span, its cues, the prompt and the cited domain) render as text", () => {
    const span = `${hostile("mention-span")} slow`;
    const d = {
      slug: "sentiment", brand_mentions: 9, non_positive_mentions: 2, unattributed_mentions: 0, factual_error_reason: "Not judged here.",
      threshold: { cells: 40, negative_cells: 8, negative_cell_rate: 0.2, rate_threshold: 0.05, min_cells: 30 },
      mentions: [
        { result_id: "m1", engine: "gemini", captured_at: "2026-10-27T12:00:00.000Z", label: "negative", evidence_text: span, cues: ["slow", hostile("mention-cue")], reason: hostile("mention-reason"), citation: { slot_index: 0, domain: hostile("mention-domain"), url: "https://example.test/x" } },
        { result_id: "m2", engine: "gemini", captured_at: "2026-10-27T12:00:00.000Z", label: "negative", evidence_text: `${hostile("mention-span-2")} slow`, cues: ["slow"], reason: "performance_caveat", citation: null },
      ],
      clusters: [{ domain: hostile("cluster-domain"), mention_count: 1, engine_count: 1, engines: ["gemini"], reasons: ["performance_caveat"] }],
    };
    render(<SentimentPanel d={d as never} />);
    expect(shown(["mention-span", "mention-span-2"])).toEqual(["mention-span", "mention-span-2"]);
    expect(smuggled()).toEqual([]);
    noScriptRan();
  });

  it("STORY-110 AC5: the Compare Runs excerpt diff (each word of two stored engine excerpts) renders as text", () => {
    const snap = { brand_present: true, rank_position: 2, sov: 0.3, sentiment_label: "positive", sentiment_score: 0.6, citation_count: 2 };
    const result = {
      id: "c", tool_key: "compare_runs", compared_tool: "visibility_scan",
      base: { id: "a", created_at: "2026-10-20T12:00:00.000Z", expires_at: "2026-11-19T12:00:00.000Z" }, compare: { id: "b", created_at: "2026-10-27T12:00:00.000Z", expires_at: "2026-11-26T12:00:00.000Z" },
      scan: { engines: [{ engine: "gemini", presence: "both", base: snap, compare: snap, delta: null, excerpt_diff: PAYLOADS.map((p, i) => ({ op: (["equal", "insert", "delete"] as const)[i % 3], text: `⟦diff-${i}⟧${p}` })), excerpt_diff_truncated: false }] },
      audit: null, credits_charged: 0, reopened: false, not_tracked: true, not_tracked_note: "Not tracked.", did_not_check: "Nothing was re-captured.", statement: "Two stored snapshots.",
    } as unknown as CompareRunsResult;
    render(<CompareResultView result={result} tz="UTC" />);
    expect(shown(PAYLOADS.map((_, i) => `diff-${i}`))).toHaveLength(PAYLOADS.length);
    expect(smuggled()).toEqual([]);
    noScriptRan();
  });

  it("STORY-110 AC5 (the check can fail): a surface that interpreted the payload would be caught by the same inspection", () => {
    const host = document.createElement("div");
    host.innerHTML = '<img src=x onerror="window.__xss=1"><a href="javascript:alert(1)">x</a><mark data-x="1">m</mark>';
    document.body.appendChild(host);
    const bad = smuggled.bind(null);
    expect(() => bad()).toThrow(); // the element census (an <img> is not one of ours) fails first
    host.remove();
    host.innerHTML = '<a href="javascript:alert(1)" onclick="x()">x</a><mark data-x="1">m</mark>';
    document.body.appendChild(host);
    const found = bad();
    expect(found).toEqual(expect.arrayContaining(["a[onclick]", "a[href=javascript:alert(1)]", "mark[data-x]"]));
    host.remove();
  });
});

// A census so the list above cannot silently fall behind: every component that reads an engine-supplied text field must be named here.
describe("STORY-110 AC5: every component that reads engine text is covered", () => {
  const ROOT = join(__dirname, "..");
  const walk = (d: string): string[] => readdirSync(d).flatMap((e) => (statSync(join(d, e)).isDirectory() ? walk(join(d, e)) : e.endsWith(".tsx") ? [join(d, e)] : []));
  // The fields engine text arrives in. A new field name belongs in this list the day it appears in a contract.
  const ENGINE_TEXT = /raw_response|\.excerpt\b|excerpt_diff|matched_alias|negative_reasons|evidence_char|\.cited_domain|\bm\.span\b|\.also_mentioned|\.span\b|evidence_text/;
  const COVERED: Record<string, string> = {
    "components/prompts/LiveAnswerDrawer.tsx": "the Live Answer drawer",
    "components/prompts/HighlightedText.tsx": "tests/story-091-highlight-adversarial.test.tsx",
    "components/competitors/SideBySide.tsx": "the side-by-side compare",
    "components/tools/RunResult.tsx": "Visibility Scan, Competitor Finder and Prompt Research results",
    "components/tools/CompareRuns.tsx": "the Compare Runs excerpt diff",
    "components/geo/Analyses.tsx": "the GEO sentiment mentions",
  };
  it("STORY-110 AC5: no component reads an engine-text field without a surface test above (the default is to report)", () => {
    const readers = walk(join(ROOT, "components")).map((f) => f.slice(ROOT.length + 1)).filter((f) => ENGINE_TEXT.test(readFileSync(join(ROOT, f), "utf8")));
    const unlisted = readers.filter((f) => !(f in COVERED));
    expect(unlisted, "a component renders engine text and no adversarial test names it").toEqual([]);
    for (const f of Object.keys(COVERED)) expect(statSync(join(ROOT, f)).isFile()).toBe(true);
  });
});
