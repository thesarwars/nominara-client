import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * STORY-066 AC13 (one-request half): the Growth Map is drawn from ONE request to /growth-map per view, however many
 * widgets share the payload and however many times the page re-renders. Counted at the transport, the boundary both the
 * demo backend and the real API sit behind. The 300 ms render measure is e2e/story-066-growth-map-render-budget.spec.ts.
 */
const EMPTY_GM = {
  granularity: "day",
  timeframe: { from: "2026-10-01", to: "2026-10-27", timezone: "UTC" },
  series: [],
  engines: [],
  milestones: [],
  annotations: { data_gaps: [], cadence_changes: [], scoring_version_changes: [] },
  summary: {},
  point_count: 0,
};
type Call = { method: string; path: string };
const calls: Call[] = [];
vi.mock("@/lib/api/transport", async (orig) => {
  const real = await orig<typeof import("@/lib/api/transport")>();
  const rec = (method: string) => async (path: string) => {
    calls.push({ method, path });
    const data = path.endsWith("/growth-map") ? EMPTY_GM : path === "/v1/engines/status" ? { engines: [] } : null;
    return { data: { data }, response: new Response(null, { status: 200 }) };
  };
  return { ...real, client: async () => ({ GET: rec("GET"), POST: rec("POST"), PUT: rec("PUT"), PATCH: rec("PATCH"), DELETE: rec("DELETE") }) };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/p/hubspot-crm/overview",
  useSearchParams: () => new URLSearchParams("tf=30d"),
  useParams: () => ({ project: "hubspot-crm" }),
}));
const ok = <T,>(data: T) => ({ ok: true as const, status: 200, data, wallet: null });
vi.mock("@/lib/api/session", () => ({
  getMe: vi.fn(async () => ok({ active_workspace_id: "w1", timezone: "UTC", user: { name: "A", email: "a@x.test" } })),
  getEntitlements: vi.fn(async () => ok({ entitlements: {} })),
  getWallet: vi.fn(async () => ok({ available: 100, reserved: 0 })),
  getAccessGrants: vi.fn(async () => ok([])),
  listWorkspaces: vi.fn(async () => ok([])),
}));
vi.mock("@/lib/api/projects", () => ({
  listProjects: vi.fn(async () => ok([{ id: "p1", slug: "hubspot-crm", name: "HubSpot CRM", status: "active", discovery_status: "done", root_domain: "hubspot.com" }])),
  getRenderingQuality: vi.fn(async () => ok({ marker: "rendering" })),
}));
vi.mock("@/lib/api/workspaces", () => ({
  getWorkspaceSummary: vi.fn(async () => ok({ engines: [] })),
}));
vi.mock("@/lib/api/settings", () => ({ getWorkspace: vi.fn(async () => ({ ...ok({ timezone: "UTC" }), etag: undefined })) }));
// The sibling widgets are probes; getGrowthMap stays real so the count is of the real wrapper's requests.
vi.mock("@/lib/api/analytics", async (orig) => ({
  ...(await orig<typeof import("@/lib/api/analytics")>()),
  getScorecards: vi.fn(async () => ok({ engines: [], blended: { measured_cells: 1 } })),
  getGeoDigest: vi.fn(async () => ok({})),
}));
vi.mock("@/components/overview/VisibilityPanel", () => ({ VisibilityPanel: () => null }));
vi.mock("@/components/overview/MetricCards", () => ({ MetricCards: () => null }));
vi.mock("@/components/overview/TopLevers", () => ({ TopLevers: () => null }));
vi.mock("@/components/overview/SchedulePanel", () => ({ SchedulePanel: () => null }));
vi.mock("@/lib/charts/GrowthMapChart", () => ({ GrowthMapChart: () => <div data-testid="chart" /> }));
import { Overview } from "@/components/overview/Overview";
import { ProjectChrome } from "@/components/project/ProjectChrome";

beforeEach(() => {
  localStorage.clear();
  calls.length = 0;
});
afterEach(cleanup);

describe("STORY-066 AC13: one request", () => {
  it("STORY-066 AC13: opening the Overview issues exactly one GET /growth-map, and it survives the re-renders that follow", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ProjectChrome>
          <Overview />
        </ProjectChrome>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(calls.some((c) => c.path.endsWith("/growth-map"))).toBe(true));
    await screen.findByRole("region", { name: /Growth Map/ }).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 200));
    const gm = calls.filter((c) => c.path.endsWith("/growth-map"));
    expect(gm).toEqual([{ method: "GET", path: "/v1/projects/{id}/growth-map" }]);
  });
});
