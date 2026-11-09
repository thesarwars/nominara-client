import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GscCorrelation } from "@/components/attribution/GscCorrelation";
import { GscActions, GscProjectRow } from "@/components/settings/GscProjectRow";
import { GSC_COPY } from "@/lib/copy/metrics";

/** STORY-115 client parts: connect, status, disconnect, manual sync, and the correlation view, over the served shapes (contracts/integrations/gsc.schema.ts). */
const st = vi.hoisted(() => ({ corr: null as unknown, conn: null as unknown, disconnectError: null as unknown, mode: "ok" as "ok" | "hang" | "error", start: null as unknown, role: "owner", calls: [] as unknown[][], assign: vi.fn() }));
const never = () => new Promise<never>(() => undefined);
vi.mock("@/lib/session", () => ({ useWorkspaceTimezone: () => "UTC", useEntitlements: () => ({ data: {}, isPending: false }), ent: () => true }));
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs(undefined, null, () => st.role));
vi.mock("@/components/settings/StepUpDialog", () => ({ StepUpDialog: ({ onVerified }: { onVerified: () => void }) => <button onClick={onVerified}>stub step-up verify</button> }));
vi.mock("@/lib/api/gsc", () => ({
  getProjectGscConnection: async () => (st.mode === "hang" ? never() : st.mode === "error" ? { ok: false, status: 503, error: { code: "degraded", message: "boom", request_id: "r" }, wallet: null } : { ok: true, data: st.conn, wallet: null }),
  getGscCorrelation: async () => (st.mode === "hang" ? never() : st.mode === "error" ? { ok: false, status: 503, error: { code: "degraded", message: "boom", request_id: "r" }, wallet: null } : { ok: true, data: st.corr, wallet: null }),
  startGscOauth: async (...a: unknown[]) => {
    st.calls.push(["start", ...a]);
    return st.start;
  },
  disconnectGsc: async (...a: unknown[]) => {
    st.calls.push(["disconnect", ...a]);
    if (st.disconnectError) {
      const e = st.disconnectError;
      st.disconnectError = null;
      return e;
    }
    return { ok: true, data: null, wallet: null };
  },
  syncGsc: async (...a: unknown[]) => {
    st.calls.push(["sync", ...a]);
    return { ok: true, data: { connection_id: "c1", queued: true }, wallet: null };
  },
}));

const project = { id: "p1", slug: "acme", name: "Acme", root_domain: "acme.com" };
const corr = (over: Record<string, unknown> = {}) => ({
  connected: true,
  health_status: "healthy",
  window_days: 30,
  window_start: "2026-10-01",
  window_end: "2026-10-27",
  frontier: "2026-10-27",
  frontier_note: "Google reports with a lag of a few days; the newest days are not in these figures.",
  signals: [
    { key: "citations", label: "Citations", source: "Nominara tracked answers", frontier: "2026-10-30", limits: "Counts answers we captured, not all answers." },
    { key: "ai_surface_impressions", label: "AI-surface impressions", source: "Google Search Console", frontier: "2026-10-27", limits: "Impressions only, not visits." },
    { key: "ai_sessions", label: "AI sessions", source: "Nominara beacon", frontier: "2026-10-30", limits: "A floor: stripped referrers are not counted." },
  ],
  independence_note: "Three independent measurements; none answers the outcome question alone.",
  correlation_note: "These move together or they do not; the figures do not show one moved the other.",
  pages: [{ url: "https://acme.com/pricing", citations: 12, gsc_ai_impressions: null, ai_sessions: 40 }],
  search_queries: [
    { query: "best crm for startups", report: "classic", label: "Search query, not an AI prompt", impressions: 900, clicks: 31, match: { prompt_id: "pr1", prompt_text: "What is the best CRM for a startup?", method: "trigram", confidence: 0.62, exact: false, low_confidence: false } },
    { query: "crm", report: "classic", label: "Search query, not an AI prompt", impressions: 5000, clicks: 80, match: { prompt_id: "pr2", prompt_text: "Which CRM should I buy?", method: "trigram", confidence: 0.41, exact: false, low_confidence: true } },
    { query: "acme login", report: "classic", label: "Search query, not an AI prompt", impressions: 70, clicks: 60, match: null },
  ],
  ...over,
});
const conn = (over: Record<string, unknown> = {}) => ({
  connection: { id: "c1", project_id: "p1", property_url: "sc-domain:acme.com", property_type: "domain", health_status: "healthy", last_error: null, last_sync_date: "2026-10-27", last_sync_at: "2026-10-27T03:00:00.000Z", backfill_completed: true, frontier_note: "Google reports with a lag of a few days; the newest days are not in these figures.", created_at: "2026-09-01T00:00:00.000Z", ...over },
});
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{ui}</QueryClientProvider>);

beforeEach(() => {
  st.corr = corr();
  st.conn = conn();
  st.disconnectError = null;
  st.mode = "ok";
  st.role = "owner";
  st.calls = [];
  st.start = { ok: true, status: 200, data: { authorization_url: "https://accounts.google.com/o/oauth2/v2/auth?state=s", state_expires_at: "2026-10-30T00:10:00.000Z", property_type: "domain" }, wallet: null };
  st.assign.mockReset();
  Object.defineProperty(window, "location", { value: { ...window.location, assign: st.assign }, writable: true });
});
afterEach(cleanup);

describe("STORY-115 settings row: status", () => {
  it("STORY-115 AC C7: a connected project shows its health in words and the data frontier", async () => {
    wrap(<GscProjectRow project={project} ws="w1" tz="UTC" />);
    expect(await screen.findByText(/healthy/)).toBeInTheDocument();
    expect(screen.getByText(/Data through/)).toBeInTheDocument();
    expect(screen.getByText(conn().connection.frontier_note)).toBeInTheDocument();
  });

  it("STORY-115 AC C7: loading is a skeleton and a failed read is an error with retry, not a blank", async () => {
    st.mode = "hang";
    const a = wrap(<GscProjectRow project={project} ws="w1" tz="UTC" />);
    expect(a.container.querySelector("[data-skeleton], .animate-pulse, [aria-busy=true]")).not.toBeNull();
    a.unmount();
    st.mode = "error";
    wrap(<GscProjectRow project={project} ws="w1" tz="UTC" />);
    expect(await screen.findByRole("button", { name: /retry/i })).toBeInTheDocument();
  });

  it("STORY-115 AC C5: an unauthorized connection is named in words, not colour alone, and offers a reconnect", async () => {
    st.conn = conn({ health_status: "unauthorized" });
    wrap(<GscProjectRow project={project} ws="w1" tz="UTC" />);
    expect(await screen.findByText(/access was refused/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /reconnect/i })).toBeInTheDocument();
  });

  it("STORY-115 AC C1: no credential field is ever shown, even if a response carried one", async () => {
    st.conn = { ...conn(), access_token: "ya29.SECRET", refresh_token: "1//SECRET" };
    wrap(<GscProjectRow project={project} ws="w1" tz="UTC" />);
    await screen.findByText(/healthy/);
    expect(document.body.textContent).not.toMatch(/SECRET|ya29/);
  });

  it("STORY-115 AC C7: a connected row passes the served connection id, so Disconnect and Sync now are enabled and the old unavailable text is gone", async () => {
    wrap(<GscProjectRow project={project} ws="w1" tz="UTC" />);
    await screen.findByText(/healthy/);
    expect(screen.getByRole("button", { name: "Disconnect" })).toBeEnabled();
    const sync = screen.getByRole("button", { name: /sync now/i });
    expect(sync).toBeEnabled();
    expect(document.body.textContent).not.toMatch(/aren't available from this page/i);
    await userEvent.click(sync);
    await waitFor(() => expect(st.calls).toEqual([["sync", "c1"]]));
  });

  it("STORY-115 AC C7: a null connection from GET /projects/{id}/gsc shows Connect, not Disconnect or Sync", async () => {
    st.conn = { connection: null };
    wrap(<GscProjectRow project={project} ws="w1" tz="UTC" />);
    expect(await screen.findByRole("button", { name: /connect/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /sync now/i })).toBeNull();
    expect(screen.queryByRole("button", { name: "Disconnect" })).toBeNull();
  });

  it("STORY-115 AC C6: a step-up requirement on Disconnect opens the re-authentication and retries the delete once", async () => {
    st.disconnectError = { ok: false, status: 401, error: { code: "step_up_required", message: "m", details: { methods: ["email_otp"] }, request_id: "r" }, wallet: null };
    wrap(<GscProjectRow project={project} ws="w1" tz="UTC" />);
    await screen.findByText(/healthy/);
    await userEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Disconnect" }));
    const verify = await screen.findByRole("button", { name: /stub step-up verify/i });
    await userEvent.click(verify);
    await waitFor(() => expect(st.calls).toEqual([["disconnect", "c1"], ["disconnect", "c1"]]));
  });
});

describe("STORY-115 settings row: connect", () => {
  beforeEach(() => {
    st.conn = { connection: null };
  });

  it("STORY-115 AC C1: connecting is stated as free and read-only, prefilled with the project's domain property", async () => {
    wrap(<GscProjectRow project={project} ws="w1" tz="UTC" />);
    const box = await screen.findByRole("textbox", { name: /search console property/i });
    expect(box).toHaveValue("sc-domain:acme.com");
    expect(screen.getByRole("button", { name: /connect.*free/i })).toBeInTheDocument();
    expect(screen.getByText(GSC_COPY.readOnly)).toBeInTheDocument();
  });

  it("STORY-115 AC C1: connecting sends the project and the confirmed property, then goes to Google's consent page", async () => {
    wrap(<GscProjectRow project={project} ws="w1" tz="UTC" />);
    await userEvent.click(await screen.findByRole("button", { name: /connect/i }));
    await waitFor(() => expect(st.calls).toEqual([["start", "p1", "sc-domain:acme.com"]]));
    await waitFor(() => expect(st.assign).toHaveBeenCalledWith("https://accounts.google.com/o/oauth2/v2/auth?state=s"));
  });

  it("STORY-115 AC C1: an authorisation URL that is not Google's is refused and never followed", async () => {
    st.start = { ok: true, status: 200, data: { authorization_url: "https://evil.example/o?state=s", state_expires_at: "x", property_type: "domain" }, wallet: null };
    wrap(<GscProjectRow project={project} ws="w1" tz="UTC" />);
    await userEvent.click(await screen.findByRole("button", { name: /connect/i }));
    await waitFor(() => expect(st.calls).toHaveLength(1));
    expect(st.assign).not.toHaveBeenCalled();
  });

  it("STORY-115 AC C2: a property that is neither sc-domain: nor an https URL prefix is refused before any request", async () => {
    wrap(<GscProjectRow project={project} ws="w1" tz="UTC" />);
    const box = await screen.findByRole("textbox", { name: /search console property/i });
    await userEvent.clear(box);
    await userEvent.type(box, "acme.com");
    await userEvent.click(screen.getByRole("button", { name: /connect/i }));
    expect(await screen.findByText(/sc-domain:example\.com or an https/i)).toBeInTheDocument();
    expect(st.calls).toEqual([]);
  });

  it("STORY-115 AC C1: a step-up requirement opens the re-authentication and retries once", async () => {
    st.start = { ok: false, status: 401, error: { code: "step_up_required", message: "m", details: { methods: ["email_otp"] }, request_id: "r" }, wallet: null };
    wrap(<GscProjectRow project={project} ws="w1" tz="UTC" />);
    await userEvent.click(await screen.findByRole("button", { name: /connect/i }));
    const verify = await screen.findByRole("button", { name: /stub step-up verify/i });
    st.start = { ok: true, status: 200, data: { authorization_url: "https://accounts.google.com/o/oauth2/v2/auth?state=s", state_expires_at: "x", property_type: "domain" }, wallet: null };
    await userEvent.click(verify);
    await waitFor(() => expect(st.calls).toHaveLength(2));
  });

  it("STORY-115 AC C1: a role that cannot change the workspace sees Connect disabled with the reason", async () => {
    st.role = "viewer";
    wrap(<GscProjectRow project={project} ws="w1" tz="UTC" />);
    const b = await screen.findByRole("button", { name: /connect/i });
    expect(b).toBeDisabled();
    expect(b.getAttribute("aria-describedby")).toBeTruthy();
  });
});

describe("STORY-115 actions with a connection id", () => {
  it("STORY-115 AC C6: Disconnect asks first, says the history is kept, then deletes by id", async () => {
    wrap(<GscActions connectionId="c1" projectId="p1" ws="w1" />);
    await userEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    const dlg = await screen.findByRole("dialog");
    expect(within(dlg).getByText(/Synced history is kept/)).toBeInTheDocument();
    expect(st.calls).toEqual([]);
    await userEvent.click(within(dlg).getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(st.calls).toEqual([["disconnect", "c1"]]));
  });

  it("STORY-115 AC C6: a disconnect also refreshes the project's attribution read, whose gsc_connected flag it changes", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    qc.setQueryData(["ws", "w1", "project", "p1", "attribution", "30d"], { gsc_connected: true });
    render(<QueryClientProvider client={qc}><GscActions connectionId="c1" projectId="p1" ws="w1" /></QueryClientProvider>);
    await userEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(qc.getQueryState(["ws", "w1", "project", "p1", "attribution", "30d"])?.isInvalidated).toBe(true));
  });

  it("STORY-115 AC S2: Sync now states it is free and queues one sync by id", async () => {
    wrap(<GscActions connectionId="c1" projectId="p1" ws="w1" />);
    const b = screen.getByRole("button", { name: /sync now.*free/i });
    await userEvent.click(b);
    await waitFor(() => expect(st.calls).toEqual([["sync", "c1"]]));
    expect(await screen.findByText(/sync queued/i)).toBeInTheDocument();
  });
});

describe("STORY-115 correlation view", () => {
  it("STORY-115 AC X2/X4 (#18, #20): three signals side by side, each with its source, frontier and limits", async () => {
    wrap(<GscCorrelation projectId="p1" ws="w1" timeframe="30d" tz="UTC" />);
    const list = await screen.findByRole("list", { name: /signals/i });
    for (const s of corr().signals) {
      expect(within(list).getByText(s.label)).toBeInTheDocument();
      expect(within(list).getByText(s.source)).toBeInTheDocument();
      expect(within(list).getByText(s.limits)).toBeInTheDocument();
    }
    expect(screen.getByText(corr().independence_note)).toBeInTheDocument();
    expect(screen.getByText(corr().correlation_note)).toBeInTheDocument();
    expect(screen.getByText(conn().connection.frontier_note)).toBeInTheDocument();
  });

  it("STORY-115 decision 84: an unknown AI-surface figure is a dash, never 0, and the degraded state is explained", async () => {
    wrap(<GscCorrelation projectId="p1" ws="w1" timeframe="30d" tz="UTC" />);
    const table = await screen.findByRole("table", { name: /pages/i });
    const cells = within(table).getAllByRole("row")[1]!.querySelectorAll("td");
    expect(cells[2]!.textContent).toBe("—");
    expect(cells[2]!.textContent).not.toMatch(/^0$/);
    expect(screen.getByText(GSC_COPY.aiSurfaceUnknown)).toBeInTheDocument();
  });

  it("STORY-115 AC X1: a served AI-surface number renders and the unknown explanation goes away", async () => {
    st.corr = corr({ pages: [{ url: "https://acme.com/pricing", citations: 12, gsc_ai_impressions: 1234, ai_sessions: 40 }] });
    wrap(<GscCorrelation projectId="p1" ws="w1" timeframe="30d" tz="UTC" />);
    const table = await screen.findByRole("table", { name: /pages/i });
    expect(within(table).getByText("1,234")).toBeInTheDocument();
    expect(screen.queryByText(GSC_COPY.aiSurfaceUnknown)).toBeNull();
  });

  it("STORY-115 AC J2/J4 (#15, #11): queries are labelled search queries, matches are similar-never-exact with their confidence, and a low one is labelled", async () => {
    wrap(<GscCorrelation projectId="p1" ws="w1" timeframe="30d" tz="UTC" />);
    const table = await screen.findByRole("table", { name: /search queries/i });
    expect(within(table).getAllByText("Search query, not an AI prompt")).toHaveLength(3);
    expect(within(table).getByText(/62%/)).toBeInTheDocument();
    expect(within(table).getByText(/41%/)).toBeInTheDocument();
    expect(within(table).getByText(GSC_COPY.lowConfidence)).toBeInTheDocument();
    expect(within(table).getAllByText(GSC_COPY.similar).length).toBeGreaterThan(0);
    expect(within(table).queryByText(/exact match/i)).toBeNull();
    expect(within(table).getByText(GSC_COPY.noMatch)).toBeInTheDocument();
  });

  it("STORY-115 AC C7: not connected is an empty state that points to settings, not a table of zeros", async () => {
    st.corr = corr({ connected: false, health_status: null, frontier: null, pages: [], search_queries: [] });
    wrap(<GscCorrelation projectId="p1" ws="w1" timeframe="30d" tz="UTC" />);
    expect(await screen.findByText(GSC_COPY.notConnected)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /search console settings/i })).toHaveAttribute("href", "/settings/integrations");
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("STORY-115 AC X1: loading is a skeleton and a failed read is an error with retry", async () => {
    st.mode = "hang";
    const a = wrap(<GscCorrelation projectId="p1" ws="w1" timeframe="30d" tz="UTC" />);
    expect(a.container.querySelector("[aria-busy=true], .animate-pulse")).not.toBeNull();
    a.unmount();
    st.mode = "error";
    wrap(<GscCorrelation projectId="p1" ws="w1" timeframe="30d" tz="UTC" />);
    expect(await screen.findByRole("button", { name: /retry/i })).toBeInTheDocument();
  });

  it("STORY-115 AC X3 (#19): the copy this view owns states no cause", () => {
    const flat: unknown[] = Object.values(GSC_COPY).flatMap((v): unknown[] => (typeof v === "object" ? Object.values(v) : [v]));
    for (const v of flat) {
      const text = typeof v === "function" ? v(50) : String(v);
      expect(text).not.toMatch(/\b(caused|causes|because of|led to|drove|driven by|resulted in)\b/i);
    }
  });
});
