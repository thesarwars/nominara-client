import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { afterEach, describe, expect, it } from "vitest";
import { AttributionTotals } from "@/components/attribution/AttributionTotals";
import type { AttributionReport } from "@/lib/api/contract";

/** STORY-116 F1/F2 over the served `report.totals` (contracts/attribution/attribution-report.schema.ts). */
type Totals = NonNullable<AttributionReport["totals"]>;
const fig = (current: number | null, prior: number | null = null, delta: number | null = null, delta_pct: number | null = null) => ({ current, prior, delta, delta_pct });
const totals = (over: Partial<Totals> = {}): Totals => ({
  measured_from: "2026-09-01",
  measured_to: "2026-10-30",
  ai_sessions: fig(400, 320, 80, 0.25),
  conversions: fig(20, 16, 4, 0.25),
  conversion_rate: 0.05,
  conversion_rate_prior: 0.04,
  by_engine: [
    { referrer_class: "chatgpt", sessions: fig(250, 200, 50, 0.25), conversions: fig(12, 10, 2, 0.2) },
    { referrer_class: "perplexity", sessions: fig(150, 120, 30, 0.25), conversions: fig(8, 6, 2, 0.33) },
  ],
  unattributed: { sessions: fig(900, 800, 100, 0.125), conversions: fig(30, 25, 5, 0.2) },
  ...over,
});
const mount = (t: Totals, windowStart = "2026-10-01", days: 7 | 30 | 90 = 30) => render(<AttributionTotals totals={t} windowStart={windowStart} windowDays={days} tz="UTC" />);
afterEach(cleanup);

describe("STORY-116 F1: the AI figures' labels open their definitions from the copy constants", () => {
  it("STORY-116 AC F1: AI sessions, conversions and conversion rate are MetricLabels whose definition is METRIC_COPY's", async () => {
    mount(totals());
    const ai = screen.getByRole("region", { name: /AI-referred/i });
    for (const k of ["attribution_ai_sessions", "attribution_conversions", "attribution_cvr"] as const) {
      await userEvent.click(within(ai).getByRole("button", { name: METRIC_COPY[k].label }));
      expect(await screen.findByText(METRIC_COPY[k].definition)).toBeInTheDocument();
      await userEvent.keyboard("{Escape}");
    }
  });
});

describe("STORY-116 F1: sessions, conversions, conversion rate with deltas, per referrer class", () => {
  it("STORY-116 AC F1: renders AI sessions, conversions and conversion rate with their prior and signed delta", () => {
    mount(totals());
    const ai = screen.getByRole("region", { name: /AI-referred/i });
    expect(within(ai).getByText("400")).toBeInTheDocument();
    expect(within(ai).getByText(/was 320/)).toBeInTheDocument();
    expect(within(ai).getByText(/\+80/)).toBeInTheDocument();
    expect(within(ai).getAllByText(/\+25\.0%/).length).toBeGreaterThanOrEqual(2);
    expect(within(ai).getByText("5.0%")).toBeInTheDocument();
    expect(within(ai).getByText(/was 4\.0%/)).toBeInTheDocument();
  });

  it("STORY-116 AC F1: a per-referrer-class breakdown lists every served class", () => {
    mount(totals());
    const t = screen.getByRole("table", { name: /by AI referrer/i });
    expect(within(t).getByText("chatgpt")).toBeInTheDocument();
    expect(within(t).getByText("perplexity")).toBeInTheDocument();
    expect(within(t).getByText("250")).toBeInTheDocument();
  });

  it("STORY-116 AC F1: every null figure is an em dash, never 0, and no delta is invented", () => {
    mount(totals({ ai_sessions: fig(null), conversions: fig(null), conversion_rate: null, conversion_rate_prior: null, by_engine: [{ referrer_class: "claude", sessions: fig(null), conversions: fig(null) }], unattributed: { sessions: fig(null), conversions: fig(null) } }));
    const ai = screen.getByRole("region", { name: /AI-referred/i });
    expect(within(ai).queryByText("0")).toBeNull();
    expect(within(ai).queryByText(/0\.0%/)).toBeNull();
    expect(within(ai).queryByText(/was/)).toBeNull();
    expect(within(ai).getAllByText("—").length).toBeGreaterThanOrEqual(3);
    const row = within(screen.getByRole("table", { name: /by AI referrer/i })).getByText("claude").closest("tr")!;
    expect(row.textContent).not.toMatch(/\b0\b/);
  });

  it("STORY-116 AC F1: a measured zero stays 0, and a null delta_pct beside a real delta is a dash", () => {
    mount(totals({ ai_sessions: fig(0, 0, 0, null), conversions: fig(0, 0, 0, null), conversion_rate: null }));
    const ai = screen.getByRole("region", { name: /AI-referred/i });
    expect(within(ai).getAllByText("0").length).toBeGreaterThanOrEqual(2);
    expect(within(ai).getAllByText("—").length).toBeGreaterThanOrEqual(1);
  });
});

describe("STORY-116 F2: unattributed is shown beside the AI figures and never summed in", () => {
  it("STORY-116 AC F2: unattributed sits in its own labelled region and no combined total exists", () => {
    mount(totals());
    const un = screen.getByRole("region", { name: /unattributed/i });
    expect(within(un).getByText("900")).toBeInTheDocument();
    expect(within(un).getByText(/not added to the AI figures/i)).toBeInTheDocument();
    expect(screen.queryByText("1,300")).toBeNull();
    expect(screen.queryByText("1300")).toBeNull();
    expect(within(screen.getByRole("region", { name: /AI-referred/i })).queryByText("900")).toBeNull();
  });
});

describe("STORY-116: coverage is stated in words", () => {
  it("STORY-116 AC F1: a beacon that started inside the window says the window is partly covered, and when it began", () => {
    mount(totals({ measured_from: "2026-10-12", ai_sessions: fig(100, null, null, null) }));
    expect(screen.getByText(/only part of this window/i)).toBeInTheDocument();
    expect(screen.getByText(/Oct 12/)).toBeInTheDocument();
  });

  it("STORY-116 AC F1: a beacon whose last event is before the window's end is called stopped, with the date", () => {
    mount(totals({ measured_to: "2026-10-20" }));
    expect(screen.getByText(/stopped/i)).toBeInTheDocument();
    expect(screen.getByText(/Oct 20/)).toBeInTheDocument();
  });

  it("STORY-116 AC F1: a beacon that never received an event says so and shows no coverage claim of a stop", () => {
    mount(totals({ measured_from: null, measured_to: null, ai_sessions: fig(null), conversions: fig(null), conversion_rate: null, by_engine: [], unattributed: { sessions: fig(null), conversions: fig(null) } }));
    expect(screen.getByText(/no visit has been counted yet/i)).toBeInTheDocument();
    expect(screen.queryByText(/stopped/i)).toBeNull();
  });

  it("STORY-116 AC F1: a fully covered, running beacon carries no coverage warning", () => {
    mount(totals({ measured_from: "2026-01-01", measured_to: "2026-10-30" }));
    expect(screen.queryByText(/only part of this window/i)).toBeNull();
    expect(screen.queryByText(/stopped/i)).toBeNull();
  });
});
