import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AttributionSection } from "@/components/attribution/AttributionSection";

/** Review fixes (STORY-116/115): a role without workspace:update, and a plan without Search Console, are states with a reason, not outages. */
const st = vi.hoisted(() => ({ config: null as unknown, report: null as unknown, mode: "ok" as "ok" | "hang" | "error", enable: null as unknown, role: "owner", ents: {} as Record<string, unknown>, corrCalls: 0, corrFail: null as unknown, configStatus: 200, configCalls: 0, calls: [] as unknown[] }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }), usePathname: () => "/p/acme/attribution", useSearchParams: () => new URLSearchParams("tf=30d"), useParams: () => ({ project: "acme" }) }));
vi.mock("@/components/project/useProject", () => ({
  useProject: () => ({ slug: "acme", project: { id: "p1", slug: "acme", name: "Acme", root_domain: "acme.com" }, ws: "w1", me: { data: { user: { email: "o@acme.com" } } } }),
  useProjectFilters: () => ({ filters: { timeframe: "30d", engines: [], topics: [] }, set: vi.fn(), key: "k" }),
}));
vi.mock("@/lib/session", () => ({ useWorkspaceTimezone: () => "UTC", useEntitlements: () => ({ data: {}, isPending: false }), ent: (_d: unknown, k: string) => st.ents[k] }));
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs(undefined, null, () => st.role));
vi.mock("@/components/settings/StepUpDialog", () => ({ StepUpDialog: ({ onVerified }: { onVerified: () => void }) => <button onClick={onVerified}>stub step-up verify</button> }));
const never = () => new Promise<never>(() => undefined);
vi.mock("@/lib/api/attribution", () => ({
  getAttributionConfig: async () => {
    st.configCalls++;
    return st.configStatus === 403 ? { ok: false, status: 403, error: { code: "forbidden", message: "You do not have permission.", request_id: "r" }, wallet: null } : { ok: true, data: { config: st.config }, wallet: null };
  },
  getAttribution: async () => (st.mode === "hang" ? never() : st.mode === "error" ? { ok: false, status: 503, error: { code: "degraded", message: "boom", request_id: "r" }, wallet: null } : { ok: true, data: st.report, wallet: null }),
  enableAttribution: async (...a: unknown[]) => {
    st.calls.push(a);
    return st.enable;
  },
}));

vi.mock("@/lib/api/gsc", () => ({ getGscCorrelation: async () => (st.corrCalls++, st.corrFail) || ({ ok: true, data: { connected: false, health_status: null, window_days: 30, window_start: null, window_end: null, frontier: null, frontier_note: "", signals: [], independence_note: "", correlation_note: "", pages: [], search_queries: [] }, wallet: null }) }));
const cfg = (over: Record<string, unknown> = {}) => ({ id: "c1", project_id: "p1", method: "script", site_token: "st_1", allowed_origins: ["https://acme.com"], conversion_events: [], ga4_property_id: null, credentials_stored: false, status: "pending", receiving: false, first_event_at: null, last_event_at: null, snippet: "<script/>", created_at: "2026-10-01T00:00:00.000Z", ...over });
const row = { url: "https://acme.com/pricing", citations: 10, citations_prior: 8, ai_sessions: 120, ai_sessions_prior: 100, conversions: 6, conversion_rate: 0.05, gsc_ai_impressions: null, organic_clicks: null, pattern: "dual_visibility", flagged: false, note: null };

beforeEach(() => {
  st.config = cfg();
  st.report = { window_days: 30, window_start: "2026-10-01", computed_at: "2026-10-30T03:00:00.000Z", gsc_connected: false, substitution_candidates: 0, measured_floor_note: "x", rows: [row] };
  st.mode = "ok";
  st.role = "owner";
  st.ents = { "integrations.gsc": true, "exports.csv": true, "exports.pdf_per_cycle": 25 };
  st.corrCalls = 0;
  st.corrFail = null;
  st.configStatus = 200;
  st.configCalls = 0;
  st.calls = [];
});
afterEach(cleanup);

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AttributionSection />
    </QueryClientProvider>,
  );
}

describe("STORY-116 review fix: a role that cannot set up tracking still reads the report", () => {
  it("STORY-116 AC U1: a viewer is not sent to the config read, sees the permission reason, and the report loads below", async () => {
    st.role = "viewer";
    mount();
    expect(await screen.findByText("/pricing")).toBeInTheDocument();
    expect(st.configCalls).toBe(0);
    expect(document.querySelector("[data-permission-reason]")).not.toBeNull();
    expect(screen.queryByRole("button", { name: /retry/i })).toBeNull();
  });

  it("STORY-116 AC U1: a 403 on the config read (roles drift) is the same read-only panel, not an error with a retry that cannot work", async () => {
    st.configStatus = 403;
    mount();
    expect(await screen.findByText("/pricing")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /retry/i })).toBeNull();
    expect(screen.getByText(/you do not have permission/i)).toBeInTheDocument();
  });
});

describe("STORY-115 review fix: Search Console beside our data is an entitlement gate on a plan without it", () => {
  it("STORY-115 AC X1: without integrations.gsc the correlation is not requested and a disabled control names the plan", async () => {
    st.ents = { "integrations.gsc": false, "exports.csv": true, "exports.pdf_per_cycle": 25 }; // the section export is allowed, so the only gate on screen is Search Console
    mount();
    expect(await screen.findByText("/pricing")).toBeInTheDocument();
    expect(await screen.findByText(/requires the .* plan/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /beside our data/i })).toBeDisabled();
    expect(st.corrCalls).toBe(0);
    expect(screen.queryByRole("button", { name: /retry/i })).toBeNull();
  });

  it("STORY-115 AC X1: a feature_not_in_plan answer is the same gate, not an outage", async () => {
    st.corrFail = { ok: false, status: 403, error: { code: "feature_not_in_plan", message: "Search Console is not in your plan.", details: { key: "integrations.gsc", min_plan: "growth" }, request_id: "r" }, wallet: null };
    mount();
    expect(await screen.findByText(/requires the .* plan/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /retry/i })).toBeNull();
  });
});

describe("STORY-116 F1/F2: the report's totals render inside the measured-floor frame", () => {
  it("STORY-116 AC F1: totals appear within the measured-floor frame, and a null totals block shows no zeros", async () => {
    st.report = { ...(st.report as object), totals: { measured_from: "2026-01-01", measured_to: "2026-10-30", ai_sessions: { current: 400, prior: null, delta: null, delta_pct: null }, conversions: { current: 20, prior: null, delta: null, delta_pct: null }, conversion_rate: 0.05, conversion_rate_prior: null, by_engine: [], unattributed: { sessions: { current: 900, prior: null, delta: null, delta_pct: null }, conversions: { current: 30, prior: null, delta: null, delta_pct: null } } } };
    const a = mount();
    expect(await screen.findByRole("region", { name: /AI-referred/i })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /unattributed/i })).toBeInTheDocument();
    expect(document.querySelector("[data-measured-floor]")).not.toBeNull();
    a.unmount();
    st.report = { ...(st.report as object), totals: null };
    mount();
    expect(await screen.findByText("/pricing")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /AI-referred/i })).toBeNull();
  });
});
