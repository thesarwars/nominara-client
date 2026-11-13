import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PromptResearch } from "@/components/tools/PromptResearch";
import { RunResult } from "@/components/tools/RunResult";
import type { ApiToolRunDetail } from "@/lib/api/contract";
import { toolRunDetailView } from "@/lib/api/tool-runs";
import { mount, ok, shell } from "./helpers/story-095";

// STORY-080, client side: the Prompt Research screen on the contract nominara-api serves (contracts/tools/prompt-research.schema.ts).
// Discover returns candidates and stores nothing; Keep charges per prompt kept; Run is accepted (202) and answered by the worker, so the
// screen polls the stored run until it settles. Scenarios 2, 5 (API side), 8 (schema walk) and 14 (fact tables) are asserted in the API repo;
// the client assertions for 5, 8 are noted on their tests.
const useShell = vi.fn();
const t = { discoverPrompts: vi.fn(), keepPrompts: vi.fn(), startPromptResearch: vi.fn(), estimatePromptResearch: vi.fn(), getToolRun: vi.fn(), convertRun: vi.fn() };
vi.mock("@/components/shell/useShell", () => ({ useShell: () => useShell() }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), useWorkspaceTimezone: () => "UTC", useWalletSink: () => undefined }));
vi.mock("@/lib/api/tools", () => ({
  discoverPrompts: (...a: unknown[]) => t.discoverPrompts(...a),
  keepPrompts: (...a: unknown[]) => t.keepPrompts(...a),
  startPromptResearch: (...a: unknown[]) => t.startPromptResearch(...a),
  estimatePromptResearch: (...a: unknown[]) => t.estimatePromptResearch(...a),
  getToolRun: (...a: unknown[]) => t.getToolRun(...a),
  convertRun: (...a: unknown[]) => t.convertRun(...a),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/feedback/toast", () => ({ useToasts: (sel: (s: { push: () => void }) => unknown) => sel({ push: vi.fn() }) }));

const ARCHETYPES = ["recommendation", "head_to_head", "alternatives", "use_case_fit", "pricing_value", "integration_capability", "objection_risk", "migration_switching", "compliance_security", "scale_fit", "vertical_fit", "feature_specific", "implementation_effort", "support_quality", "buyer_shortlist"];
const discovered = (generated = 15) => ({
  candidates: Array.from({ length: generated }, (_, i) => ({ text: `Prompt ${i}?`, archetype: ARCHETYPES[i % 15], priority: i < 3 })),
  requested: 15,
  generated,
  credits_charged: 0,
  keep: { credits_per_prompt: 1, unavailable_reason: null, max_per_save: 15 },
  not_tracked: true,
  did_not_check: "Only the prompts you selected, asked once; no tracked history, no competitor set, and no volume data.",
});
const ENGINES = [{ engine_key: "perplexity", display_name: "Perplexity" }, { engine_key: "chatgpt", display_name: "ChatGPT" }];
/** The free paired estimate the API serves, recomputed for the count asked about (NFR-API-11). */
const estimate = (perPrompt = 1) => (mode: "keep" | "run", count: number) => {
  const max = mode === "run" ? 10 : 15;
  const engines = mode === "run" ? ENGINES : [];
  const unit = mode === "run" ? 5 : perPrompt;
  const units = mode === "run" ? count * engines.length : count;
  const total = units * unit;
  return ok({ mode, prompt_count: count, max_prompts: max, within_cap: count <= max, engines, unit: mode === "run" ? "answer" : "prompt_kept", credits_per_unit: unit, units, total_credits: total, wallet: { available: 34, available_after: 34 - total, shortfall: Math.max(0, total - 34) }, not_tracked: true, not_tracked_note: "Not tracked" });
};

const NOTE = "Not tracked — this result is not scored into any project.";
const DNC = "Only the prompts you selected, asked once; no tracked history, no competitor set, and no volume data.";
const runResult = (over: Record<string, unknown> = {}) => ({
  schema_version: 1,
  mode: "run",
  prompts: ["best crm?", "crm for startups?"],
  answers: { asked: 4, answered: 4, failed: 0 },
  entities: [{ name: "HubSpot", answers_named: 9, share_of_answer: 0.45 }, { name: "Zoho", answers_named: 6, share_of_answer: 0.3 }],
  also_mentioned: [{ name: "Streak", answers_named: 1 }],
  also_mentioned_threshold: 3,
  domains: [{ domain: "g2.com", citations: 7, answers_cited: 4 }, { domain: "capterra.com", citations: 3, answers_cited: 2 }],
  engines: [{ engine: "perplexity", answered: 2, failed: 0 }, { engine: "chatgpt", answered: 2, failed: 0 }],
  engine_failures: [],
  estimated: true,
  ...over,
});
/** A stored Prompt Research run as GET /v1/tools/runs/{id} returns it, mapped to the view the screen renders. */
function stored(over: { status?: string; credits?: number; result?: unknown; prompts?: string[] } = {}) {
  const result = over.result === undefined ? runResult() : over.result;
  return toolRunDetailView({
    id: "22222222-2222-4222-8222-222222222222",
    tool_key: "prompt_research",
    status: over.status ?? "completed",
    created_by: null,
    created_at: "2026-10-27T12:00:00.000Z",
    expires_at: "2026-11-26T12:00:00.000Z",
    pinned: false,
    inputs: { brand_name: null, brand_url: null, target_url: null, query_text: null, prompt_texts: over.prompts ?? ["best crm?", "crm for startups?"], engine_keys: ["perplexity", "chatgpt"], locale: "en-US" },
    headline: { sov_estimate: null, citation_count: null, sentiment_label: null, brand_present: null, aux_score: null, entities_found: 2, pages_scanned: null, items_kept: null },
    engines_succeeded: over.status === "failed" ? [] : ["perplexity", "chatgpt"],
    engines_failed: [],
    credits_charged: over.credits ?? 20,
    duration_ms: null,
    cache_layer: "live",
    error_code: null,
    diff_base_run_id: null,
    diff_compare_run_id: null,
    converted_project_id: null,
    converted_at: null,
    presentation: { not_tracked: true, not_tracked_note: NOTE, did_not_check: DNC, estimated_fields: ["sov_estimate", "entities_found"] },
    expired: null,
    result,
    conversion: { state: "available", reason: null, credits: 0, prefill: { project_name: null, root_url: null, prompts: over.prompts ?? ["best crm?", "crm for startups?"], competitors: [] } },
  } as unknown as ApiToolRunDetail);
}
const keptRun = () => stored({ credits: 3, result: { schema_version: 1, mode: "keep", prompts: ["Prompt 0?", "Prompt 1?", "Prompt 2?"], kept_count: 3, credits_per_prompt: 1 }, prompts: ["Prompt 0?", "Prompt 1?", "Prompt 2?"] });
const accepted = (over: Record<string, unknown> = {}) => ok({ tool_run_id: "22222222-2222-4222-8222-222222222222", status: "running", prompts: 2, engines: ["perplexity", "chatgpt"], answers: 4, credits: { charged: 20, per_answer: 5, available_after: 14 }, poll: { run: "/v1/tools/runs/22222222-2222-4222-8222-222222222222" }, not_tracked: true, did_not_check: DNC, ...over });

beforeEach(() => {
  useShell.mockReturnValue(shell({ projects: { data: [{ slug: "acme", name: "Acme" }] } }));
  t.estimatePromptResearch.mockImplementation(async (m: "keep" | "run", c: number) => estimate()(m, c));
  t.discoverPrompts.mockResolvedValue(ok(discovered()));
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

async function discover() {
  const view = mount(<PromptResearch pollMs={5} />);
  fireEvent.change(screen.getByLabelText(/Brand or topic/), { target: { value: "crm" } });
  fireEvent.click(screen.getByRole("button", { name: /Discover 15 prompts — free/ }));
  await screen.findByText("Prompt 0?");
  return view;
}
const pick = (i: number) => fireEvent.click(screen.getByLabelText(`Prompt ${i}?`));
const runBtn = () => screen.getByRole("button", { name: /^Run/ });
const keepBtn = () => screen.getByRole("button", { name: /^Keep/ });

describe("STORY-080 client: Discover", () => {
  it("STORY-080 scenario 1 (FR-TL-01a): discover shows the 15 archetype-labelled prompts and sends the topic and optional brand as the contract names them", async () => {
    await discover();
    expect(t.discoverPrompts).toHaveBeenCalledWith("crm", null);
    expect(screen.getAllByRole("checkbox")).toHaveLength(15);
    expect(screen.getByText("pricing value")).toBeTruthy();
    expect(screen.queryByText(/of 15 — /)).toBeNull();
  });

  it("STORY-080 scenario 1 (FR-TL-01a): a thin context that yields fewer than 15 says so rather than implying a full set", async () => {
    t.discoverPrompts.mockResolvedValue(ok(discovered(9)));
    await discover();
    expect(screen.getAllByRole("checkbox")).toHaveLength(9);
    expect(screen.getByText(/9 of 15 — not enough context to fill every archetype/)).toBeTruthy();
  });

  it("STORY-080 scenario 3 (FR-TL-01b): generating and then discarding charges nothing — no keep and no run request, and the copy says so", async () => {
    await discover();
    expect(screen.getByText(/Discarding is free/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Discard these/ }));
    expect(screen.queryByText("Prompt 0?")).toBeNull();
    expect(t.keepPrompts).not.toHaveBeenCalled();
    expect(t.startPromptResearch).not.toHaveBeenCalled();
  });
});

describe("STORY-080 client: Keep", () => {
  it("STORY-080 scenario 4 (FR-TL-01c): keeping a subset states the per-prompt arithmetic from the estimate, then sends exactly the kept prompts with the figure shown", async () => {
    t.keepPrompts.mockResolvedValue(ok({ tool_run_id: "22222222-2222-4222-8222-222222222222", kept_count: 3, credits_per_prompt: 1, credits_charged: 3, prompts: ["Prompt 0?", "Prompt 1?", "Prompt 2?"], convert_endpoint: "/v1/tools/runs/22222222-2222-4222-8222-222222222222/convert", not_tracked: true, did_not_check: DNC }));
    t.getToolRun.mockResolvedValue(ok(keptRun()));
    await discover();
    await screen.findByText(/Keep: 0 prompts × 1 credit = free/);
    pick(0);
    pick(1);
    pick(2);
    await waitFor(() => expect(screen.getByText(/Keep: 3 prompts × 1 credit = 3 credits/)).toBeTruthy());
    expect(t.estimatePromptResearch).toHaveBeenCalledWith("keep", 3);
    await waitFor(() => expect(keepBtn()).toBeEnabled());
    expect(keepBtn().textContent).toMatch(/3 credits/);
    fireEvent.click(keepBtn());
    await waitFor(() => expect(t.keepPrompts).toHaveBeenCalledTimes(1));
    expect(t.keepPrompts.mock.calls[0]![0]).toEqual(["Prompt 0?", "Prompt 1?", "Prompt 2?"]);
    expect(t.keepPrompts.mock.calls[0]![2]).toBe(3);
    await screen.findByText(/Kept 3 prompts — charged 3 credits/);
  });

  it("STORY-080 scenario 5 (FR-TL-01c): the keep price is whatever the estimate says per prompt — nothing in the screen carries its own rate", async () => {
    t.estimatePromptResearch.mockImplementation(async (m: "keep" | "run", c: number) => estimate(2)(m, c));
    await discover();
    pick(0);
    pick(1);
    await waitFor(() => expect(screen.getByText(/Keep: 2 prompts × 2 credits = 4 credits/)).toBeTruthy());
    await waitFor(() => expect(keepBtn().textContent).toMatch(/4 credits/));
  });

  it("STORY-080 scenario 15 (FR-TL-01h): converting kept prompts says they are not charged again, and sends no keep request", async () => {
    mount(<RunResult run={keptRun()} tz="UTC" />);
    expect(screen.getByText(/Kept 3 prompts/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Convert into a tracking project/ }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toMatch(/not charged again/);
    expect(dialog.textContent).toContain("Prompt 0?");
    expect(t.keepPrompts).not.toHaveBeenCalled();
  });
});

describe("STORY-095 AC21 (scenario 19): kept prompts leave the screen as text", () => {
  it("STORY-095 scenario 19 (FR-TL-01h): the export is a prompts.txt of exactly the kept prompts, one per line, and exporting charges and keeps nothing", async () => {
    t.keepPrompts.mockResolvedValue(ok({ tool_run_id: "22222222-2222-4222-8222-222222222222", kept_count: 2, credits_per_prompt: 1, credits_charged: 2, prompts: ["Prompt 0?", "Prompt 2?"], convert_endpoint: "/v1/tools/runs/22222222-2222-4222-8222-222222222222/convert", not_tracked: true, did_not_check: DNC }));
    await discover();
    expect(screen.queryByRole("button", { name: /Export kept prompts/ })).toBeNull();
    pick(0);
    pick(2);
    await waitFor(() => expect(keepBtn()).toBeEnabled());
    fireEvent.click(keepBtn());
    await waitFor(() => expect(t.keepPrompts).toHaveBeenCalledTimes(1));
    const clicked: { href: string; download: string }[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ href: this.href, download: this.download });
    });
    fireEvent.click(await screen.findByRole("button", { name: /Export kept prompts/ }));
    click.mockRestore();
    expect(clicked).toHaveLength(1);
    expect(clicked[0]!.download).toBe("prompts.txt");
    expect(decodeURIComponent(clicked[0]!.href.replace(/^data:text\/plain;charset=utf-8,/, ""))).toBe("Prompt 0?\nPrompt 2?");
    expect(t.keepPrompts).toHaveBeenCalledTimes(1);
  });
});

describe("STORY-080 client: Run — estimate, cap, progress", () => {
  it("STORY-080 scenario 7 (FR-TL-01c): every selection change recomputes the estimate; the control is disabled while it does, then restates the total", async () => {
    await discover();
    expect(runBtn()).toBeDisabled();
    pick(0);
    expect(runBtn()).toBeDisabled();
    expect(runBtn().textContent).toMatch(/calculating price/);
    await waitFor(() => expect(runBtn()).toBeEnabled());
    expect(runBtn().textContent).toMatch(/10 credits/);
    expect(screen.getByText(/Run: 1 prompt × 2 engines × 5 credits = 10 credits/)).toBeTruthy();
    pick(1);
    await waitFor(() => expect(runBtn().textContent).toMatch(/20 credits/));
    expect(screen.getByText(/Run: 2 prompts × 2 engines × 5 credits = 20 credits/)).toBeTruthy();
    expect(t.estimatePromptResearch.mock.calls.filter((c) => c[0] === "run").map((c) => c[1])).toEqual(expect.arrayContaining([0, 1, 2]));
  });

  it("STORY-080 scenario 6 (FR-TL-01d): above the per-run cap the run control is refused with the limit named, while keeping up to 15 still works", async () => {
    await discover();
    for (let i = 0; i < 11; i++) pick(i);
    await waitFor(() => expect(screen.getByText(/A run asks at most 10 prompts — clear 1 to run/)).toBeTruthy());
    expect(runBtn()).toBeDisabled();
    expect(runBtn()).toHaveAccessibleDescription(/at most 10 prompts/);
    await waitFor(() => expect(keepBtn()).toBeEnabled());
    expect(t.startPromptResearch).not.toHaveBeenCalled();
  });

  it("STORY-080 scenario 7 (FR-TL-01c): the run is started with the selected prompts and the total the control showed, then progress is shown and polled until the stored run settles", async () => {
    t.startPromptResearch.mockResolvedValue(accepted());
    t.getToolRun.mockResolvedValueOnce(ok({ ...stored(), settling: true, noResult: false, status: "running" })).mockResolvedValue(ok(stored()));
    await discover();
    pick(0);
    pick(1);
    await waitFor(() => expect(runBtn().textContent).toMatch(/20 credits/));
    fireEvent.click(runBtn());
    await waitFor(() => expect(t.startPromptResearch).toHaveBeenCalledTimes(1));
    expect(t.startPromptResearch.mock.calls[0]![0]).toEqual(["Prompt 0?", "Prompt 1?"]);
    expect(t.startPromptResearch.mock.calls[0]![1]).toBe(20);
    expect(t.startPromptResearch.mock.calls[0]![2]).toMatch(/^pr-run-/);
    const progress = await screen.findByRole("status");
    expect(progress.textContent).toMatch(/Asking 4 answers/);
    expect(progress.textContent).toMatch(/Perplexity, ChatGPT/);
    expect(progress.textContent).toMatch(/20 credits charged/);
    await screen.findByRole("table");
    expect(t.getToolRun.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/Asking 4 answers/)).toBeNull();
  });

  it("STORY-080: a refused run (402) shows the in-place remedy and re-reads the estimate", async () => {
    t.startPromptResearch.mockResolvedValue({ ok: false, status: 402, error: { code: "insufficient_credits", message: "short", details: { required: 20, available: 5, packs: [] }, request_id: "r" }, wallet: null });
    await discover();
    pick(0);
    pick(1);
    await waitFor(() => expect(runBtn()).toBeEnabled());
    const before = t.estimatePromptResearch.mock.calls.length;
    fireEvent.click(runBtn());
    await screen.findByText(/Short by 15 credits/);
    await waitFor(() => expect(t.estimatePromptResearch.mock.calls.length).toBeGreaterThan(before));
  });
});

describe("STORY-080 client: Run — the result", () => {
  it("STORY-080 scenario 10 (FR-TL-01e): entities are ranked by share of answer with the feeding domains alongside, as estimates", () => {
    const { container } = mount(<RunResult run={stored()} tz="UTC" />);
    const rows = [...container.querySelectorAll("tbody tr")];
    expect(rows.map((r) => r.querySelector("td:nth-child(2)")!.textContent)).toEqual(["HubSpot", "Zoho"]);
    expect(rows[0]!.textContent).toContain("≈ 45.0%");
    expect(rows[0]!.textContent).toContain("9");
    const domains = screen.getByRole("region", { name: "Feeding domains" });
    expect(within(domains).getByText("g2.com").closest("li")!.textContent).toMatch(/7 citations.*4 answers/);
    expect(within(domains).getByText("capterra.com")).toBeTruthy();
    expect(container.textContent).toContain(NOTE);
    expect(container.textContent).toContain(DNC);
  });

  it("STORY-080 scenario 8 (FR-TL-01e): the rendering is brand-agnostic — every row identical in treatment, no mark or ownership attribute, no 'your' wording", () => {
    const { container } = mount(<RunResult run={stored()} tz="UTC" />);
    const rows = [...container.querySelectorAll("tbody tr")];
    expect(new Set(rows.map((r) => r.className)).size).toBe(1);
    expect(container.querySelectorAll("mark, [aria-current], [data-brand], [data-own]")).toHaveLength(0);
    expect(container.textContent).not.toMatch(/your brand|\byour\b/i);
  });

  it("STORY-080 scenario 9 (FR-TL-01e): where a name is absent from every answer the absence is stated, not left to be inferred", () => {
    mount(<RunResult run={stored()} tz="UTC" />);
    expect(screen.getByText(/A name that is not listed here was not named in any of these answers/)).toBeTruthy();
  });

  it("STORY-080 scenario 9 (FR-TL-01e): a run in which no entity reaches the threshold says so instead of rendering an empty table", () => {
    const { container } = mount(<RunResult run={stored({ result: runResult({ entities: [], also_mentioned: [{ name: "Streak", answers_named: 1 }] }) })} tz="UTC" />);
    expect(container.querySelector("table")).toBeNull();
    expect(screen.getByText(/No entity was named in at least 3 answers/)).toBeTruthy();
  });

  it("STORY-080 scenario 11 (FR-TL-01f): an entity below the threshold is in the collapsed also-mentioned group, never in the ranked table", () => {
    const { container } = mount(<RunResult run={stored()} tz="UTC" />);
    expect(container.querySelector("table")!.textContent).not.toContain("Streak");
    const group = container.querySelector("details")!;
    expect(group.hasAttribute("open")).toBe(false);
    expect(group.querySelector("summary")!.textContent).toMatch(/fewer than 3 answers \(1\)/);
    expect(group.textContent).toContain("Streak");
  });

  it("STORY-080 scenario 12 (FR-TL-01i): a run where every engine failed is shown refunded in full, with nothing charged", () => {
    mount(<RunResult run={stored({ status: "failed", credits: 0, result: null })} tz="UTC" />);
    expect(screen.getByText("This run did not complete")).toBeTruthy();
    expect(screen.getByText(/Refunded in full/)).toBeTruthy();
    expect(screen.queryByText(/^Charged/)).toBeNull();
  });

  it("STORY-080 scenario 13 (FR-TL-01i): a partial run is charged in full and says so, names the engine that failed and the prompt it failed on, and the engines list gives glyph plus text", () => {
    const failed = runResult({
      answers: { asked: 4, answered: 3, failed: 1 },
      engines: [{ engine: "perplexity", answered: 2, failed: 0 }, { engine: "chatgpt", answered: 1, failed: 1 }],
      engine_failures: [{ engine: "chatgpt", prompt_index: 1, code: "engine_timeout", reason: "The engine did not answer in time." }],
    });
    const { container } = mount(<RunResult run={stored({ status: "partial", credits: 20, result: failed })} tz="UTC" />);
    const banner = screen.getByRole("alert");
    expect(banner.textContent).toMatch(/1 of 4 answers did not come back/);
    expect(banner.textContent).toMatch(/Charged 20 credits in full/);
    expect(banner.textContent).toMatch(/ChatGPT/);
    expect(banner.textContent).toMatch(/crm for startups\?/);
    expect(banner.textContent).toMatch(/did not answer in time/);
    expect(screen.getByText("partial")).toBeTruthy();
    const row = within(container.querySelector("[aria-label='Engines']") as HTMLElement).getByText("ChatGPT").closest("li")!;
    expect(row.textContent).toMatch(/1 answered, 1 failed/);
    expect(row.querySelector("svg")).toBeTruthy();
  });

  it("STORY-080 scenario 13 (FR-TL-01i): an engine that failed on every prompt is named as such", () => {
    const failed = runResult({
      answers: { asked: 4, answered: 2, failed: 2 },
      engine_failures: [{ engine: "chatgpt", prompt_index: null, code: "engine_unavailable", reason: "The engine is unavailable." }],
    });
    mount(<RunResult run={stored({ status: "partial", credits: 20, result: failed })} tz="UTC" />);
    expect(screen.getByRole("alert").textContent).toMatch(/ChatGPT — every prompt: The engine is unavailable/);
  });
});
