import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectGrid, ProjectTable, MISSING } from "@/components/command-center/ProjectMatrix";
import { CommandCenter } from "@/components/command-center/CommandCenter";
import type { ProjectSummaryRow } from "@/lib/api/contract";
import { summaryOf } from "./helpers/summary";

const shell = vi.fn();
vi.mock("@/components/shell/useShell", () => ({ useShell: () => shell() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
const summaryFn = vi.fn();
vi.mock("@/lib/api/workspaces", () => ({ getWorkspaceSummary: (...a: unknown[]) => summaryFn(...a), getActionItems: async () => ({ ok: true, data: { items: [], next: null }, wallet: null }) }));

function project(over: Partial<ProjectSummaryRow> = {}): ProjectSummaryRow {
  return {
    id: "11111111-1111-4111-8111-111111111111", name: "Acme", slug: "acme", root_domain: "acme.com", kind: "brand", status: "active", paused_by_downgrade_at: null, discovery_status: "completed",
    prompts_active: 10, prompts_cap: 50, open_task_count: 0, open_tasks_by_severity: { critical: 0, high: 0, medium: 0, low: 0 }, domain_verified_at: null, created_at: "2026-10-01T00:00:00Z",
    visibility_blended: 40, visibility_delta_30d: 2, rendering_quality: null, rendering_delta_30d: null, source_coverage: null, aux_score_current: null, sentiment_score: null, sentiment_delta_30d: null,
    sentiment_band: null, confidence: "high", engine_scores: null, sparkline_30d: null, demo_seeded: false, ...over,
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

// The NEW-A-11 composition over paged GET /v1/projects (and its "never calls /summary" test) is retired by the owner's
// 2026-10-23 decision: the matrix renders from ONE GET /v1/workspaces/{id}/summary — pinned in
// tests/story-089-command-center.test.tsx (STORY-089 scenario 1).

describe("NEW-A-11: demo_seeded marker, best/worst derived, absence is a dash", () => {
  const tile = <div />;
  it("a demo_seeded project shows the Demo badge in grid and list; a real project does not", () => {
    const rows = [project({ id: "a", name: "Seeded", demo_seeded: true }), project({ id: "b", name: "Real", demo_seeded: false })];
    const { container, unmount } = render(<ProjectGrid rows={rows} hrefFor={(r) => `/p/${r.slug}`} tile={tile} engines={[]} />);
    expect(container.querySelectorAll('[data-demo-project]')).toHaveLength(1);
    expect(screen.getByText("Seeded").closest("article")!.querySelector("[data-demo-project]")).not.toBeNull();
    unmount();
    const t = render(<ProjectTable rows={rows} hrefFor={(r) => `/p/${r.slug}`} engines={[]} />);
    expect(t.container.querySelectorAll("[data-demo-project]")).toHaveLength(1);
  });

  it("best and worst are derived from engine_scores whatever order the API returns them in", () => {
    const rows = [project({ engine_scores: [{ engine_key: "gemini", score: 20, delta_30d: null, data_source: null }, { engine_key: "claude", score: 80, delta_30d: null, data_source: null }, { engine_key: "chatgpt", score: 50, delta_30d: null, data_source: null }] })];
    render(<ProjectGrid rows={rows} hrefFor={() => "/"} tile={tile} engines={[]} />);
    expect(screen.getByText("Best").nextElementSibling!.textContent).toContain("Claude");
    expect(screen.getByText("Worst").nextElementSibling!.textContent).toContain("Gemini");
  });

  it("null metrics render a dash or the reason they are missing, never 0", () => {
    const { container } = render(<ProjectGrid rows={[project({ visibility_blended: null, rendering_quality: null })]} hrefFor={() => "/"} tile={tile} engines={[]} />);
    const text = container.textContent ?? "";
    expect(text).toContain("Visibility Score—");
    expect(text).toContain(`Rendering${MISSING.rendering.label}`);
    expect(text).toContain(`AUX${MISSING.aux.label}`);
    expect(text).toContain(`Sources${MISSING.sources.label}`);
    expect(text).not.toMatch(/Rendering0|Sources0/);
  });
});

describe("NEW-A-11: the Command Center async states", () => {
  const wrap = (ui: ReactNode) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>;
  beforeEach(() => {
    shell.mockReturnValue({ me: { data: { persona: null } }, ws: "ws-1", ents: { data: undefined }, wallet: { data: undefined }, zeroProjectTier: false, projectsMax: 3 });
  });

  it("empty: no projects -> the next action", async () => {
    summaryFn.mockResolvedValue({ ok: true, data: summaryOf([]), wallet: null });
    render(wrap(<CommandCenter />));
    expect(await screen.findByText("Track your first brand")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /new project/i })).toBeInTheDocument();
  });

  it("error: a failed load shows the message and a retry, never a blank panel", async () => {
    summaryFn.mockResolvedValue({ ok: false, status: 503, error: { code: "degraded", message: "The service could not be reached.", request_id: "" }, wallet: null });
    render(wrap(<CommandCenter />));
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be reached");
    expect(screen.getByRole("button", { name: /retry/i })).toBeInTheDocument();
  });

  it("loading: skeleton tiles, not a spinner-only screen", () => {
    summaryFn.mockReturnValue(new Promise(() => undefined));
    const { container } = render(wrap(<CommandCenter />));
    expect(container.querySelectorAll('[aria-hidden="true"].animate-pulse').length).toBeGreaterThanOrEqual(4);
  });

  it("ready: seeded and real projects both render", async () => {
    summaryFn.mockResolvedValue({ ok: true, data: summaryOf([project({ id: "a", name: "Seeded Co", slug: "seeded", demo_seeded: true }), project({ id: "b", name: "Real Co", slug: "real" })]), wallet: null });
    render(wrap(<CommandCenter />));
    await waitFor(() => expect(screen.getAllByText(/Seeded Co|Real Co/)).toHaveLength(2));
  });
});
