import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * NEW-A-15 acceptance 1 and 2, the interface half. In api mode a route the API does not serve shows
 * an honest "not available yet" (never demo data, never a Retry that cannot succeed, never a
 * control that fails after the click), and the Live Answer drawer renders the stored answer with
 * highlights from the offset map only. (The full loop against a real API is collected in NEW-A-17.)
 */
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], get: () => undefined, set: () => undefined }) }));
const fetchSpy = vi.fn(async () => new Response("{}", { status: 200 }));
const hang = vi.fn(() => new Promise<never>(() => undefined));
vi.mock("@/lib/api/transport", async (orig) => ({
  ...(await orig<object>()),
  client: async () => ({ GET: hang, POST: hang, PATCH: hang, PUT: hang, DELETE: hang }),
  params: (path: object, query?: object) => ({ params: { path, query } }),
}));
const project = { id: "p1", slug: "acme", name: "Acme", prompts_active: 5, status: "active" };
const q = (data: unknown) => ({ data, isLoading: false, isError: false });
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({ me: q({ active_workspace_id: "w1", timezone: "UTC" }), ws: "w1", ents: q({ plan_key: "business", entitlements: {} }), wallet: q({ available: 100 }), projects: q([project]), zeroProjectTier: false, projectsMax: 10 }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/p/acme/prompts",
  useSearchParams: () => new URLSearchParams("tf=30d"),
  useParams: () => ({ project: "acme" }),
}));

import { MetricCards } from "@/components/overview/MetricCards";
import { LiveAnswerDrawer } from "@/components/prompts/LiveAnswerDrawer";
import { PromptsSection } from "@/components/prompts/PromptsSection";
import { CompetitorsSection } from "@/components/competitors/CompetitorsSection";

beforeEach(() => vi.stubGlobal("fetch", fetchSpy));
afterEach(() => {
  cleanup();
  fetchSpy.mockClear();
  vi.unstubAllGlobals();
});
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const displacementCalls = () => (fetchSpy.mock.calls as unknown[][]).filter((c) => String((c[0] as Request)?.url).includes("displacements"));

describe("NEW-A-15: not-available-yet states in api mode", () => {
  // Checkpoint 3 (fe-b): GET /v1/projects/{id}/displacements is served and wired through the typed client, so these two
  // rows no longer assert "not available yet"; they assert the new truth: the screens ask the API, say nothing is missing.
  it("NEW-A-15: Prompts asks the typed client for displacements and shows no not-available banner (the route is served)", async () => {
    hang.mockClear();
    wrap(<PromptsSection />);
    await waitFor(() => expect(hang.mock.calls.some((c) => (c as unknown[])[0] === "/v1/projects/{id}/displacements")).toBe(true));
    expect(screen.queryByText(/displacement markers aren.t available yet/i)).toBeNull();
  });

  it("NEW-A-15: the Competitors displacement feed asks the API (loading, not a not-available state); the recovery plan is served too, so nothing on the screen is not-available", async () => {
    hang.mockClear();
    wrap(<CompetitorsSection />);
    await waitFor(() => expect(hang.mock.calls.some((c) => (c as unknown[])[0] === "/v1/projects/{id}/displacements")).toBe(true));
    expect(screen.queryByText(/displacement tracking isn.t available yet/i)).toBeNull();
    expect(displacementCalls()).toHaveLength(0); // the stubbed typed client was asked, not raw fetch
  });

  it("NEW-A-1 fe-4a: the rendering card reads GET /rendering-quality; an unmeasured attribute shows a dash, never 0%, and a measured one its share", () => {
    const sc = {
      blended: {
        confidence: "low",
        metrics: { presence_rate: null, share_of_voice: null, sentiment_score: null, citation_share: null, rendering_quality: null, cells_total: 0, cells_present: 0, mentions_total: 0, citations_total: 0, citations_owned: 0 },
        metrics_delta: { presence_rate: null, share_of_voice: null, sentiment_score: null, citation_share: null, rendering_quality: null },
      },
    } as never;
    const attr = (attribute: string, coverage: number | null) => ({ attribute, weight: 0.1, coverage, surface_unavailable: false, cause: null });
    const rendering = { rich_rendering_engines: ["google_ai_mode"], blended: { score: null, mentions_counted: 0, attributes: [attr("price", null), attr("rating", 0.4)], data_source: null }, engines: [] } as never;
    render(<MetricCards sc={sc} trackedEntities={null} rendering={rendering} base="/p/acme" />);
    expect(screen.getByText(/price —/)).toBeTruthy();
    expect(screen.getByText(/rating 40%/)).toBeTruthy();
    expect(screen.queryByText(/price 0%/)).toBeNull();
  });
});

const doc = {
  prompt: { text: "best crm for startups" },
  engine: { key: "gemini", display_name: "Gemini", capture_mode: "api", adapter_version: "1.0.0" },
  cache: { layer: "live" },
  capture: { captured_at: "2026-10-08T10:00:00Z", response_chars: 60 },
  metrics: { brand_present: true, brand_rank_position: 1, share_of_voice: 0.5, citation_count: 0, owned_citation_count: 0, sentiment_label: "neutral", scoring_version: "v1" },
  raw_response: { text: "Try <script>alert(1)</script> Acme CRM first." },
  highlight_map: [{ char_start: 28, char_end: 36, class: "brand-neutral", entity_id: "e1" }],
  entities: [],
  citations: [],
  flags: [],
};
vi.mock("@/lib/api/prompts", async (orig) => ({
  ...(await orig<object>()),
  getResult: async () => ({ ok: true, data: doc, wallet: null }),
  reparseResult: async () => ({ ok: false, status: 403, error: { code: "forbidden", message: "forbidden", request_id: "r" }, wallet: null }),
}));

describe("NEW-A-15: the Live Answer drawer in api mode", () => {
  it("NEW-A-15: renders the stored answer as text with the offset-map highlight only", async () => {
    const { baseElement } = wrap(<LiveAnswerDrawer ws="w1" projectId="p1" projectSlug="acme" resultId="r1" displacement={null} timeZone="UTC" onClose={() => undefined} />);
    await screen.findByText(/Verbatim answer/i);
    expect(baseElement.querySelector("script")).toBeNull();
    const marks = baseElement.querySelectorAll("mark");
    expect(marks).toHaveLength(1);
    expect(marks[0]!.getAttribute("data-entity-id")).toBe("e1");
  });

  // Wire coverage (the request, the key, the 302, the 403/404) is in tests/story-034-181-result-actions.test.ts (a fetch spy); drawer behaviour is in tests/story-181-drawer.test.tsx.
  // STORY-034 / STORY-181: POST /results/{id}/reparse and GET /results/{id}/raw are served and go through the typed client, so these
  // controls are no longer disabled "not available yet": they are live, say they are free, and a 403 is said in words.
  it("STORY-034-UI: Raw and Re-parse are enabled and labelled free; a non-owner/admin re-parse says who can do it", async () => {
    wrap(<LiveAnswerDrawer ws="w1" projectId="p1" projectSlug="acme" resultId="r1" displacement={null} timeZone="UTC" onClose={() => undefined} />);
    const raw = await screen.findByRole("button", { name: /raw/i });
    const reparse = screen.getByRole("button", { name: /re-parse/i });
    for (const b of [raw, reparse]) {
      expect((b as HTMLButtonElement).disabled).toBe(false);
      expect(b.textContent).toMatch(/free/i);
    }
    await userEvent.click(reparse);
    expect((await screen.findByRole("alert")).textContent).toMatch(/only a workspace owner or admin/i);
  });
});
