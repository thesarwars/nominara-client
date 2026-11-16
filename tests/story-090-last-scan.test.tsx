import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { VisibilityPanel } from "@/components/overview/VisibilityPanel";
import type { Scorecards } from "@/lib/api/contract";

/**
 * STORY-090 AC18: "The header shows last scan time per engine". The "Last scan" column of the per-engine table carries each
 * engine's OWN last capture (never the latest of the set, never the run time), in the workspace timezone with the UTC instant
 * as the tooltip; an engine never scanned shows a dash, not a made-up time.
 */
afterEach(cleanup);
type Entry = Scorecards["engines"][number];
const entry = (engine_key: string, last_captured_at: string | null): Entry => ({
  engine_key, display_name: null, cadence_runs_per_cycle: 30, visibility_score: 60, visibility_delta: 4, confidence: "high", confidence_half_width: 2, measured_cells: 120,
  metrics: { presence_rate: 0.5, share_of_voice: 0.2, sentiment_score: 60, citation_share: 0.1, rendering_quality: 0.9, cells_total: 120, cells_present: 60, mentions_total: 80, citations_total: 10, citations_owned: 2 },
  metrics_delta: { presence_rate: 0.05, share_of_voice: 0.02, sentiment_score: 3, citation_share: 0.01, rendering_quality: 0.02 },
  last_captured_at, next_run_at: null, data_source: "live",
});
const cards = (engines: Entry[]): Scorecards => ({
  project_id: "p1", timeframe: "30d", window: { from: "2026-09-01", to: "2026-10-01", timezone: "UTC" }, engines, blended: entry("all", null),
  blend: { policy: "all_measured_engines", live_engines: engines.length, demo_engines: 0, mixed_engines: 0 },
});
const lastScanCell = (engine: RegExp) => {
  const row = within(screen.getByRole("table", { name: "Per engine Visibility Score" })).getByText(engine).closest("tr")!;
  // The bar column's header is aria-hidden (not a columnheader role), so index the raw <th>s.
  const col = [...row.closest("table")!.querySelectorAll("thead th")].findIndex((h) => h.textContent === "Last scan");
  expect(col).toBeGreaterThan(-1);
  return within(row).getAllByRole("cell")[col]!;
};

describe("STORY-090 AC18: last scan per engine", () => {
  it("STORY-090 AC18: each engine row shows its own last scan in the workspace timezone, with the UTC instant on hover", () => {
    render(<VisibilityPanel sc={cards([entry("gemini", "2026-10-01T10:00:00Z"), entry("chatgpt", "2026-09-28T23:30:00Z")])} timeZone="America/New_York" promptsHref="/p/x/prompts" />);
    const g = lastScanCell(/gemini/i);
    const c = lastScanCell(/chatgpt/i);
    expect(g.textContent).toBe("Oct 01, 06:00");
    expect(c.textContent).toBe("Sep 28, 19:30");
    expect(g.getAttribute("title")).toContain("2026-10-01");
    expect(c.getAttribute("title")).toContain("2026-09-28");
    expect(g.textContent).not.toBe(c.textContent);
  });

  it("STORY-090 AC18: an engine that has never been captured shows a dash in its row, not the latest scan of another engine", () => {
    render(<VisibilityPanel sc={cards([entry("gemini", "2026-10-01T10:00:00Z"), entry("chatgpt", null)])} timeZone="UTC" promptsHref="/p/x/prompts" />);
    expect(lastScanCell(/chatgpt/i).textContent).toBe("—");
    expect(lastScanCell(/gemini/i).textContent).toBe("Oct 01, 10:00");
  });
});
