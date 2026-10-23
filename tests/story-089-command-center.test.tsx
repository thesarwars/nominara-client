import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionItem, Entitlements, Wallet, WorkspaceSummaryWire } from "@/lib/api/contract";

// STORY-089 — Command Center (page-inventory §3, FR-DASH-01..08). Every `it` names the story's test scenario row it covers.
// OWNER DECISION 2026-10-23: the matrix loads from ONE request, the served GET /v1/workspaces/{id}/summary.

const calls: string[] = [];
let summaryBody: WorkspaceSummaryWire;
const getMock = vi.fn(async (path: string, _init?: unknown) => {
  calls.push(path);
  if (path === "/v1/workspaces/{id}/summary") return { data: { data: summaryBody }, response: new Response(null, { status: 200 }) };
  return { data: { data: [], pagination: { cursor_next: null, has_more: false, limit: 50 } }, response: new Response(null, { status: 200 }) };
});
vi.mock("@/lib/api/transport", async (orig) => ({
  ...(await orig<object>()),
  client: async () => ({ GET: getMock }),
  params: (path: object, query?: object) => ({ params: { path, query } }),
}));
const shell = vi.fn();
vi.mock("@/components/shell/useShell", () => ({ useShell: () => shell() }));
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
const summaryFn = vi.fn();
vi.mock("@/lib/api/workspaces", async (orig) => ({
  ...(await orig<object>()),
  getWorkspaceSummary: (...a: unknown[]) => summaryFn(...a),
  getActionItems: async () => ({ ok: true, data: { items: [], next: null }, wallet: null }),
}));

import { CommandCenter } from "@/components/command-center/CommandCenter";
import { HealthStrip } from "@/components/command-center/HealthStrip";
import { ProjectGrid, ProjectTable } from "@/components/command-center/ProjectMatrix";
import { ToolsStrip, toolGate } from "@/components/command-center/ToolsStrip";
import { ActionItems } from "@/components/command-center/ActionItems";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { TOOL_SCHEDULE, type ToolPrice } from "@/lib/credits/schedule";
import { useLiveStore } from "@/lib/stores/useLiveStore";

type Row = WorkspaceSummaryWire["projects"][number];
function project(over: Partial<Row> = {}): Row {
  return {
    id: "11111111-1111-4111-8111-111111111111", name: "Acme", slug: "acme", root_domain: "acme.com", kind: "brand", status: "active", paused_by_downgrade_at: null, discovery_status: "completed",
    prompts_active: 10, prompts_cap: 50, open_task_count: 0, open_tasks_by_severity: { critical: 0, high: 0, medium: 0, low: 0 }, domain_verified_at: null, created_at: "2026-10-01T00:00:00Z",
    visibility_blended: 40, visibility_delta_30d: 2, rendering_quality: null, rendering_delta_30d: null, source_coverage: null, aux_score_current: null, sentiment_score: null, sentiment_delta_30d: null,
    sentiment_band: null, confidence: "high", engine_scores: null, sparkline_30d: [1, 2, 3], demo_seeded: false, last_scan: null, ...over,
  } as Row;
}
function wire(projects: Row[], health: Partial<WorkspaceSummaryWire["health"]> = {}): WorkspaceSummaryWire {
  return {
    workspace_id: "22222222-2222-4222-8222-222222222222",
    plan_key: "growth",
    window_days: 30,
    projects,
    engines: [{ engine_key: "chatgpt", data_source: "live" }, { engine_key: "gemini", data_source: "mixed" }],
    // Deliberately NOT derivable from the rows: the counts are the server's scoped figures, never recounted client-side.
    health: { projects_used: 7, projects_limit: 10, prompts_used: 123, prompts_limit: 500, credits: null, ...health },
  };
}
const ents = (over: Record<string, unknown> = {}): Entitlements =>
  ({
    plan_key: "growth",
    entitlements: Object.fromEntries(Object.entries({ "projects.max": 3, "prompts.max_total": 50, "credits.included_per_cycle": 1000, ...over }).map(([k, v]) => [k, { value: v, live: true }])),
  }) as unknown as Entitlements;
const wallet = (over: Partial<Wallet> = {}): Wallet => ({ available: 800, reserved: 0, expiring_soon: null, cycle_end: "2026-11-01T00:00:00Z", ...over }) as Wallet;
const wrap = (ui: ReactNode) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>;

afterEach(() => {
  cleanup();
  calls.length = 0;
  vi.clearAllMocks();
  try {
    localStorage.clear();
  } catch {
    /* jsdom */
  }
});

describe("STORY-089 scenario 1 · FR-DASH-01: the whole matrix renders from ONE summary request", () => {
  it("getWorkspaceSummary issues exactly one GET /v1/workspaces/{id}/summary for 50 projects, and never pages /v1/projects", async () => {
    summaryBody = wire(Array.from({ length: 50 }, (_, i) => project({ id: `p-${i}`, name: `P ${i}`, slug: `p-${i}` })));
    const { getWorkspaceSummary } = await vi.importActual<typeof import("@/lib/api/workspaces")>("@/lib/api/workspaces");
    const r = await getWorkspaceSummary("ws-1");
    expect(calls).toEqual(["/v1/workspaces/{id}/summary"]);
    expect(getMock.mock.calls[0]![1]).toMatchObject({ params: { path: { id: "ws-1" } } });
    expect(r.ok && r.data.projects).toHaveLength(50);
  });

  it("the health counts are the server's scoped figures, never recounted from the rows (scenario 4: no hint of the rest)", async () => {
    summaryBody = wire([project()], { projects_used: 7, prompts_used: 123 });
    const { getWorkspaceSummary } = await vi.importActual<typeof import("@/lib/api/workspaces")>("@/lib/api/workspaces");
    const r = await getWorkspaceSummary("ws-1");
    expect(r.ok && r.data.health).toMatchObject({ projects_used: 7, prompts_used: 123 });
    expect(r.ok && r.data.engines).toEqual([{ engine_key: "chatgpt", data_source: "live" }, { engine_key: "gemini", data_source: "mixed" }]);
  });

  it("scenario 2: the sparkline is the row's denormalised sparkline_30d, with no per-project request", async () => {
    summaryBody = wire([project({ id: "a", slug: "a", sparkline_30d: [5, 6, 7] }), project({ id: "b", slug: "b", sparkline_30d: [1, 1, 2] })]);
    const { getWorkspaceSummary } = await vi.importActual<typeof import("@/lib/api/workspaces")>("@/lib/api/workspaces");
    const r = await getWorkspaceSummary("ws-1");
    expect(r.ok && r.data.projects.map((p) => p.sparkline_30d)).toEqual([[5, 6, 7], [1, 1, 2]]);
    expect(calls).toHaveLength(1);
  });

  it("mounting the Command Center asks for the summary once", async () => {
    shell.mockReturnValue({ me: { data: { persona: null, user: { user_id: "u-1" } } }, ws: "ws-1", ents: { data: ents() }, wallet: { data: wallet() }, zeroProjectTier: false, projectsMax: 3, tier: "normal" });
    summaryFn.mockResolvedValue({ ok: true, data: wire([project({ name: "Solo Co" })]), wallet: null });
    render(wrap(<CommandCenter />));
    expect(await screen.findByText("Solo Co")).toBeInTheDocument();
    expect(summaryFn).toHaveBeenCalledTimes(1);
  });
});

describe("STORY-089 Matrix AC1 · FR-DASH-01: task counts by severity on every card", () => {
  const sev = { critical: 1, high: 2, medium: 3, low: 4 };
  it("the grid card names every severity's count", () => {
    const { container } = render(<ProjectGrid rows={[project({ open_task_count: 10, open_tasks_by_severity: sev })]} hrefFor={() => "/"} tile={<div />} engines={[]} />);
    const text = container.textContent ?? "";
    for (const s of ["1 critical", "2 high", "3 medium", "4 low"]) expect(text).toContain(s);
  });

  it("scenario 5: the list row names the same counts from the same payload", () => {
    const { container } = render(<ProjectTable rows={[project({ open_task_count: 10, open_tasks_by_severity: sev })]} hrefFor={() => "/"} engines={[]} />);
    const text = container.textContent ?? "";
    for (const s of ["1 critical", "2 high", "3 medium", "4 low"]) expect(text).toContain(s);
  });
});

describe("STORY-089 scenarios 6-7: empty state and the zero-project plan", () => {
  beforeEach(() => {
    shell.mockReturnValue({ me: { data: { persona: null, user: { user_id: "u-1" } } }, ws: "ws-1", ents: { data: ents() }, wallet: { data: wallet() }, zeroProjectTier: false, projectsMax: 3, tier: "normal" });
  });

  it("scenario 6: no projects -> one primary action PLUS starting from a scan", async () => {
    summaryFn.mockResolvedValue({ ok: true, data: wire([], { projects_used: 0, prompts_used: 0 }), wallet: null });
    render(wrap(<CommandCenter />));
    await screen.findByText("Track your first brand");
    expect(screen.getByRole("link", { name: /new project/i })).toHaveAttribute("href", "/onboarding/project");
    expect(screen.getByRole("link", { name: /start from a visibility scan/i })).toHaveAttribute("href", "/tools/visibility-scan");
    expect(screen.queryAllByRole("article")).toHaveLength(0);
  });

  it("scenario 7: a zero-project plan replaces the matrix, makes /tools home, and never asks for the summary", () => {
    shell.mockReturnValue({ me: { data: { persona: null, user: { user_id: "u-1" } } }, ws: "ws-1", ents: { data: ents({ "projects.max": 0 }) }, wallet: { data: wallet() }, zeroProjectTier: true, projectsMax: 0, tier: "zero" });
    const { container } = render(wrap(<CommandCenter />));
    expect(replace).toHaveBeenCalledWith("/tools");
    expect(container.textContent).toBe("");
    expect(screen.queryByText("Active projects")).toBeNull();
    expect(container.querySelectorAll("[aria-disabled]")).toHaveLength(0);
    expect(summaryFn).not.toHaveBeenCalled();
  });
});

describe("STORY-089 Health · FR-DASH-05", () => {
  const strip = (over: { w?: Partial<Wallet>; e?: Record<string, unknown>; userId?: string; ws?: string; projectsUsed?: number; promptsUsed?: number } = {}) => (
    <HealthStrip ws={over.ws ?? "ws-1"} userId={over.userId ?? "u-1"} ents={ents(over.e)} wallet={wallet(over.w)} projectsUsed={over.projectsUsed ?? 2} promptsUsed={over.promptsUsed ?? 15} />
  );

  it("AC1: projects and prompts against their limits, the balance with its expiring-soon detail, and the plan name", () => {
    render(strip({ w: { available: 1200, expiring_soon: { credits: 100, expires_at: "2026-10-30T00:00:00Z" } }, e: { "credits.included_per_cycle": 2000 } }));
    const s = within(screen.getByRole("region", { name: "Workspace health" }));
    expect(s.getByText("Projects").parentElement!.textContent).toContain("2 of 3");
    expect(s.getByText("Prompts").parentElement!.textContent).toContain("15 of 50");
    expect(s.getByText("1,200 available")).toBeInTheDocument();
    expect(s.getByText(/100 expire/)).toBeInTheDocument();
    expect(s.getByText(/Growth plan/)).toBeInTheDocument();
  });

  it("scenario 8: a structural limit at its threshold renders amber and links to the add-on", () => {
    render(strip({ projectsUsed: 3 }));
    const link = screen.getByRole("link", { name: "add more" });
    expect(link).toHaveAttribute("href", "/settings/billing?addon=extra_project");
  });

  it("scenario 9: crossing a threshold notifies ONCE per cycle, however often the page is reloaded", () => {
    const notify = vi.fn();
    useLiveStore.setState({ notify });
    for (let i = 0; i < 5; i += 1) {
      const { unmount } = render(strip({ w: { available: 150 } }));
      unmount();
    }
    expect(notify).toHaveBeenCalledTimes(1);
    // A new cycle is a new crossing.
    render(strip({ w: { available: 150, cycle_end: "2026-12-01T00:00:00Z" } }));
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it("scenario 9 (interim key): the once-per-cycle flag is keyed by user, not only by browser and workspace", () => {
    const notify = vi.fn();
    useLiveStore.setState({ notify });
    render(strip({ userId: "u-1", w: { available: 150 } }));
    cleanup();
    render(strip({ userId: "u-2", w: { available: 150 } }));
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it("scenario 10: a depleted wallet states that scheduled tracking continues", () => {
    useLiveStore.setState({ notify: vi.fn() });
    render(strip({ w: { available: 0 } }));
    expect(screen.getByRole("region", { name: "Workspace health" }).textContent).toContain(METRIC_COPY.scheduled_tracking_continues);
  });
});

describe("STORY-089 Actions AC2 · open_playbook opens the playbook (api: primary_action.domain)", () => {
  const item = (pa: ActionItem["primary_action"]): ActionItem =>
    ({
      id: "t-1", short_ref: "HUB-1", project_id: "p-1", project_name: "HubSpot CRM", project_slug: "hubspot-crm", code: "SRC-GAP", title: "Get cited on reddit.com", severity: "high", source: "source", kind: "authority",
      impact: 70, effort: "s", primary_action: pa, created_at: "2026-10-01T00:00:00Z", project_count: 1, projects: [{ id: "p-1", name: "HubSpot CRM", slug: "hubspot-crm" }],
    }) as ActionItem;

  it("with the domain on the action, the link opens that domain's playbook", () => {
    render(<ActionItems items={[item({ kind: "open_playbook", target: "seed-reddit", domain: "reddit.com" })]} loading={false} error={null} onRetry={() => undefined} />);
    expect(screen.getByRole("link", { name: /playbook/i })).toHaveAttribute("href", "/p/hubspot-crm/sources?playbook=reddit.com");
  });

  it("with no domain, it falls back to the Sources section and never puts the slug where a domain goes", () => {
    render(<ActionItems items={[item({ kind: "open_playbook", target: "seed-reddit", domain: null })]} loading={false} error={null} onRetry={() => undefined} />);
    const href = screen.getByRole("link", { name: /playbook/i }).getAttribute("href")!;
    expect(href).toBe("/p/hubspot-crm/sources");
  });
});

describe("STORY-089 Tools · FR-DASH-08", () => {
  it("scenario 12 / Tools AC2: every cost on the tile, free says free, and the strip states tools never touch scheduled tracking", () => {
    render(<ToolsStrip available={500} ents={ents()} />);
    const strip = screen.getByRole("region", { name: "Tools" });
    expect(strip.textContent).toContain("Never touches your scheduled tracking");
    for (const t of TOOL_SCHEDULE) {
      const tile = within(strip).getByText(t.name).closest("li")!;
      expect(tile.textContent!.replace(t.name, "").trim()).not.toBe("");
      if (t.parts.every((p) => p.credits === 0)) expect(tile.textContent).toContain("free");
    }
  });

  it("scenario 13: a tool outside the plan renders disabled, naming the plan that unlocks it", () => {
    const gated: ToolPrice = { key: "compare_runs", name: "Compare Runs", href: "/tools/compare-runs", parts: [{ credits: 0 }], entitlement: "tools.fixture.enabled" };
    render(<ToolsStrip available={500} ents={ents({ "tools.fixture.enabled": false })} tools={[gated]} unlockPlan={() => "business"} />);
    const tile = screen.getByText("Compare Runs").closest("li")!;
    expect(within(tile).queryByRole("link")).toBeNull();
    expect(tile.querySelector("[aria-disabled='true']")).not.toBeNull();
    expect(tile.textContent).toContain("Requires the Business plan");
  });

  it("scenario 13: the same tool is enabled when the plan grants it, and an unknown entitlement is not a refusal", () => {
    const gated: ToolPrice = { key: "compare_runs", name: "Compare Runs", href: "/tools/compare-runs", parts: [{ credits: 0 }], entitlement: "tools.fixture.enabled" };
    expect(toolGate(gated, ents({ "tools.fixture.enabled": true }))).toEqual({ disabled: false });
    expect(toolGate(gated, undefined)).toEqual({ disabled: false });
    expect(toolGate(gated, ents({ "tools.fixture.enabled": false }), () => "growth")).toEqual({ disabled: true, plan: "growth" });
  });

  it("no live plan gates a tool today (plans-and-entitlements defines no per-tool key): every real tile is a link", () => {
    expect(TOOL_SCHEDULE.every((t) => t.entitlement === undefined)).toBe(true);
    render(<ToolsStrip available={500} ents={ents({ "projects.max": 0 })} />);
    expect(within(screen.getByRole("region", { name: "Tools" })).getAllByRole("link").length).toBe(TOOL_SCHEDULE.length + 1);
  });
});

