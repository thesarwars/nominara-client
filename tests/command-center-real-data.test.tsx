import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectGrid, ProjectTable, MISSING } from "@/components/command-center/ProjectMatrix";
import { CommandCenter } from "@/components/command-center/CommandCenter";
import { composeSummary } from "@/lib/api/summary";
import type { ProjectListItem } from "@/lib/api/contract";

const calls: string[] = [];
const getMock = vi.fn(async (path: string, init?: { params?: { query?: { cursor?: string } } }) => {
  calls.push(path);
  const cursor = init?.params?.query?.cursor;
  const row = (id: string): ProjectListItem => project({ id, name: `P ${id}`, slug: `p-${id}` });
  const body = cursor ? { data: [row("2")], pagination: { cursor_next: null, has_more: false, limit: 1 } } : { data: [row("1")], pagination: { cursor_next: "c2", has_more: true, limit: 1 } };
  return { data: body, response: new Response(null, { status: 200 }) };
});
vi.mock("@/lib/api/transport", async (orig) => ({
  ...(await orig<object>()),
  client: async () => ({ GET: getMock }),
  params: (path: object, query?: object) => ({ params: { path, query } }),
}));
const shell = vi.fn();
vi.mock("@/components/shell/useShell", () => ({ useShell: () => shell() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
const summaryFn = vi.fn();
vi.mock("@/lib/api/workspaces", () => ({ getWorkspaceSummary: (...a: unknown[]) => summaryFn(...a), getActionItems: async () => ({ ok: true, data: { items: [], next: null }, wallet: null }) }));

function project(over: Partial<ProjectListItem> = {}): ProjectListItem {
  return {
    id: "11111111-1111-4111-8111-111111111111", name: "Acme", slug: "acme", root_domain: "acme.com", kind: "brand", status: "active", paused_by_downgrade_at: null, discovery_status: "completed",
    prompts_active: 10, prompts_cap: 50, open_task_count: 0, open_tasks_by_severity: { critical: 0, high: 0, medium: 0, low: 0 }, domain_verified_at: null, created_at: "2026-10-01T00:00:00Z",
    visibility_blended: 40, visibility_delta_30d: 2, rendering_quality: null, rendering_delta_30d: null, source_coverage: null, aux_score_current: null, sentiment_score: null, sentiment_delta_30d: null,
    sentiment_band: null, confidence: "high", engine_scores: null, sparkline_30d: null, demo_seeded: false, ...over,
  };
}

afterEach(() => {
  cleanup();
  calls.length = 0;
  vi.clearAllMocks();
});

describe("NEW-A-11: the summary is composed from GET /v1/projects, never fetched from /summary", () => {
  it("composeSummary: usage is counted from the rows, engines are the measured ones, nothing is invented", () => {
    const s = composeSummary([
      project({ prompts_active: 10, engine_scores: [{ engine_key: "gemini", score: 30, delta_30d: null }, { engine_key: "chatgpt", score: 50, delta_30d: 1 }] }),
      project({ id: "2", prompts_active: 5, engine_scores: null }),
    ]);
    expect(s.health).toEqual({ projects_used: 2, prompts_used: 15 });
    expect(s.engines.map((e) => e.engine_key)).toEqual(["chatgpt", "gemini"]);
    expect(s.engines.every((e) => !("data_source" in e) || e.data_source === undefined)).toBe(true);
    expect(composeSummary([])).toEqual({ projects: [], engines: [], health: { projects_used: 0, prompts_used: 0 } });
  });

  it("getWorkspaceSummary follows the project cursor to the end and never calls /summary", async () => {
    const { getWorkspaceSummary } = await vi.importActual<typeof import("@/lib/api/workspaces")>("@/lib/api/workspaces");
    const r = await getWorkspaceSummary("ws-1");
    expect(r.ok && r.data.projects.map((p) => p.id)).toEqual(["1", "2"]);
    expect(calls).toEqual(["/v1/projects", "/v1/projects"]);
    expect(calls.some((c) => c.includes("summary"))).toBe(false);
  });
});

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
    const rows = [project({ engine_scores: [{ engine_key: "gemini", score: 20, delta_30d: null }, { engine_key: "claude", score: 80, delta_30d: null }, { engine_key: "chatgpt", score: 50, delta_30d: null }] })];
    render(<ProjectGrid rows={rows} hrefFor={() => "/"} tile={tile} engines={[]} />);
    expect(screen.getByText("Best").nextElementSibling!.textContent).toContain("Claude");
    expect(screen.getByText("Worst").nextElementSibling!.textContent).toContain("Gemini");
  });

  it("null metrics render a dash or the reason they are missing, never 0", () => {
    const { container } = render(<ProjectGrid rows={[project({ visibility_blended: null, rendering_quality: null })]} hrefFor={() => "/"} tile={tile} engines={[]} />);
    const text = container.textContent ?? "";
    expect(text).toContain("Visibility Score—");
    expect(text).toContain(`Rendering${MISSING.rendering.label}`);
    expect(text).toContain(`AUX · Sources${MISSING.aux.label} · ${MISSING.sources.label}`);
    expect(text).not.toMatch(/Rendering0|Sources0/);
  });
});

describe("NEW-A-11: the Command Center async states", () => {
  const wrap = (ui: ReactNode) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>;
  beforeEach(() => {
    shell.mockReturnValue({ me: { data: { persona: null } }, ws: "ws-1", ents: { data: undefined }, wallet: { data: undefined }, zeroProjectTier: false, projectsMax: 3 });
  });

  it("empty: no projects -> the next action", async () => {
    summaryFn.mockResolvedValue({ ok: true, data: composeSummary([]), wallet: null });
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
    summaryFn.mockResolvedValue({ ok: true, data: composeSummary([project({ id: "a", name: "Seeded Co", slug: "seeded", demo_seeded: true }), project({ id: "b", name: "Real Co", slug: "real" })]), wallet: null });
    render(wrap(<CommandCenter />));
    await waitFor(() => expect(screen.getAllByText(/Seeded Co|Real Co/)).toHaveLength(2));
  });
});
