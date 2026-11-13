import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useSyncExternalStore } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * STORY-091, the matrix half. Each test is named with its scenario number from the story. The wrappers in
 * lib/api are mocked (their wire shape is covered elsewhere); the navigation mock is a real in-memory URL so
 * "reload" is a fresh mount against the URL that the first mount wrote.
 */
const nav = vi.hoisted(() => {
  const subs = new Set<() => void>();
  return { subs, url: new URL("http://app.test/p/acme/prompts?tf=30d"), replace: null as unknown as ReturnType<typeof vi.fn> };
});
vi.mock("next/navigation", () => {
  const snapshot = () => nav.url.href;
  const subscribe = (f: () => void) => (nav.subs.add(f), () => void nav.subs.delete(f));
  nav.replace = vi.fn((to: string) => {
    nav.url = new URL(to, "http://app.test");
    nav.subs.forEach((f) => f());
  });
  return {
    useRouter: () => ({ replace: nav.replace, push: vi.fn(), refresh: vi.fn() }),
    usePathname: () => (useSyncExternalStore(subscribe, snapshot, snapshot), nav.url.pathname),
    useSearchParams: () => (useSyncExternalStore(subscribe, snapshot, snapshot), new URLSearchParams(nav.url.search)),
    useParams: () => ({ project: "acme" }),
  };
});

const q = (data: unknown) => ({ data, isLoading: false, isError: false });
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({ me: q({ active_workspace_id: "w1", timezone: "UTC", user: { user_id: "u1" } }), ws: "w1", ents: q({ plan_key: "business", entitlements: {} }), wallet: q({ available: 100 }), projects: q([{ id: "p1", slug: "acme", name: "Acme", prompts_active: 3, status: "active" }]), zeroProjectTier: false, projectsMax: 10 }),
}));
vi.mock("@/lib/session", async (orig) => ({
  ...(await orig<object>()),
  useWorkspaces: () => q([{ workspace_id: "w1", role: "owner" }]),
  useWorkspaceTimezone: () => "UTC",
}));

const api = vi.hoisted(() => ({
  getMatrix: vi.fn(),
  listPrompts: vi.fn(),
  getDisplacements: vi.fn(),
  getTopics: vi.fn(),
  renameTopic: vi.fn(),
  getEngineStatus: vi.fn(),
  getResult: vi.fn(),
}));
const ok = <T,>(data: T) => ({ ok: true as const, status: 200, data, wallet: null });
vi.mock("@/lib/api/prompts", async (orig) => ({ ...(await orig<object>()), getMatrix: api.getMatrix, listPrompts: api.listPrompts, getDisplacements: api.getDisplacements, renameTopic: api.renameTopic, getResult: api.getResult }));
vi.mock("@/lib/api/projects", async (orig) => ({ ...(await orig<object>()), getTopics: api.getTopics }));
vi.mock("@/lib/api/engines", () => ({ getEngineStatus: api.getEngineStatus }));

import { PromptsSection } from "@/components/prompts/PromptsSection";

type Cell = Record<string, unknown>;
const cell = (engine_key: string, over: Cell = {}): Cell => ({
  engine_key, result_id: `r-${engine_key}`, status: "parsed", error_code: null, captured_at: "2026-10-27T10:00:00Z", last_success_at: null, cache_layer: "live",
  brand_present: true, brand_rank_position: 1, sov: 0.5, sentiment_label: "positive", cache_age_ms: null, data_source: "live", ...over,
});
const row = (prompt_id: string, text: string, cells: Cell[], over: Cell = {}) => ({ prompt_id, text, intent_archetype: "recommendation", funnel_stage: "consideration", is_priority: false, cells, ...over });
const absent = { brand_present: false, brand_rank_position: null, sov: 0, sentiment_label: "absent" };
const failed = { status: "failed", error_code: "engine_timeout", brand_present: null, brand_rank_position: null, sov: null, sentiment_label: null, last_success_at: "2026-10-20T09:00:00Z" };
const MATRIX = {
  project_id: "p1", timeframe: "30d", engine_keys: ["gemini", "chatgpt"], engines: [{ engine_key: "gemini", data_source: "live" }, { engine_key: "chatgpt", data_source: "live" }],
  prompts: [
    row("a", "present on both", [cell("gemini"), cell("chatgpt", { sov: 0.25, brand_rank_position: 2 })]),
    row("b", "absent on gemini only", [cell("gemini", absent), cell("chatgpt", failed)], { intent_archetype: "pricing_value" }),
    row("c", "cached answer", [cell("gemini", { status: "skipped", cache_layer: "l1", cache_age_ms: 7_200_000 }), cell("chatgpt", { status: "pending", result_id: null, brand_present: null, brand_rank_position: null, sov: null, sentiment_label: null })]),
    row("e", "present, other engine failed", [cell("gemini"), cell("chatgpt", failed)]),
    row("d", "never captured", [cell("gemini", failed), cell("chatgpt", failed)], { is_priority: true }),
  ],
};
const item = (id: string, over: Cell = {}) => ({ id, text: id, status: "active", paused_by_downgrade_at: null, generation_source: "generated", cluster_id: null, stability_score: null, ...over });
function setup(over: { matrix?: unknown; list?: unknown; disp?: unknown; topics?: unknown; engines?: unknown } = {}) {
  api.getMatrix.mockResolvedValue(ok(over.matrix ?? MATRIX));
  api.listPrompts.mockResolvedValue(ok(over.list ?? { prompts: [item("a"), item("b"), item("c"), item("d")], summary: { active: 4, paused: 0, archived: 2, cap: 10 } }));
  api.getDisplacements.mockResolvedValue(ok(over.disp ?? []));
  api.getTopics.mockResolvedValue(ok(over.topics ?? []));
  api.getEngineStatus.mockResolvedValue(ok(over.engines ?? { engines: [], generated_at: "2026-10-27T12:00:00Z" }));
}
const mount = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PromptsSection /></QueryClientProvider>);
const rowOf = (text: string) => screen.getByText(`“${text}”`).closest("tr")!;

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  nav.url = new URL("http://app.test/p/acme/prompts?tf=30d");
  localStorage.clear();
});
afterEach(cleanup);

describe("STORY-091 matrix", () => {
  it("STORY-091 s1: a page renders from ONE matrix request carrying the timeframe and engines", async () => {
    setup();
    mount();
    await screen.findByRole("table", { name: "Prompt matrix" });
    expect(api.getMatrix).toHaveBeenCalledTimes(1);
    expect(api.getMatrix.mock.calls[0]![1]).toMatchObject({ timeframe: "30d" });
  });

  it("STORY-091 s2: present, absent, failed, cached and not-yet-captured are five different readings, and absent is not failed", async () => {
    setup();
    mount();
    await screen.findByRole("table", { name: "Prompt matrix" });
    const present = within(rowOf("present on both")).getAllByRole("button")[0]!;
    const absentCell = within(rowOf("absent on gemini only")).getAllByRole("button")[0]!;
    const cached = within(rowOf("cached answer")).getAllByRole("button")[0]!;
    const failedCell = rowOf("absent on gemini only").querySelectorAll("td")[2]!;
    const pending = rowOf("cached answer").querySelectorAll("td")[2]!;
    const labels = [present.getAttribute("aria-label"), absentCell.getAttribute("aria-label"), cached.getAttribute("aria-label"), failedCell.textContent, pending.textContent];
    expect(new Set(labels).size).toBe(5);
    expect(absentCell.getAttribute("aria-label")).toMatch(/not mentioned/i);
    expect(failedCell.textContent).toMatch(/capture failed/i);
    expect(failedCell.textContent).not.toMatch(/not mentioned/i);
    expect(absentCell.textContent).not.toMatch(/failed/i);
    expect(failedCell.querySelector("button")).toBeNull(); // nothing to open: there is no answer
  });

  it("STORY-091 s3: a cached cell shows its true capture age and the real capture time", async () => {
    setup();
    mount();
    await screen.findByRole("table", { name: "Prompt matrix" });
    const cached = within(rowOf("cached answer")).getAllByRole("button")[0]!;
    expect(cached.getAttribute("aria-label")).toMatch(/cached 2h/);
    expect(cached.getAttribute("title")).toMatch(/Captured Oct 27, 10:00/);
  });

  it("STORY-091 s2: a failed capture does not lower the row's presence, and a row with nothing measured shows a dash, never 0", async () => {
    setup();
    mount();
    await screen.findByRole("table", { name: "Prompt matrix" });
    // row a: present on 2 of 2 measured = 1.00; row b: absent on 1 measured cell, the failed one is unknown = 0.00, not 0/2
    expect(within(rowOf("present on both")).getByText("1.00")).toBeTruthy();
    // row e: present on the one engine that answered; the failed one is unknown, so 1/1 and not 1/2
    expect(within(rowOf("present, other engine failed")).getByText("1.00")).toBeTruthy();
    expect(within(rowOf("absent on gemini only")).getByText("0.00")).toBeTruthy();
    // row d: both failed -> unknown
    const d = rowOf("never captured").querySelectorAll("td");
    expect(d[d.length - 2]!.textContent).toBe("—");
    // row c: one cached answer (present), one pending: 1.00 from the one answer
    expect(within(rowOf("cached answer")).getByText("1.00")).toBeTruthy();
  });

  it("STORY-091 s2 (AC5, flags): a parsed refusal is told from any other absence by the cell's own flags: it reads 'refused to answer', not 'not mentioned' or 'not measured', and still counts in the row's denominator", async () => {
    const refused = { ...absent, flags: ["engine_refused_to_answer"] };
    const m = { ...MATRIX, prompts: [row("r", "one refused one present", [cell("gemini", refused), cell("chatgpt", { flags: [] })]), row("q", "plain absence", [cell("gemini", { ...absent, flags: [] }), cell("chatgpt")])] };
    setup({ matrix: m });
    mount();
    await screen.findByRole("table", { name: "Prompt matrix" });
    const refusedCell = within(rowOf("one refused one present")).getAllByRole("button")[0]!;
    expect(refusedCell.getAttribute("aria-label")).toMatch(/engine refused to answer/i);
    expect(refusedCell.getAttribute("aria-label")).not.toMatch(/not mentioned|not measured/i);
    expect(refusedCell.textContent).toMatch(/refused/);
    // 1 present of 2 measured = 0.50, not 1/1: a refusal is a measured absence
    expect(within(rowOf("one refused one present")).getByText("0.50")).toBeTruthy();
    // An absence with no refusal flag still reads as not mentioned.
    const plain = within(rowOf("plain absence")).getAllByRole("button")[0]!;
    expect(plain.getAttribute("aria-label")).toMatch(/not mentioned/i);
  });

  it("STORY-091 s4 (AC5): each cell says where the brand sits in the answer (position class), for a screen reader and on hover; a cell with none says nothing of it", async () => {
    const m = { ...MATRIX, prompts: [row("p", "placed", [cell("gemini", { position_class: "recommendation" }), cell("chatgpt", { position_class: null })])] };
    setup({ matrix: m });
    mount();
    await screen.findByRole("table", { name: "Prompt matrix" });
    const [a, b] = within(rowOf("placed")).getAllByRole("button");
    expect(a!.getAttribute("aria-label")).toMatch(/placed as a recommendation clause/i);
    expect(b!.getAttribute("aria-label")).not.toMatch(/placed as/i);
  });

  it("STORY-091 s4 (AC5): the position-class filter narrows the matrix to prompts where the brand is placed that way on some engine, is written to the URL, and a fresh mount reproduces it", async () => {
    const m = {
      ...MATRIX,
      prompts: [
        row("a", "recommended on gemini", [cell("gemini", { position_class: "recommendation" }), cell("chatgpt", { position_class: "ranked" })]),
        row("b", "only ranked", [cell("gemini", { position_class: "ranked" }), cell("chatgpt", { position_class: "ranked" })]),
        row("c", "no placement", [cell("gemini", absent), cell("chatgpt", failed)]),
      ],
    };
    setup({ matrix: m });
    const first = mount();
    await screen.findByRole("table", { name: "Prompt matrix" });
    const select = screen.getByLabelText("Position class") as HTMLSelectElement;
    expect(select.disabled).toBe(false);
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual(["Position class", "Recommendation clause", "Ranked", "Neutral list", "Also consider", "Caveat"]);
    await userEvent.setup().selectOptions(select, "recommendation");
    expect(nav.url.searchParams.get("position")).toBe("recommendation");
    const shown = () => screen.getAllByText(/^“/).map((e) => e.textContent);
    expect(shown()).toEqual(["“recommended on gemini”"]);
    const url = nav.url.href;
    first.unmount();
    localStorage.clear();
    nav.url = new URL(url);
    mount();
    await screen.findByRole("table", { name: "Prompt matrix" });
    expect((screen.getByLabelText("Position class") as HTMLSelectElement).value).toBe("recommendation");
    expect(shown()).toEqual(["“recommended on gemini”"]);
  });

  it("STORY-091 s4: every filter and the sort are written to the URL, and a fresh mount from that URL reproduces the view", async () => {
    setup();
    const first = mount();
    await screen.findByRole("table", { name: "Prompt matrix" });
    const user = userEvent.setup();
    await user.selectOptions(screen.getByLabelText("Presence"), "absent");
    await user.selectOptions(screen.getByLabelText("Intent"), "pricing_value");
    await user.selectOptions(screen.getByLabelText("Sort"), "alpha");
    const sp = nav.url.searchParams;
    expect([sp.get("presence"), sp.get("intent"), sp.get("sort")]).toEqual(["absent", "pricing_value", "alpha"]);
    const shown = () => screen.getAllByText(/^“/).map((e) => e.textContent);
    expect(shown()).toEqual(["“absent on gemini only”"]);
    const url = nav.url.href;
    first.unmount();
    localStorage.clear(); // a recipient has no local memory: the URL alone must carry the view
    nav.url = new URL(url);
    mount();
    await screen.findByRole("table", { name: "Prompt matrix" });
    expect((screen.getByLabelText("Presence") as HTMLSelectElement).value).toBe("absent");
    expect((screen.getByLabelText("Intent") as HTMLSelectElement).value).toBe("pricing_value");
    expect((screen.getByLabelText("Sort") as HTMLSelectElement).value).toBe("alpha");
    expect(shown()).toEqual(["“absent on gemini only”"]);
  });

  it("STORY-091 s4: 'not mentioned anywhere' needs a measured absence: a row whose cells all failed is not an absence", async () => {
    setup();
    nav.url = new URL("http://app.test/p/acme/prompts?tf=30d&presence=absent");
    mount();
    await screen.findByRole("table", { name: "Prompt matrix" });
    const shown = screen.getAllByText(/^“/).map((e) => e.textContent);
    expect(shown).toEqual(["“absent on gemini only”"]);
  });

  it("STORY-091 s4 (AC5): the topic filter narrows the matrix to that cluster's prompts and the stability filter to the unstable ones; the stability choice is reproduced by a fresh mount from the URL, and the topic selection by the per-project filter store", async () => {
    const list = { prompts: [item("a", { cluster_id: "t1", stability_score: 0.9 }), item("b", { cluster_id: "t2", stability_score: 0.2 }), item("c", { cluster_id: "t1", stability_score: 0.3 }), item("d")], summary: { active: 4, paused: 0, archived: 0, cap: 10 } };
    setup({ list, topics: [{ topic_id: "t1", label: "CRM basics", prompt_count: 2 }, { topic_id: "t2", label: "Pricing", prompt_count: 1 }] });
    mount();
    await screen.findByRole("table", { name: "Prompt matrix" });
    const user = userEvent.setup();
    const shown = () => screen.getAllByText(/^“/).map((e) => e.textContent);
    expect(shown()).toHaveLength(5);
    await user.click(screen.getByRole("button", { name: /^CRM basics/ }));
    expect(shown()).toEqual(["“present on both”", "“cached answer”"]);
    await user.selectOptions(screen.getByLabelText("Stability"), "unstable");
    expect(nav.url.searchParams.get("stability")).toBe("unstable");
    expect(shown()).toEqual(["“cached answer”"]);
    const url = nav.url.href;
    cleanup();
    nav.url = new URL(url);
    mount();
    await screen.findByRole("table", { name: "Prompt matrix" });
    expect((screen.getByLabelText("Stability") as HTMLSelectElement).value).toBe("unstable");
    expect(shown()).toEqual(["“cached answer”"]);
    // The filter store outlives the component: clear the topic so no later test inherits it.
    await user.click(screen.getByRole("button", { name: /^CRM basics/ }));
    expect(screen.getByRole("button", { name: /^CRM basics/ })).toHaveAttribute("aria-pressed", "false");
  });

  it("STORY-091 s10: at the cap the header counts active against cap plus archived, and three paths are offered, not a bare refusal", async () => {
    setup({ list: { prompts: [item("a")], summary: { active: 10, paused: 0, archived: 3, cap: 10 } } });
    mount();
    await screen.findByRole("table", { name: "Prompt matrix" });
    expect(screen.getByText(/of 10 active · 3 archived/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /archive some/i })).toBeTruthy();
    expect(screen.getByRole("link", { name: /add a project/i }).getAttribute("href")).toMatch(/^\/settings\/billing/);
    expect(screen.getByRole("link", { name: /upgrade/i }).getAttribute("href")).toBe("/settings/plan");
    expect(screen.queryByRole("button", { name: /Generate prompts/ })).toBeNull();
  });

  it("STORY-091 s9: below the cap, adding by hand says free and Generate is offered", async () => {
    setup();
    mount();
    await screen.findByRole("table", { name: "Prompt matrix" });
    expect(screen.getByRole("button", { name: /Add manually — free/ })).toBeTruthy();
    expect(screen.getByText(/4/, { selector: "span.font-semibold" })).toBeTruthy();
  });

  it("STORY-091 s12: a losing cell's marker links straight to the diagnosis in one click", async () => {
    setup({ disp: [{ id: "d1", prompt_id: "b", engine_key: "gemini", recovered_at: null }] });
    mount();
    await screen.findByRole("table", { name: "Prompt matrix" });
    const link = await within(rowOf("absent on gemini only")).findByRole("link", { name: /displaced on Gemini/i });
    expect(link.getAttribute("href")).toBe("/p/acme/competitors?displacement=d1");
    expect(within(rowOf("present on both")).queryByRole("link", { name: /displaced/i })).toBeNull();
  });

  it("STORY-091 s18: an unstable prompt says the ENGINE varies, with the observed stability figure, and that it is not a Nominara error", async () => {
    setup({ list: { prompts: [item("a", { stability_score: 0.42 }), item("b"), item("c"), item("d")], summary: { active: 4, paused: 0, archived: 0, cap: 10 } } });
    mount();
    await screen.findByRole("table", { name: "Prompt matrix" });
    const r = rowOf("present on both");
    expect(r.textContent).toMatch(/unstable — the engine.s answers vary/);
    expect(r.textContent).toMatch(/0\.42/);
    expect(r.querySelector("[title*='not a Nominara error']")).not.toBeNull();
    expect(rowOf("absent on gemini only").textContent).not.toMatch(/unstable/);
  });

  it("STORY-091 s18 (FR-PA-07 boundary): 0.49 is unstable; 0.5 and 0.55 are stable and carry no flag", async () => {
    setup({ list: { prompts: [item("a", { stability_score: 0.49 }), item("b", { stability_score: 0.5 }), item("c", { stability_score: 0.55 }), item("d")], summary: { active: 4, paused: 0, archived: 0, cap: 10 } } });
    mount();
    await screen.findByRole("table", { name: "Prompt matrix" });
    expect(rowOf("present on both").textContent).toMatch(/unstable/);
    expect(rowOf("absent on gemini only").textContent).not.toMatch(/unstable/);
    expect(rowOf("cached answer").textContent).not.toMatch(/unstable/);
  });

  it("STORY-091 s5: topic clusters are automatic: per-topic figure only when measured, a rename control, and no way to create a tag", async () => {
    setup({ topics: [{ topic_id: "t1", label: "CRM basics", prompt_count: 3, visibility_score: 0.4 }, { topic_id: "t2", label: "Pricing", prompt_count: 1 }] });
    mount();
    await screen.findByRole("button", { name: /^CRM basics/ });
    expect(screen.getByRole("button", { name: /^CRM basics/ }).textContent).toMatch(/0\.4/);
    expect(screen.getByRole("button", { name: /^Pricing/ }).textContent).not.toMatch(/\d\.\d/);
    expect(screen.getByText(/Clusters are automatic/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /(new|add|create) (tag|topic|label)/i })).toBeNull();
  });

  it("STORY-091 s6: renaming a cluster sends the new label and the chip shows the stored one after the re-read", async () => {
    setup({ topics: [{ topic_id: "t1", label: "CRM basics", prompt_count: 3 }] });
    api.renameTopic.mockResolvedValue(ok({}));
    mount();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Rename CRM basics" }));
    const input = screen.getByLabelText("Topic name");
    await user.clear(input);
    await user.type(input, "Sales CRM");
    api.getTopics.mockResolvedValue(ok([{ topic_id: "t1", label: "Sales CRM", prompt_count: 3 }]));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.renameTopic).toHaveBeenCalledWith("t1", "Sales CRM"));
    expect(await screen.findByRole("button", { name: /^Sales CRM/ })).toBeTruthy();
  });

  it("STORY-091 s11: no estimated prompt volume is displayed anywhere; real queries are labelled as real", async () => {
    setup();
    const { container } = mount();
    await screen.findByRole("table", { name: "Prompt matrix" });
    expect(container.textContent).toMatch(/real Google query/);
    expect(container.textContent).not.toMatch(/\d[\d,.]*\s*(k|m)?\s*(searches|monthly|\/mo|per month|volume)/i);
  });
});

describe("STORY-091 matrix to drawer", () => {
  it("STORY-091 s19: Enter on a cell opens that answer (cell in the URL), Escape closes it, the URL is cleared and focus is back on the cell", async () => {
    setup({ list: { prompts: [item("a", { stability_score: 0.3 }), item("b"), item("c"), item("d")], summary: { active: 4, paused: 0, archived: 0, cap: 10 } } });
    api.getResult.mockResolvedValue(ok({
      prompt: { text: "present on both" }, engine: { key: "gemini", display_name: "Gemini", capture_mode: "api", adapter_version: "1" }, cache: { layer: "live" },
      capture: { captured_at: "2026-10-27T10:00:00Z", response_chars: 5 },
      metrics: { brand_present: true, brand_rank_position: 1, share_of_voice: 0.5, citation_count: 0, owned_citation_count: 0, sentiment_label: "neutral", scoring_version: "v1" },
      raw_response: { text: "hello" }, highlight_map: [], entities: [], citations: [], flags: [],
    }));
    mount();
    await screen.findByRole("table", { name: "Prompt matrix" });
    const cellBtn = within(rowOf("present on both")).getAllByRole("button")[0]!;
    cellBtn.focus();
    const user = userEvent.setup();
    await user.keyboard("{Enter}");
    const dlg = await screen.findByRole("dialog");
    expect(nav.url.searchParams.get("prompt")).toBe("a");
    expect(nav.url.searchParams.get("engine")).toBe("gemini");
    expect(api.getResult).toHaveBeenCalledWith("r-gemini");
    // the matrix passes the prompt's stability to the drawer
    expect(await within(dlg).findByRole("note")).toBeTruthy();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(nav.url.searchParams.has("prompt")).toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(cellBtn));
  });
});

describe("STORY-091 per-engine states (decision 44: only Gemini and the SerpApi surfaces are live)", () => {
  it("STORY-091 engines: a disabled engine's column says it is not running, and its empty cells do not say they are waiting", async () => {
    setup({ engines: { generated_at: "2026-10-27T12:00:00Z", engines: [{ engine_key: "chatgpt", status: "disabled", circuit_state: "closed", unavailable_since: null }, { engine_key: "gemini", status: "active", circuit_state: "closed", unavailable_since: null }] } });
    mount();
    await screen.findByRole("table", { name: "Prompt matrix" });
    const head = screen.getByRole("columnheader", { name: /ChatGPT/ });
    await waitFor(() => expect(head.textContent).toMatch(/not running/i));
    const pending = rowOf("cached answer").querySelectorAll("td")[2]!;
    expect(pending.textContent).toMatch(/not running/i);
    expect(pending.textContent).not.toMatch(/…|waiting/);
    expect(screen.getByRole("columnheader", { name: /Gemini/ }).textContent).not.toMatch(/not running/i);
  });

  it("STORY-091 engines: a disabled engine's `captured` cell is not called not running (an answer already exists)", async () => {
    const m = { ...MATRIX, prompts: [row("a", "present on both", [cell("gemini"), cell("chatgpt", { status: "captured" })])] };
    setup({ matrix: m, engines: { generated_at: "2026-10-27T12:00:00Z", engines: [{ engine_key: "chatgpt", status: "disabled", circuit_state: "closed", unavailable_since: null }] } });
    mount();
    await screen.findByRole("table", { name: "Prompt matrix" });
    await waitFor(() => expect(screen.getByRole("columnheader", { name: /ChatGPT/ }).textContent).toMatch(/not running/i));
    expect(rowOf("present on both").querySelectorAll("td")[2]!.textContent).not.toMatch(/not running/i);
  });

  it("STORY-091 engines: a degraded engine is named on its column, and a live engine's empty cell still says it is waiting", async () => {
    setup({ engines: { generated_at: "2026-10-27T12:00:00Z", engines: [{ engine_key: "chatgpt", status: "degraded", circuit_state: "open", unavailable_since: "2026-10-27T11:00:00Z" }] } });
    mount();
    await screen.findByRole("table", { name: "Prompt matrix" });
    await waitFor(() => expect(screen.getByRole("columnheader", { name: /ChatGPT/ }).textContent).toMatch(/degraded/i));
    expect(rowOf("cached answer").querySelectorAll("td")[2]!.querySelector("[title='Waiting for the first capture']")).not.toBeNull();
  });

  it("STORY-091 engines: when the status read fails the columns say nothing extra (no invented state)", async () => {
    setup();
    api.getEngineStatus.mockResolvedValue({ ok: false, status: 500, error: { code: "internal_error", message: "x", request_id: "r" }, wallet: null });
    mount();
    await screen.findByRole("table", { name: "Prompt matrix" });
    expect(screen.getByRole("columnheader", { name: /ChatGPT/ }).textContent).not.toMatch(/not running|degraded/i);
  });
});
