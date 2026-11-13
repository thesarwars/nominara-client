import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReportsSection } from "@/components/reports/ReportsSection";
import { ReportPreview } from "@/components/reports/ReportPreview";
import { PLAN_NAME, minPlanFor } from "@/lib/plans/snapshot";
import { REPORT_LOW_CONFIDENCE_COPY } from "@/lib/copy/metrics";
import type { Scorecards } from "@/lib/api/contract";

/** STORY-100 scenarios 3, 6, 15, 16 and 17 on the composer, the preview and the delivery history. */
const st = vi.hoisted(() => ({ ents: {} as Record<string, unknown>, schedules: [] as unknown[], theme: null as unknown }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }), usePathname: () => "/p/acme/reports", useSearchParams: () => new URLSearchParams("tf=30d"), useParams: () => ({ project: "acme" }) }));
vi.mock("@/components/project/useProject", () => ({
  useProject: () => ({ slug: "acme", project: { id: "p1", slug: "acme", name: "Acme", root_domain: "acme.com" }, ws: "w1", ents: { data: { entitlements: Object.fromEntries(Object.entries(st.ents).map(([k, value]) => [k, { value, live: true }])) } } }),
  useProjectFilters: () => ({ filters: { timeframe: "30d", engines: [], topics: [] }, set: vi.fn(), key: "k" }),
}));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), useWorkspaceTimezone: () => "UTC" }));
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));
const ok = (data: unknown) => ({ ok: true, data, wallet: null });
const footer = { data_through: "2026-10-27", engines: ["chatgpt"], engine_data_sources: [{ engine_key: "chatgpt", data_source: "live" }], timeframe: "30d", sample_size: 12, live_capture_ratio: 0.5, scoring_version: "v3", weight_overrides: null, note: "How this is measured." };
const blended = (confidence: string, presence: number | null = 0.4) => ({ visibility_score: 41, visibility_delta: 3, confidence, measured_cells: 12, metrics: { presence_rate: presence, cells_total: 12 } });
const scorecards = (confidence: string, presence: number | null = 0.4) => ({ blended: blended(confidence, presence), engines: [{ engine_key: "chatgpt", display_name: "ChatGPT", visibility_score: 41 }] });
vi.mock("@/lib/api/analytics", () => ({ getScorecards: async () => ok(scorecards("high")), getGrowthMap: async () => ok(null) }));
vi.mock("@/lib/api/aux", () => ({ getLatestAudit: async () => ok([]) }));
vi.mock("@/lib/api/competitors", () => ({ getCompetitorPanel: async () => ok({ rows: [] }) }));
vi.mock("@/lib/api/sources", () => ({ getSourceIndex: async () => ok(null) }));
vi.mock("@/lib/api/tasks", () => ({ listTasks: async () => ok([]) }));
vi.mock("@/lib/api/reports", () => ({
  listThemes: async () => ok(st.theme ? [st.theme] : []),
  getMethodology: async () => ok(footer),
  listSchedules: async () => ok(st.schedules),
  listShareTokens: async () => ok([]),
  exportReport: vi.fn(),
  revokeReportLink: vi.fn(),
  mintShareToken: vi.fn(),
  revokeShareToken: vi.fn(),
  createSchedule: vi.fn(),
  deleteSchedule: vi.fn(),
  sendScheduleNow: vi.fn(),
  setSchedulePaused: vi.fn(),
}));

const theme = { theme_id: "t1", name: "Apex default", is_default: true, color_primary: "#0f766e", color_accent: "#b45309", color_bg: "#fffbeb", color_fg: "#0f172a", font_family: "Geist", logo_url: "data:image/png;base64,iVBORw0KGgo=", hide_nominara_brand: true, custom_css: null };
const delivery = (n: number, status: string, reason: string | null) => ({ delivery_id: `d${n}`, at: `2026-10-${String(10 + n).padStart(2, "0")}T09:00:00.000Z`, status, reason, recipients: 2 });
const PAID = { "exports.pdf_per_cycle": 25, "exports.csv": true, "share_links.enabled": "10_active" };

beforeEach(() => {
  st.ents = PAID;
  st.schedules = [];
  st.theme = theme;
});
afterEach(cleanup);
function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ReportsSection />
    </QueryClientProvider>,
  );
}

describe("STORY-100 s16: the composer", () => {
  it("STORY-100 s16: the preview wears the saved theme and follows the section selection, beside export and share-link minting", async () => {
    mount();
    const preview = await screen.findByLabelText("Report preview");
    // The theme arrives with its own query: the preview is on the platform colours until it does.
    await waitFor(() => expect(preview).toHaveStyle({ backgroundColor: "rgb(255, 251, 235)", color: "rgb(15, 23, 42)" }));
    expect(within(preview).getByText("Apex default")).toBeInTheDocument();
    expect(within(preview).getByText("Visibility overview")).toBeInTheDocument();
    expect(within(preview).queryByText("Competitors")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: "Visibility overview" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Competitors" }));
    expect(within(preview).queryByText("Visibility overview")).not.toBeInTheDocument();
    expect(await within(preview).findByText("Competitors")).toBeInTheDocument();
    for (const name of [/PDF/, /CSV/, /Share link/]) expect(screen.getByRole("button", { name })).toBeEnabled();
  });
});

describe("STORY-100 s17: a format or a link the plan lacks is disabled and names the plan that unlocks it", () => {
  it("STORY-100 s17: each gated control is present, disabled, and says which plan unlocks it (from the entitlement snapshot)", async () => {
    st.ents = { "exports.pdf_per_cycle": 0, "exports.csv": false, "share_links.enabled": false };
    mount();
    await screen.findByLabelText("Report preview");
    const want = {
      PDF: PLAN_NAME[minPlanFor("exports.pdf_per_cycle", (v) => (typeof v === "number" ? v > 0 : v === "unlimited"))!],
      CSV: PLAN_NAME[minPlanFor("exports.csv", (v) => v === true)!],
      "Share link": PLAN_NAME[minPlanFor("share_links.enabled", (v) => v !== false)!],
    };
    for (const [name, plan] of Object.entries(want)) {
      const button = screen.getAllByRole("button", { name: new RegExp(`^${name}$`) })[0]!;
      expect(button).toBeDisabled();
      const reason = document.getElementById(button.getAttribute("aria-describedby")!)!;
      expect(reason).toHaveTextContent(`Requires the ${plan} plan`);
    }
  });
});

describe("STORY-100 s15: the delivery history", () => {
  const schedule = (deliveries: unknown[]) => ({ id: "s1", label: "Monthly for Acme", project_ids: ["p1"], sections: ["overview"], cadence: "monthly", day: 1, hour: 9, format: "pdf", recipients: ["c@acme.com"], timeframe: "30d", theme_id: null, paused: false, next_run_at: "2026-11-01T09:00:00.000Z", deliveries });
  it("STORY-100 s15: every attempt is listed (not the latest few) with its outcome, and a failed one with its reason", async () => {
    st.schedules = [schedule([delivery(7, "failed", "Recipient mailbox full"), delivery(6, "skipped_cap", "Cap of 25 PDF exports reached; resets 2026-11-01"), delivery(5, "delivered", null), delivery(4, "logged", null), delivery(3, "sending", null), delivery(2, "failed", null), delivery(1, "delivered", null)])];
    mount();
    const list = await screen.findByRole("list", { name: "Delivery history for Monthly for Acme" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(7);
    expect(rows[0]).toHaveTextContent("failed");
    expect(rows[0]).toHaveTextContent("Recipient mailbox full");
    expect(rows[1]).toHaveTextContent("skipped — export cap");
    expect(rows[1]).toHaveTextContent("resets 2026-11-01");
    expect(rows[2]).toHaveTextContent("delivered to 2");
    // A failure with no recorded reason says so; it is never shown as a bare "failed" that reads like a complete answer.
    expect(rows[5]).toHaveTextContent("no reason recorded");
    // The list scrolls and is reachable by keyboard.
    expect(list).toHaveAttribute("tabindex", "0");
  });
  it("STORY-100 s15: a schedule with no attempts yet has no empty history list", async () => {
    st.schedules = [schedule([])];
    mount();
    await screen.findByText("Monthly for Acme");
    expect(screen.queryByRole("list", { name: /Delivery history/ })).not.toBeInTheDocument();
  });
});

describe("report preview wiring (NFR-UI-05)", () => {
  it("a section ticked in the composer (Sources is on by default) whose read comes back with nothing shows its explicit empty state in the preview, not a blank", async () => {
    mount();
    await screen.findByLabelText("Report preview");
    expect(screen.getByRole("checkbox", { name: /Sources/ })).toBeChecked();
    const preview = screen.getByLabelText("Report preview");
    await waitFor(() => expect(preview.querySelector('[data-section="sources"]')).toHaveAttribute("data-section-state", "empty"));
    expect(preview.querySelector('[data-section="sources"]')!.textContent).toMatch(/No data: no domain was cited in this window\. Untick it to leave it out of the export\./);
  });
});

describe("STORY-100 s3: the methodology footer cannot be removed by the section selection or the theme", () => {
  const base = { projectName: "Acme", timeframe: "30d", hideCompetitors: false, gm: undefined, tasks: undefined, sources: undefined, audit: undefined, competitors: [], tz: "UTC" };
  it("STORY-100 s3: with no section selected, with the brand hidden and a hostile theme, the footer is still there", () => {
    render(<ReportPreview {...base} sections={[]} theme={{ ...theme, hide_nominara_brand: true, custom_css: "[role=contentinfo]{display:none}" } as never} footer={footer as never} sc={undefined} />);
    const info = screen.getByRole("contentinfo", { name: "Methodology" });
    expect(info).toHaveTextContent("Data through 2026-10-27");
    expect(info).toHaveTextContent("How this is measured.");
    expect(screen.queryByText(/Measured by Nominara/)).not.toBeInTheDocument();
  });
  it("STORY-100 s3: when the footer cannot be loaded the preview says so out loud rather than showing numbers without it", () => {
    render(<ReportPreview {...base} sections={["overview"]} theme={null} footer={null} sc={scorecards("high") as unknown as Scorecards} />);
    expect(screen.getByRole("contentinfo", { name: "Methodology" })).toHaveTextContent(/unavailable/i);
  });
});

describe("STORY-100 s6: the preview obeys the interface's honesty rules", () => {
  const base = { projectName: "Acme", timeframe: "30d", hideCompetitors: false, theme: null, footer: footer as never, gm: undefined, tasks: undefined, sources: undefined, audit: undefined, competitors: [], tz: "UTC" };
  it("STORY-100 s6: a low-confidence figure says so with its n and that the export carries the note; a high one does not", () => {
    const { rerender } = render(<ReportPreview {...base} sections={["overview", "matrix"]} sc={scorecards("low") as unknown as Scorecards} />);
    expect(screen.getAllByText(REPORT_LOW_CONFIDENCE_COPY)).toHaveLength(2);
    expect(screen.getAllByText(/n = 12/).length).toBeGreaterThan(0);
    rerender(<ReportPreview {...base} sections={["overview", "matrix"]} sc={scorecards("high") as unknown as Scorecards} />);
    expect(screen.queryByText(REPORT_LOW_CONFIDENCE_COPY)).not.toBeInTheDocument();
  });
  it("STORY-100 s6: an absent presence rate is a dash, never 0%", () => {
    render(<ReportPreview {...base} sections={["matrix"]} sc={scorecards("low", null) as unknown as Scorecards} />);
    expect(screen.getByText(/presence —/)).toBeInTheDocument();
    expect(screen.queryByText(/presence 0/)).not.toBeInTheDocument();
  });
});
