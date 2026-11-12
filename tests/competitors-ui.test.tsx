import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * STORY-092 on the served wire shapes: the comparison table, the displacement feed (kind filter, recovered,
 * dismissed and restore), the evidence rule (a row without a stored capture cannot render), the corpus
 * named beside concept-gap prevalence, and the side-by-side view under the offset-map-only rule.
 */
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));
const project = { id: "p1", slug: "acme", name: "Acme", prompts_active: 5, status: "active" };
const q = (data: unknown) => ({ data, isLoading: false, isError: false });
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({ me: q({ active_workspace_id: "w1", timezone: "UTC" }), ws: "w1", ents: q({ plan_key: "business", entitlements: {} }), wallet: q({ available: 100 }), projects: q([project]), zeroProjectTier: false, projectsMax: 10 }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/p/acme/competitors",
  useSearchParams: () => new URLSearchParams("tf=30d"),
  useParams: () => ({ project: "acme" }),
}));

const ok = (data: unknown) => ({ ok: true, data, wallet: null });
const comp = vi.hoisted(() => ({
  getCompetitorPanel: vi.fn(),
  getDisplacementFeed: vi.fn(),
  restoreDisplacement: vi.fn(),
  dismissDisplacement: vi.fn(),
  createRecoveryPlan: vi.fn(),
  trackCompetitor: vi.fn(),
  untrackCompetitor: vi.fn(),
}));
vi.mock("@/lib/api/competitors", () => comp);
const prompts = vi.hoisted(() => ({ listPrompts: vi.fn(), getResult: vi.fn() }));
vi.mock("@/lib/api/prompts", () => prompts);

import { CompetitorsSection } from "@/components/competitors/CompetitorsSection";

const engines = ["gemini", "perplexity"];
const row = (label: string, o: object) => ({ entity_id: label, label, root_domain: `${label}.com`, is_brand: false, tracked: true, appearances: null, blended: 50, per_engine: { gemini: 50, perplexity: 50 }, sov: 0.2, category_share: null, sentiment: 60, citation_share: 0.1, h2h_win_rate: 0.5, detection_variance: {}, delta: null, ...o });
const panel = {
  project_id: "p1", timeframe: "30d", window: { from: "2026-09-01", to: "2026-09-30", timezone: "UTC" }, engines, engine_data_source: { gemini: "live", perplexity: "live" }, competitors_cap: 5, tracked_count: 2,
  rows: [
    row("Acme", { is_brand: true, blended: 60, sov: 0.1, h2h_win_rate: null }),
    row("Rival", { blended: 70, sov: 0.3 }),
    row("Zed", { blended: 50, sov: 0.5 }),
    row("Ghost", { entity_id: null, tracked: false, appearances: 14, blended: null, per_engine: { gemini: null, perplexity: null } }),
  ],
};
const disp = (id: string, o: object = {}) => ({
  id, project_id: "p1", prompt_id: "pr1", engine_key: "gemini", detected_at: "2026-10-01T10:00:00Z", kind: "presence_lost", before_result_id: `${id}-b`, after_result_id: `${id}-a`,
  before_position: 2, after_position: null, before_position_class: "ranked", after_position_class: null,
  takers: [{ entity_label: "Rival", entity_id: null, is_tracked: true, position: 1, prominence: 0.9, position_class: "recommendation", citations: [] }],
  citation_gap: [{ url: "https://g2.com/x", domain: "g2.com", source_class: "review_marketplace", held_by: ["Rival"], brand_present: false }],
  concept_gap: [{ concept: "SOC 2", prevalence: 0.7, evidence_url: "https://acme.test/security" }],
  impact_score: 80, recovered_at: null, dismissed_at: null, task_id: null, recovery_task_count: 3, passage_scoped_engines: [], data_source: "live", ...o,
});
const feed = [
  disp("d1", { impact_score: 80 }),
  disp("d2", { impact_score: 60, kind: "position_lost", recovered_at: "2026-10-03T10:00:00Z" }),
  disp("d3", { impact_score: 99, before_result_id: "" }), // evidence stripped
  disp("d4", { impact_score: 40, dismissed_at: "2026-10-04T09:00:00Z" }),
];

beforeEach(() => {
  comp.getCompetitorPanel.mockResolvedValue(ok(panel));
  comp.getDisplacementFeed.mockImplementation(async (_pid: string, f?: { kind?: string; includeDismissed?: boolean }) => ok(feed.filter((d) => (!d.dismissed_at || f?.includeDismissed) && (!f?.kind || d.kind === f.kind))));
  comp.restoreDisplacement.mockResolvedValue(ok({ id: "d4", dismissed_at: null }));
  comp.dismissDisplacement.mockResolvedValue(ok({ id: "d1", dismissed_at: "x" }));
  prompts.listPrompts.mockResolvedValue(ok({ prompts: [{ id: "pr1", text: "best crm" }] }));
  prompts.getResult.mockImplementation(async (id: string) =>
    ok({
      capture: { captured_at: "2026-10-01T10:00:00Z" },
      raw_response: { text: id.endsWith("-b") ? "Acme leads <script>alert(1)</script> here" : "Rival leads, Acme is absent" },
      highlight_map: id.endsWith("-b") ? [{ char_start: 0, char_end: 4, class: "brand-positive", entity_id: null }] : [{ char_start: 0, char_end: 5, class: "competitor-positive", entity_id: null }],
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const names = () => within(screen.getByRole("table", { name: /competitive position/i })).getAllByRole("row").slice(1).map((r) => r.querySelector("td")!.textContent ?? "");

describe("STORY-092 comparison table", () => {
  it("STORY-092-1: every documented column is present, the table sorts, and the brand row is identified", async () => {
    wrap(<CompetitorsSection />);
    const t = await screen.findByRole("table", { name: /competitive position/i });
    for (const c of [/blended/i, /gemini/i, /perplexity/i, /share of voice/i, /sentiment/i, /citation share/i, /head-to-head win/i]) expect(within(t).getAllByRole("columnheader").some((h) => c.test(h.textContent ?? ""))).toBe(true);
    expect(names()[0]).toMatch(/^Rival/); // blended descending
    expect(names().some((n) => /Acme\s*\(you\)/.test(n))).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: /sort by share of voice/i }));
    expect(names().slice(0, 3).map((n) => n.replace("(you)", "").trim().split(" ")[0])).toEqual(["Zed", "Rival", "Acme"]);
    expect(within(t).getByRole("columnheader", { name: /share of voice/i }).getAttribute("aria-sort")).toBe("descending");
  });

  it("STORY-092-2: a detected-not-tracked entity shows its appearance count and a free track control", async () => {
    wrap(<CompetitorsSection />);
    const r = (await screen.findByText("Ghost")).closest("tr")!;
    expect(r.textContent).toMatch(/detected, not tracked · 14 appearances/);
    expect(within(r).getByRole("button", { name: /track — free/i })).toBeTruthy();
  });

  it("STORY-092-4: an untracked entity's score columns read 'not measured' (a dash), never 0", async () => {
    wrap(<CompetitorsSection />);
    const r = (await screen.findByText("Ghost")).closest("tr")!;
    const cells = within(r).getAllByRole("cell").slice(1, 4); // blended + two engines
    for (const c of cells) {
      expect(c.textContent).toBe("—");
      expect(c.getAttribute("title")).toMatch(/not measured/i);
    }
  });
});

describe("STORY-092 displacement feed", () => {
  it("STORY-092-7: ranked by impact; the kind filter asks the API for that kind", async () => {
    wrap(<CompetitorsSection />);
    await screen.findByText(/IMPACT 80/);
    const impacts = screen.getAllByText(/^IMPACT \d+/).map((e) => e.textContent);
    expect(impacts).toEqual(["IMPACT 80", "IMPACT 60"]);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: /kind/i }), "position_lost");
    await waitFor(() => expect(comp.getDisplacementFeed).toHaveBeenCalledWith("p1", expect.objectContaining({ kind: "position_lost" })));
    await waitFor(() => expect(screen.queryByText("IMPACT 80")).toBeNull());
    expect(screen.getByText("IMPACT 60")).toBeTruthy();
  });

  it("STORY-092-8: a recovered loss is marked distinctly; an open one is not", async () => {
    wrap(<CompetitorsSection />);
    await screen.findByText(/IMPACT 80/);
    const open = screen.getByText("IMPACT 80").closest("article")!;
    const rec = screen.getByText("IMPACT 60").closest("article")!;
    expect(within(rec).getByText(/recovered/i)).toBeTruthy();
    expect(within(open).queryByText(/recovered/i)).toBeNull();
  });

  it("STORY-092-9: the card shows before and after position, the taker with prominence and class, the citation gap and the concept gap", async () => {
    wrap(<CompetitorsSection />);
    const a = (await screen.findByText("IMPACT 80")).closest("article")!;
    expect(a.textContent).toMatch(/rank 2 \(ranked\)/);
    expect(a.textContent).toMatch(/absent/);
    expect(a.textContent).toMatch(/Rival\s*rank 1 · prominence 0\.90\s*\(recommendation clause\)/);
    expect(within(a).getByRole("link", { name: /g2\.com/ })).toBeTruthy();
    expect(within(a).getByText(/SOC 2/)).toBeTruthy();
  });

  it("STORY-092-10: a row stripped of its evidence reference does not render", async () => {
    wrap(<CompetitorsSection />);
    await screen.findByText(/IMPACT 80/);
    expect(screen.queryByText("IMPACT 99")).toBeNull();
  });

  it("STORY-092-11: concept-gap prevalence names the corpus it was measured against", async () => {
    wrap(<CompetitorsSection />);
    const a = (await screen.findByText("IMPACT 80")).closest("article")!;
    expect(a.textContent).toMatch(/70%/);
    expect(a.textContent).toMatch(/cited-passage corpus/i);
  });

  it("STORY-092-12: the recovery-plan control states its task count before the click", async () => {
    wrap(<CompetitorsSection />);
    const a = (await screen.findByText("IMPACT 80")).closest("article")!;
    expect(within(a).getByRole("button", { name: /create recovery plan \(3 tasks\)/i })).toBeTruthy();
  });

  it("STORY-092-9b: every row links to its evidence, which opens both stored captures", async () => {
    wrap(<CompetitorsSection />);
    const a = (await screen.findByText("IMPACT 80")).closest("article")!;
    await userEvent.click(within(a).getByRole("button", { name: /evidence/i }));
    await waitFor(() => expect(prompts.getResult).toHaveBeenCalledWith("d1-b"));
    expect(prompts.getResult).toHaveBeenCalledWith("d1-a");
  });

  it("STORY-092-14: side by side renders both captures from the offset map only; engine markup stays text", async () => {
    wrap(<CompetitorsSection />);
    const a = (await screen.findByText("IMPACT 80")).closest("article")!;
    await userEvent.click(within(a).getByRole("button", { name: /evidence/i }));
    const dlg = await screen.findByRole("dialog");
    await within(dlg).findByText(/Rival/);
    const marks = dlg.querySelectorAll("mark");
    expect([...marks].map((m) => m.textContent)).toEqual(["Acme", "Rival"]);
    expect(dlg.querySelector("script")).toBeNull();
    expect(dlg.textContent).toContain("<script>alert(1)</script>");
  });

  it("STORY-092-15: a dismissed loss can be shown and restored, and the restore is sent to the API", async () => {
    wrap(<CompetitorsSection />);
    await screen.findByText(/IMPACT 80/);
    expect(screen.queryByText("IMPACT 40")).toBeNull();
    await userEvent.click(screen.getByRole("checkbox", { name: /show dismissed/i }));
    const a = (await screen.findByText("IMPACT 40")).closest("article")!;
    expect(within(a).getByText(/dismissed/i)).toBeTruthy();
    expect(within(a).queryByRole("button", { name: /^dismiss$/i })).toBeNull();
    await userEvent.click(within(a).getByRole("button", { name: /restore/i }));
    await waitFor(() => expect(comp.restoreDisplacement).toHaveBeenCalledWith("d4"));
  });
});
