import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AttributionSection } from "@/components/attribution/AttributionSection";
import { ATTRIBUTION_COPY, METRIC_COPY } from "@/lib/copy/metrics";

/** STORY-116: the attribution section over the served shapes (contracts/attribution/*.schema.ts). */
const st = vi.hoisted(() => ({ config: null as unknown, report: null as unknown, mode: "ok" as "ok" | "hang" | "error", enable: null as unknown, role: "owner", calls: [] as unknown[] }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }), usePathname: () => "/p/acme/attribution", useSearchParams: () => new URLSearchParams("tf=30d"), useParams: () => ({ project: "acme" }) }));
vi.mock("@/components/project/useProject", () => ({
  useProject: () => ({ slug: "acme", project: { id: "p1", slug: "acme", name: "Acme", root_domain: "acme.com" }, ws: "w1", me: { data: { user: { email: "o@acme.com" } } } }),
  useProjectFilters: () => ({ filters: { timeframe: "30d", engines: [], topics: [] }, set: vi.fn(), key: "k" }),
}));
vi.mock("@/lib/session", () => ({ useWorkspaceTimezone: () => "UTC", useEntitlements: () => ({ data: {}, isPending: false }), ent: () => true }));
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs(undefined, null, () => st.role));
vi.mock("@/components/settings/StepUpDialog", () => ({ StepUpDialog: ({ onVerified }: { onVerified: () => void }) => <button onClick={onVerified}>stub step-up verify</button> }));
const never = () => new Promise<never>(() => undefined);
vi.mock("@/lib/api/attribution", () => ({
  getAttributionConfig: async () => (st.mode === "hang" ? never() : { ok: true, data: { config: st.config }, wallet: null }),
  getAttribution: async () => (st.mode === "hang" ? never() : st.mode === "error" ? { ok: false, status: 503, error: { code: "degraded", message: "boom", request_id: "r" }, wallet: null } : { ok: true, data: st.report, wallet: null }),
  enableAttribution: async (...a: unknown[]) => {
    st.calls.push(a);
    return st.enable;
  },
}));

vi.mock("@/lib/api/gsc", () => ({ getGscCorrelation: async () => ({ ok: true, data: { connected: false, health_status: null, window_days: 30, window_start: null, window_end: null, frontier: null, frontier_note: "", signals: [], independence_note: "", correlation_note: "", pages: [], search_queries: [] }, wallet: null }) }));
const cfg = (over: Record<string, unknown> = {}) => ({ id: "c1", project_id: "p1", method: "script", site_token: "st_1", allowed_origins: ["https://acme.com"], conversion_events: [], ga4_property_id: null, credentials_stored: false, status: "pending", receiving: false, first_event_at: null, last_event_at: null, snippet: '<script async src="https://t.example/a.js" data-site="st_1"></script>', created_at: "2026-10-01T00:00:00.000Z", ...over });
const row = (over: Record<string, unknown> = {}) => ({ url: "https://acme.com/pricing", citations: 10, citations_prior: 8, ai_sessions: 120, ai_sessions_prior: 100, conversions: 6, conversion_rate: 0.05, gsc_ai_impressions: null, organic_clicks: null, pattern: "dual_visibility", flagged: false, note: null, ...over });
const report = (rows: unknown[], over: Record<string, unknown> = {}) => ({ window_days: 30, window_start: "2026-10-01", computed_at: "2026-10-30T03:00:00.000Z", gsc_connected: false, substitution_candidates: 0, measured_floor_note: "x", rows, ...over });

beforeEach(() => {
  st.config = null;
  st.report = report([]);
  st.mode = "ok";
  st.role = "owner";
  st.calls = [];
  st.enable = { ok: true, status: 201, data: cfg(), wallet: null };
  Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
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

describe("STORY-116 unconnected state", () => {
  it("STORY-116 AC U1 (#1): with nothing connected the section is usable, says what it would reveal and how to enable it", async () => {
    mount();
    expect(await screen.findByText(/what this shows once it/i)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /site origin/i })).toHaveValue("https://acme.com");
    expect(screen.getByRole("button", { name: /get the snippet/i })).toBeEnabled();
    expect(screen.getByRole("link", { name: /connect search console/i })).toBeInTheDocument();
    expect(screen.getByText(ATTRIBUTION_COPY.floor)).toBeInTheDocument();
  });

  it("STORY-116 AC U1: a role that cannot change the configuration sees the control disabled with the reason, not hidden", async () => {
    st.role = "viewer";
    mount();
    const b = await screen.findByRole("button", { name: /get the snippet/i });
    expect(b).toBeDisabled();
    expect(b.getAttribute("aria-describedby")).toBeTruthy();
  });

  it("STORY-116 AC U1: setting up sends the origin the operator confirmed and shows the snippet", async () => {
    mount();
    await userEvent.click(await screen.findByRole("button", { name: /get the snippet/i }));
    await waitFor(() => expect(st.calls).toEqual([["p1", ["https://acme.com"]]]));
    expect(await screen.findByText(/data-site="st_1"/)).toBeInTheDocument();
  });

  it("STORY-116 AC U1: a malformed origin is refused before any request", async () => {
    mount();
    const box = await screen.findByRole("textbox", { name: /site origin/i });
    await userEvent.clear(box);
    await userEvent.type(box, "acme.com/pricing");
    await userEvent.click(screen.getByRole("button", { name: /get the snippet/i }));
    expect(await screen.findByText(/scheme, host and optional port only/i)).toBeInTheDocument();
    expect(st.calls).toEqual([]);
  });

  it("STORY-116 AC U1: a step-up requirement opens the re-authentication and retries once", async () => {
    st.enable = { ok: false, status: 401, error: { code: "step_up_required", message: "m", details: { methods: ["email_otp"] }, request_id: "r" }, wallet: null };
    mount();
    await userEvent.click(await screen.findByRole("button", { name: /get the snippet/i }));
    const verify = await screen.findByRole("button", { name: /stub step-up verify/i });
    st.enable = { ok: true, status: 201, data: cfg(), wallet: null };
    await userEvent.click(verify);
    await waitFor(() => expect(st.calls).toHaveLength(2));
  });
});

describe("STORY-116 receiving indicator", () => {
  it("STORY-116 AC U2 (#2): never-received, stale and live are three different words", async () => {
    st.config = cfg();
    const a = mount();
    expect(await screen.findByText(/no event has arrived yet/i)).toBeInTheDocument();
    a.unmount();
    st.config = cfg({ status: "stale", last_event_at: "2026-10-20T10:00:00.000Z", first_event_at: "2026-10-01T10:00:00.000Z" });
    const b = mount();
    expect(await screen.findByText(/ai referral tracking: stale/i)).toBeInTheDocument();
    expect(screen.queryByText(/no event has arrived yet/i)).toBeNull();
    expect(screen.getByText(/no event for over 24 hours/i)).toBeInTheDocument();
    b.unmount();
    st.config = cfg({ status: "receiving", receiving: true, last_event_at: "2026-10-30T10:00:00.000Z" });
    mount();
    expect(await screen.findByText(/ai referral tracking: receiving/i)).toBeInTheDocument();
    expect(screen.queryByText(/stale/i)).toBeNull();
  });

  it("STORY-116 AC U2: the snippet stays on screen once events arrive, with a copy control", async () => {
    st.config = cfg({ status: "receiving", receiving: true, last_event_at: "2026-10-30T10:00:00.000Z" });
    mount();
    await userEvent.click(await screen.findByRole("button", { name: /copy/i }));
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining("data-site"));
  });
});

describe("STORY-116 sources independently", () => {
  it("STORY-116 AC U3 (#3): Search Console alone renders the report, beacon not set up", async () => {
    st.config = null;
    st.report = report([row({ gsc_ai_impressions: 900 })], { gsc_connected: true });
    mount();
    expect(await screen.findByText("/pricing")).toBeInTheDocument();
    expect(screen.getByText(/search console: connected/i)).toBeInTheDocument();
    expect(screen.getByText(/ai referral tracking: not set up/i)).toBeInTheDocument();
  });

  it("STORY-116 AC U3: the beacon alone renders the report, with impressions as a dash and 'not connected'", async () => {
    st.config = cfg({ status: "receiving", receiving: true, last_event_at: "2026-10-30T10:00:00.000Z" });
    st.report = report([row()]);
    mount();
    const table = await screen.findByRole("table");
    expect(within(table).getAllByText("—").length).toBeGreaterThan(0);
    expect(screen.getByText(/search console: not connected/i)).toBeInTheDocument();
  });

  it("STORY-116 AC U4 (#4): no other screen imports the attribution module", () => {
    const hits = execSync(`grep -rlE "lib/api/attribution|components/attribution" app components lib --include=*.ts --include=*.tsx || true`).toString().split("\n").filter(Boolean).sort();
    expect(hits).toEqual(["app/(dashboard)/p/[project]/attribution/page.tsx", "components/attribution/AttributionSection.tsx", "components/attribution/SectionExport.tsx", "lib/copy/metrics.ts"].sort()); // metrics.ts only names the component in a comment; SectionExport is the section's own export control
  });
});

describe("STORY-116 the figures", () => {
  const rows = [
    row({ url: "https://acme.com/a", pattern: "dual_visibility" }),
    row({ url: "https://acme.com/sub", pattern: "ai_substitution_candidate", flagged: true, note: "n", citations: 20, citations_prior: 10, ai_sessions: 40, ai_sessions_prior: 90 }),
    row({ url: "https://acme.com/inv", pattern: "invisible_both", citations: 0, citations_prior: 0, ai_sessions: 0, ai_sessions_prior: 0, conversions: 0, conversion_rate: null }),
    row({ url: "https://acme.com/few", pattern: "insufficient_data", ai_sessions: 3, ai_sessions_prior: 2, conversions: 0, conversion_rate: 0 }),
  ];
  beforeEach(() => {
    st.config = cfg({ status: "receiving", receiving: true, last_event_at: "2026-10-30T10:00:00.000Z" });
    st.report = report(rows, { substitution_candidates: 1, gsc_connected: true });
  });

  it("STORY-116 AC F5 (#9): the per-URL table has citations, sessions, conversions, rate and pattern", async () => {
    mount();
    const t = await screen.findByRole("table");
    for (const h of ["URL", "Citations", "AI sessions", "Conversions", "Conversion rate", "Pattern"]) expect(within(t).getByRole("columnheader", { name: new RegExp(h, "i") })).toBeInTheDocument();
  });

  it("STORY-116 AC F6 (#10, #11): the substitution candidate is first and flagged; the invisible row is present", async () => {
    mount();
    const t = await screen.findByRole("table");
    const body = within(t).getAllByRole("row").slice(1);
    expect(body[0]).toHaveTextContent("/sub");
    expect(within(body[0]!).getByText(/ai substitution candidate/i)).toBeInTheDocument();
    expect(within(t).getByText("/inv")).toBeInTheDocument();
  });

  it("STORY-116 AC D4 (#17): the substitution reads as co-movement and names alternative explanations", async () => {
    mount();
    const t = await screen.findByRole("table");
    expect(within(t).getByText(ATTRIBUTION_COPY.substitution)).toBeInTheDocument();
    expect(ATTRIBUTION_COPY.substitution).toMatch(/moved together/i);
    expect(ATTRIBUTION_COPY.substitution).toMatch(/other explanations/i);
  });

  it("STORY-116 AC F7 (#12): an insufficient-data row states what it needs and shows no pattern word", async () => {
    mount();
    const t = await screen.findByRole("table");
    const r = within(t).getByText("/few").closest("tr")!;
    expect(r).toHaveTextContent(/needs at least 30 AI sessions/i);
    expect(r).not.toHaveTextContent(/dual visibility|invisible|organic only|ai only/i);
  });

  it("STORY-116 AC F8 (#13): a null rate is an em dash and a page with zero sessions never shows 0%", async () => {
    mount();
    const t = await screen.findByRole("table");
    const r = within(t).getByText("/inv").closest("tr")!;
    expect(r).toHaveTextContent("—");
    expect(r).not.toHaveTextContent(/\b0(\.0)?%/);
  });

  it("STORY-116 AC F3 (#7): impressions sit in their own column with their own limitation note, never added to citations", async () => {
    st.report = report([row({ gsc_ai_impressions: 900 })], { gsc_connected: true });
    mount();
    const t = await screen.findByRole("table");
    expect(within(t).getByRole("columnheader", { name: /search console impressions/i })).toBeInTheDocument();
    expect(screen.getByText(ATTRIBUTION_COPY.impressions)).toBeInTheDocument();
    expect(within(t).getByText("900")).toBeInTheDocument();
    expect(within(t).getByText("900").closest("tr")).toHaveTextContent(/10 was 8/); // citations unchanged by the impressions
  });

  it("STORY-116 AC F4 (#8): the data frontier is labelled and today is never implied", async () => {
    mount();
    await screen.findByRole("table");
    const f = screen.getByText(/data from 2026-10-01/i);
    expect(f).toHaveTextContent(/computed/i);
    expect(f).toHaveTextContent(/today/i);
    expect(f).toHaveTextContent(/not included/i);
  });

  it("STORY-116 AC D5 (#18): the three signals are framed as three independent measurements, none answering alone", async () => {
    mount();
    await screen.findByRole("table");
    expect(screen.getByText(ATTRIBUTION_COPY.threeSignals)).toBeInTheDocument();
    expect(ATTRIBUTION_COPY.threeSignals).toMatch(/three/i);
    expect(ATTRIBUTION_COPY.threeSignals).toMatch(/none .* alone/i);
  });

  it("STORY-116 AC D6 (#19): a column label opens its definition from the copy constants", async () => {
    mount();
    const t = await screen.findByRole("table");
    await userEvent.click(within(t).getByRole("button", { name: METRIC_COPY.attribution_cvr.label }));
    expect(await screen.findByText(METRIC_COPY.attribution_cvr.definition)).toBeInTheDocument();
  });

  it("STORY-116 AC D1 (#14): the measured-floor caveat is on the figures, from the shared constant", async () => {
    mount();
    await screen.findByRole("table");
    expect(screen.getByText(ATTRIBUTION_COPY.floor)).toBeInTheDocument();
  });
});

describe("STORY-116 async states", () => {
  it("STORY-116 AC D7 (#20): loading is a skeleton, error has retry, an empty report names the next step", async () => {
    st.mode = "hang";
    const a = mount();
    expect(document.querySelector("[data-skeleton], .animate-pulse, [aria-busy='true']")).not.toBeNull();
    a.unmount();
    st.mode = "error";
    st.config = cfg({ status: "receiving", receiving: true, last_event_at: "2026-10-30T10:00:00.000Z" });
    const b = mount();
    expect(await screen.findByRole("button", { name: /retry/i })).toBeInTheDocument();
    b.unmount();
    st.mode = "ok";
    st.report = report([]);
    mount();
    expect(await screen.findByText(/no pages with ai-referred sessions or citations in this window/i)).toBeInTheDocument();
  });

  it("STORY-116 AC D7: a report older than the data (computed_at null) says nothing has been computed yet", async () => {
    st.config = cfg();
    st.report = report([], { window_start: null, computed_at: null });
    mount();
    expect(await screen.findByText(/not been computed yet/i)).toBeInTheDocument();
  });
});

describe("STORY-116 discipline (#15, #16)", () => {
  const src = [readFileSync("components/attribution/AttributionSection.tsx", "utf8"), JSON.stringify(ATTRIBUTION_COPY)].join("\n");
  it("STORY-116 AC D2 (#15): nothing in the section scales or estimates the counts", () => {
    // The floor sentence itself says "never extrapolated"; every other string is scanned.
    expect(src.replace(ATTRIBUTION_COPY.floor, "")).not.toMatch(/estimated_total|extrapolat|strip(ping)?[_ ]rate|scale[_ ]?up|gross[_ ]?up/i);
  });
  it("STORY-116 AC D3 (#16): no causal phrasing in the section or its copy", () => {
    expect(src).not.toMatch(/\bcaused\b|because of|led to|drove|driven by|resulted in|\bcauses\b/i);
  });
});
