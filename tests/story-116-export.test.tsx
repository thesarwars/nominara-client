import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AttributionSection } from "@/components/attribution/AttributionSection";
import { useToasts } from "@/components/feedback/toast";
import { ATTRIBUTION_COPY } from "@/lib/copy/metrics";
import { PLAN_NAME, minPlanFor } from "@/lib/plans/snapshot";

/**
 * STORY-116 AC19 / scenario 20: exports from the Attribution section. The served export (POST /v1/projects/{id}/reports/export) takes a
 * closed section list with no attribution entry, so the call is PENDING (lib/api/attribution.ts): these tests pin the interface half. The
 * file's contents (caveat + methodology footer) are the API's to stamp in; the interface says so, shows the price, and gates it.
 */
const st = vi.hoisted(() => ({ ents: {} as Record<string, unknown>, calls: [] as unknown[], report: null as unknown, result: null as unknown, assign: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }), usePathname: () => "/p/acme/attribution", useSearchParams: () => new URLSearchParams("tf=30d"), useParams: () => ({ project: "acme" }) }));
vi.mock("@/components/project/useProject", () => ({
  useProject: () => ({ slug: "acme", project: { id: "p1", slug: "acme", name: "Acme", root_domain: "acme.com" }, ws: "w1", me: { data: { user: { email: "o@acme.com" } } } }),
  useProjectFilters: () => ({ filters: { timeframe: "30d", engines: [], topics: [] }, set: vi.fn(), key: "k" }),
}));
vi.mock("@/lib/session", () => ({ useWorkspaceTimezone: () => "UTC", useEntitlements: () => ({ data: { entitlements: Object.fromEntries(Object.entries(st.ents).map(([k, value]) => [k, { value, live: true }])) }, isPending: false }), ent: (e: { entitlements?: Record<string, { value: unknown }> } | undefined, k: string) => e?.entitlements?.[k]?.value }));
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));
vi.mock("@/components/settings/StepUpDialog", () => ({ StepUpDialog: () => null }));
vi.mock("@/components/reports/exportDownload", async (orig) => ({ ...(await orig<typeof import("@/components/reports/exportDownload")>()), openDownload: (id: string) => st.assign(id) }));
vi.mock("@/lib/api/gsc", () => ({ getGscCorrelation: async () => ({ ok: true, data: { connected: false, health_status: null, window_days: 30, window_start: null, window_end: null, frontier: null, frontier_note: "", signals: [], independence_note: "", correlation_note: "", pages: [], search_queries: [] }, wallet: null }) }));
vi.mock("@/lib/api/attribution", () => ({
  getAttributionConfig: async () => ({ ok: true, data: { config: null }, wallet: null }),
  getAttribution: async () => ({ ok: true, data: st.report, wallet: null }),
  enableAttribution: vi.fn(),
  exportAttributionSection: async (...a: unknown[]) => {
    st.calls.push(a);
    return st.result;
  },
}));

const row = { url: "https://acme.com/pricing", citations: 10, citations_prior: 8, ai_sessions: 120, ai_sessions_prior: 100, conversions: 6, conversion_rate: 0.05, gsc_ai_impressions: null, organic_clicks: null, pattern: "dual_visibility", flagged: false, note: null };
const report = (over: Record<string, unknown> = {}) => ({ window_days: 30, window_start: "2026-10-01", computed_at: "2026-10-30T03:00:00.000Z", gsc_connected: false, substitution_candidates: 0, measured_floor_note: "x", rows: [row], ...over });
const exported = { ok: true, data: { export_id: "0b9d3c1e-1111-4222-8333-444455556666", format: "csv", filename: "acme-attribution-30d.csv", download_url: "https://api.example/x", footer: {}, pdf: { used: 3, cap: 25 } }, wallet: null };
beforeEach(() => {
  st.ents = { "exports.pdf_per_cycle": 25, "exports.csv": true };
  st.calls = [];
  st.report = report();
  st.result = exported;
  st.assign.mockClear();
  useToasts.setState({ toasts: [] });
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
/** The export control sits in the measured-floor frame, beside the caveat it carries. */
const frame = async () => (await screen.findByText(ATTRIBUTION_COPY.floor)).closest("[data-measured-floor]")!.parentElement as HTMLElement;

describe("STORY-116 AC19: the export appears only when the report has data", () => {
  it("STORY-116 AC19: a computed report with no rows has no export control", async () => {
    st.report = report({ rows: [] });
    mount();
    await frame();
    expect(screen.queryByRole("group", { name: "Export this section" })).not.toBeInTheDocument();
  });
  it("STORY-116 AC19: a report that has not been computed yet has no export control", async () => {
    st.report = report({ rows: [], window_start: null, computed_at: null });
    mount();
    await screen.findByText(/not been computed yet/i);
    expect(screen.queryByRole("group", { name: "Export this section" })).not.toBeInTheDocument();
  });
  it("STORY-116 AC19: with rows the export control is shown", async () => {
    mount();
    expect(await screen.findByRole("group", { name: "Export this section" })).toBeInTheDocument();
  });
});

describe("STORY-116 AC19: the section export", () => {
  it("STORY-116 scenario 20: the export sits inside the measured-floor frame, says what it carries, and states its price as free", async () => {
    mount();
    const f = await frame();
    const group = within(f).getByRole("group", { name: "Export this section" });
    expect(within(group).getByRole("button", { name: /CSV.*free/i })).toBeEnabled();
    expect(within(group).getByRole("button", { name: /PDF.*free/i })).toBeEnabled();
    expect(group).toHaveTextContent(ATTRIBUTION_COPY.exportCarries);
    expect(ATTRIBUTION_COPY.exportCarries).toMatch(/measured-floor/i);
    expect(ATTRIBUTION_COPY.exportCarries).toMatch(/methodology footer/i);
  });

  it("STORY-116 scenario 20: choosing CSV asks for exactly this section and timeframe, opens the stored download and confirms it was free", async () => {
    mount();
    await userEvent.click(await screen.findByRole("button", { name: /CSV.*free/i }));
    await waitFor(() => expect(st.assign).toHaveBeenCalledWith("0b9d3c1e-1111-4222-8333-444455556666"));
    expect(st.calls).toEqual([["p1", { format: "csv", timeframe: "30d" }]]);
    expect(useToasts.getState().toasts[0]).toMatchObject({ title: "CSV ready" });
    expect(useToasts.getState().toasts[0]!.body).toMatch(/free/i);
  });

  it("STORY-116 scenario 20: a refused export opens nothing and says why", async () => {
    st.result = { ok: false, status: 429, error: { code: "quota_exceeded", message: "You've used all 25 PDF exports this cycle.", request_id: "r" }, wallet: null };
    mount();
    await userEvent.click(await screen.findByRole("button", { name: /PDF.*free/i }));
    await waitFor(() => expect(useToasts.getState().toasts[0]).toMatchObject({ title: "Export failed", tone: "critical" }));
    expect(useToasts.getState().toasts[0]!.body).toMatch(/25 PDF exports/);
    expect(st.assign).not.toHaveBeenCalled();
  });

  it("STORY-116 scenario 20: a format the plan lacks is disabled and names the plan that unlocks it, never hidden", async () => {
    st.ents = { "exports.pdf_per_cycle": 0, "exports.csv": false };
    mount();
    const f = await frame();
    const csv = within(f).getAllByRole("button", { name: /^CSV$/ })[0]!;
    expect(csv).toBeDisabled();
    const plan = PLAN_NAME[minPlanFor("exports.csv", (v) => v === true)!];
    expect(document.getElementById(csv.getAttribute("aria-describedby")!)).toHaveTextContent(`Requires the ${plan} plan`);
    expect(within(f).getAllByRole("button", { name: /^PDF$/ })[0]).toBeDisabled();
    expect(st.calls).toEqual([]);
  });
});
