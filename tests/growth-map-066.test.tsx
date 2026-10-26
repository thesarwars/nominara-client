import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GrowthMap, Milestone } from "@/lib/api/contract";

/**
 * STORY-066 (client half): the Growth Map consumes the regenerated series contract — six timeframes with the
 * server's auto-selected granularity, the three configuration kinds as distinct LOW-EMPHASIS markers (AC9), and the
 * cadence-change (AC5) and scoring-version (AC12) annotations shown so neither reads as a trend break.
 */

type Call = { method: string; path: string; init?: { params?: { path?: Record<string, string>; query?: Record<string, string> } } };
const calls: Call[] = [];
vi.mock("@/lib/api/transport", async (orig) => {
  const real = await orig<typeof import("@/lib/api/transport")>();
  const rec = (method: string) => async (path: string, init?: Call["init"]) => {
    calls.push({ method, path, init });
    return { data: { data: null }, response: new Response(null, { status: 200 }) };
  };
  return { ...real, client: async () => ({ GET: rec("GET"), POST: rec("POST"), PUT: rec("PUT"), PATCH: rec("PATCH"), DELETE: rec("DELETE") }) };
});
// uPlot draws on a canvas jsdom does not have; the chart's own logic is covered by the pure functions below and by
// the screenshot baseline in e2e/growth-map-visual.spec.ts.
vi.mock("@/lib/charts/GrowthMapChart", () => ({ GrowthMapChart: () => <div data-testid="chart" /> }));

import { getGrowthMap } from "@/lib/api/analytics";
import { GROWTH_MAP_TIMEFRAMES } from "@/lib/api/contract";
import { CONFIG_MILESTONE_KINDS, gapBand, milestoneMark, pinSeconds, pointLabel, pointSeconds } from "@/lib/charts/growth-map-marks";
import { GROWTH_MAP_COPY } from "@/lib/copy/metrics";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MilestonePin } from "@/lib/charts/MilestonePin";
import { GrowthMapPanel } from "@/components/overview/GrowthMapPanel";

beforeEach(() => {
  calls.length = 0;
});
afterEach(cleanup);

const milestone = (kind: string, over: Partial<Milestone> = {}): Milestone => ({
  milestone_id: `m-${kind}`,
  occurred_at: "2026-10-20T09:00:00Z",
  kind,
  title: `${kind} title`,
  detail: null,
  severity: "info",
  source: null,
  affected_engines: [],
  measured_impact: null,
  visible_in_portal: true,
  ...over,
});

const gm = (over: Partial<GrowthMap> = {}): GrowthMap => ({
  granularity: "day",
  timeframe: { from: "2026-10-20", to: "2026-10-22", timezone: "UTC" },
  series: [
    {
      series_id: "brand",
      label: "Acme",
      entity_type: "brand",
      color_role: "primary",
      points: [
        { d: "2026-10-20", visibility_score: 50, sov: 0.2, cells: 10, live_ratio: 1 },
        { d: "2026-10-21", visibility_score: null, sov: null, cells: 0, live_ratio: null },
        { d: "2026-10-22", visibility_score: 52, sov: 0.2, cells: 10, live_ratio: 1 },
      ],
      data_source: "live",
    },
  ],
  engines: [],
  milestones: [],
  annotations: {
    data_gaps: [{ from: "2026-10-21", to: "2026-10-21", reason: "no_capture", engines: [] }],
    cadence_changes: [{ at: "2026-10-21", from: "weekly", to: "daily" }],
    scoring_version_changes: [{ at: "2026-10-22", from: "v0", to: "v1" }],
  },
  summary: { visibility_start: 50, visibility_end: 52, visibility_delta: 2, best_engine: null, worst_engine: null, competitor_gap_start: null, competitor_gap_end: null },
  point_count: 3,
  ...over,
});

const panel = (data: GrowthMap, onTimeframe = vi.fn(), timeframe: (typeof GROWTH_MAP_TIMEFRAMES)[number] = "30d") =>
  render(
    <GrowthMapPanel
      gm={data}
      loading={false}
      error={null}
      onRetry={() => undefined}
      timeZone="UTC"
      canExport={false}
      exportPlan={null}
      footer={null}
      fileName="x.csv"
      timeframe={timeframe}
      onTimeframe={onTimeframe}
    />,
  );

describe("STORY-066 AC1/AC2 · the request", () => {
  it("serves the contract's six timeframes, in order", () => {
    expect(GROWTH_MAP_TIMEFRAMES).toEqual(["24h", "7d", "30d", "90d", "180d", "365d"]);
  });

  it("never sends a granularity: the server auto-selects it, and a mismatched one is a 400", async () => {
    await getGrowthMap("p1", { timeframe: "24h", engines: "" });
    await getGrowthMap("p1", { timeframe: "365d", engines: "gemini" });
    expect(calls.map((c) => c.init!.params!.query)).toEqual([
      // `params` drops an empty value (lib/api/transport.ts), so an unfiltered request carries no `engines` at all.
      { timeframe: "24h", entities: "brand,competitors" },
      { timeframe: "365d", engines: "gemini", entities: "brand,competitors" },
    ]);
  });
});

describe("STORY-066 scenario 5 · gaps stay gaps at every granularity", () => {
  it("places an hour at its instant and a day or a week at its first midnight UTC", () => {
    expect(pointSeconds("2026-10-26T13:00:00Z", "hour")).toBe(Date.parse("2026-10-26T13:00:00Z") / 1000);
    expect(pointSeconds("2026-10-26", "day")).toBe(Date.parse("2026-10-26T00:00:00Z") / 1000);
    expect(pointSeconds("2026-10-19", "week")).toBe(Date.parse("2026-10-19T00:00:00Z") / 1000);
  });

  it("shades a gap across exactly the buckets it covers", () => {
    const day = Date.parse("2026-10-21T00:00:00Z") / 1000;
    expect(gapBand({ from: "2026-10-21", to: "2026-10-21" }, "day")).toEqual([day - 43_200, day + 43_200]);
    const hour = Date.parse("2026-10-26T13:00:00Z") / 1000;
    expect(gapBand({ from: "2026-10-26T13:00:00Z", to: "2026-10-26T13:00:00Z" }, "hour")).toEqual([hour - 1_800, hour + 1_800]);
    // A weekly gap runs from its first bucket's first day to the end of its last day.
    expect(gapBand({ from: "2026-10-07", to: "2026-10-13" }, "week")).toEqual([Date.parse("2026-10-07T00:00:00Z") / 1000, Date.parse("2026-10-14T00:00:00Z") / 1000]);
  });
});

describe("STORY-066 AC9 · the three configuration kinds are distinct low-emphasis markers", () => {
  it("names exactly the three kinds", () => {
    expect([...CONFIG_MILESTONE_KINDS].sort()).toEqual(["competitor_added", "engine_model_change", "prompt_set_change"]);
  });

  it("marks a configuration pin low-emphasis and every other kind normal", () => {
    for (const kind of CONFIG_MILESTONE_KINDS) expect(milestoneMark(milestone(kind)).emphasis, kind).toBe("low");
    for (const kind of ["task_completed", "aux_status_change", "schema_fixed", "source_seeded", "annotation"]) expect(milestoneMark(milestone(kind)).emphasis, kind).toBe("normal");
  });

  it("renders a configuration pin with its own label and emphasis, distinct from a work pin", () => {
    render(
      <div>
        <MilestonePin m={milestone("engine_model_change", { severity: "warning", title: "Gemini model fingerprint changed" })} left={10} timeZone="UTC" open={false} onToggle={() => undefined} />
        <MilestonePin m={milestone("task_completed", { severity: "positive", title: "Schema applied" })} left={20} timeZone="UTC" open={false} onToggle={() => undefined} />
      </div>,
    );
    const config = screen.getByRole("button", { name: "Configuration change: Gemini model fingerprint changed" });
    const work = screen.getByRole("button", { name: "Milestone: Schema applied" });
    expect(config.dataset.emphasis).toBe("low");
    expect(work.dataset.emphasis).toBe("normal");
    expect(config.className).not.toBe(work.className);
  });

  it("an open pin with a computed impact shows the caveat (scenario 12)", () => {
    const impact = { visibility_before: 60, visibility_after_14d: 64, delta: 4, window_days: 14, confidence: "medium" as const, method: "pre_post_mean_diff", caveat: "Observational; concurrent changes are not controlled for." };
    render(<MilestonePin m={milestone("task_completed", { measured_impact: impact })} left={0} timeZone="UTC" open onToggle={() => undefined} />);
    expect(screen.getByRole("dialog").textContent).toContain("Observational; concurrent changes are not controlled for.");
  });
});

describe("STORY-066 review round 1 · the chart's labels say the bucket's own date, and an hourly pin says its hour", () => {
  it("labels a day or a week by its own date in every timezone — a workspace west of UTC never sees the previous day", () => {
    for (const tz of ["UTC", "America/Los_Angeles", "Pacific/Honolulu", "Asia/Tokyo"]) {
      expect(pointLabel("2026-10-20", "day", tz), tz).toBe("Oct 20");
      expect(pointLabel("2026-10-14", "week", tz), tz).toBe("Oct 14");
    }
  });

  it("labels an hour by its instant in the workspace timezone, with the time", () => {
    expect(pointLabel("2026-10-20T09:00:00Z", "hour", "UTC")).toBe("Oct 20, 09:00");
    expect(pointLabel("2026-10-20T09:00:00Z", "hour", "Asia/Tokyo")).toBe("Oct 20, 18:00");
  });

  it("an open pin on the 24h chart shows the hour it happened; on a day chart, its date only", () => {
    const m = milestone("task_completed", { occurred_at: "2026-10-20T09:00:00Z" });
    render(<MilestonePin m={m} left={0} timeZone="UTC" granularity="hour" open onToggle={() => undefined} />);
    expect(screen.getByRole("dialog").textContent).toContain("Oct 20, 09:00");
    cleanup();
    render(<MilestonePin m={m} left={0} timeZone="UTC" granularity="day" open onToggle={() => undefined} />);
    expect(screen.getByRole("dialog").textContent).toContain("Oct 20");
    expect(screen.getByRole("dialog").textContent).not.toContain("09:00");
  });
});

describe("STORY-066 AC5/AC12 · the annotation layers and the timeframe switch", () => {
  it("announces a cadence change and a scoring-version boundary beside the chart", () => {
    panel(gm());
    const notes = screen.getAllByRole("note").map((n) => n.textContent ?? "");
    expect(notes.some((n) => /cadence/i.test(n) && n.includes("weekly") && n.includes("daily"))).toBe(true);
    expect(notes.some((n) => /scoring version/i.test(n) && n.includes("v0") && n.includes("v1"))).toBe(true);
  });

  it("offers the six timeframes and asks for the one picked", () => {
    const onTimeframe = vi.fn();
    panel(gm(), onTimeframe, "30d");
    const group = screen.getByRole("group", { name: "Growth Map timeframe" });
    const buttons = [...group.querySelectorAll("button")];
    expect(buttons.map((b) => b.textContent)).toEqual(["24h", "7d", "30d", "90d", "180d", "365d"]);
    expect(buttons.find((b) => b.textContent === "30d")!.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(buttons.find((b) => b.textContent === "24h")!);
    expect(onTimeframe).toHaveBeenCalledWith("24h");
  });

  it("labels the table by the payload's granularity", () => {
    panel(gm({ granularity: "week" }));
    fireEvent.click(screen.getByRole("button", { name: /Table/ }));
    expect(screen.getByText("Growth Map values by week")).toBeTruthy();
  });
});

describe("STORY-066 review round 3 · a pin sits on the point of the workspace-local day (or week) it happened in", () => {
  const day = (d: string) => Date.parse(`${d}T00:00:00Z`) / 1000;

  it("a pin at 20:00 local in a zone west of UTC sits on its own local day, not the next one (AC9, scenario 10)", () => {
    // 2026-10-20 20:00 America/Los_Angeles (PDT, UTC-7) is 2026-10-21T03:00Z: the raw instant is half a day past Oct 21's point.
    expect(pinSeconds("2026-10-21T03:00:00Z", "day", "America/Los_Angeles", [])).toBe(day("2026-10-20"));
    // 08:00 New York (EDT) is 12:00Z — exactly the Oct 20 point, not half way to Oct 21.
    expect(pinSeconds("2026-10-20T12:00:00Z", "day", "America/New_York", [])).toBe(day("2026-10-20"));
    // East of UTC the local date can be the day after the UTC date.
    expect(pinSeconds("2026-10-20T20:00:00Z", "day", "Asia/Tokyo", [])).toBe(day("2026-10-21"));
  });

  it("a pin from today lands on the window's last point, inside the plot, not past its right edge", () => {
    const to = "2026-10-26";
    const x = pinSeconds("2026-10-26T15:30:00Z", "day", "UTC", []);
    expect(x).toBe(day(to));
    expect(x).toBeLessThanOrEqual(pointSeconds(to, "day"));
  });

  it("at week granularity a pin sits on the first day of the bucket holding its local date", () => {
    const buckets = ["2026-10-07", "2026-10-14", "2026-10-21"];
    expect(pinSeconds("2026-10-19T03:00:00Z", "week", "America/Los_Angeles", buckets)).toBe(day("2026-10-14"));
    expect(pinSeconds("2026-10-21T03:00:00Z", "week", "America/Los_Angeles", buckets)).toBe(day("2026-10-14"));
    expect(pinSeconds("2026-10-21T08:00:00Z", "week", "America/Los_Angeles", buckets)).toBe(day("2026-10-21"));
  });

  it("an hourly pin keeps its instant", () => {
    expect(pinSeconds("2026-10-20T09:17:00Z", "hour", "America/Los_Angeles", [])).toBe(Date.parse("2026-10-20T09:17:00Z") / 1000);
  });

  it("the chart places pins through pinSeconds, never the raw instant", () => {
    const src = readFileSync(join(__dirname, "..", "lib/charts/GrowthMapChart.tsx"), "utf8");
    expect(src).not.toMatch(/Date\.parse\(m\.occurred_at\)/);
    expect(src).toMatch(/pinSeconds\(/);
  });
});

describe("STORY-066 review round 3 · the cadence and scoring-version notes are copy constants under the NFR-ANL-05 guard", () => {
  it("the notes come from GROWTH_MAP_COPY, and the panel holds no inline note template", () => {
    expect(GROWTH_MAP_COPY.cadenceChange("weekly", "daily", "Oct 20")).toBe(
      "Capture cadence changed from weekly to daily on Oct 20. More or fewer points from here is a change in how often we measure, not a trend.",
    );
    expect(GROWTH_MAP_COPY.scoringVersionChange("v0", "v1", "Oct 20")).toBe(
      "Scoring version changed from v0 to v1 on Oct 20. Values either side of the line were scored by different versions.",
    );
    const panelSrc = readFileSync(join(__dirname, "..", "components/overview/GrowthMapPanel.tsx"), "utf8");
    expect(panelSrc).not.toContain("Capture cadence changed");
    expect(panelSrc).not.toContain("Scoring version changed");
  });
});
