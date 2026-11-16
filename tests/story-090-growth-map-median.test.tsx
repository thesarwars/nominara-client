import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * STORY-090 AC13 (the "median line" half): the Growth Map DRAWS the competitor median as its own dotted series, from the
 * payload's baseline points, unbridged, beside the brand (solid) and the competitors (dashed). uPlot draws on a canvas jsdom
 * does not have, so the real GrowthMapChart is rendered against a recording uPlot: what is asserted is the exact series
 * configuration and data handed to the drawing library, which is everything the product decides about the line.
 */
type DrawnSeries = { label?: string; dash?: number[]; spanGaps?: boolean; stroke?: string };
type Built = { opts: { series: DrawnSeries[] }; data: (number | null)[][] };
const built: Built[] = [];
vi.mock("uplot", () => ({
  default: class {
    over = { offsetLeft: 0 };
    constructor(opts: Built["opts"], data: Built["data"]) {
      built.push({ opts, data });
    }
    valToPos() {
      return 0;
    }
    setSize() {}
    destroy() {}
  },
}));
vi.mock("uplot/dist/uPlot.min.css", () => ({}));
import { GROWTH_MAP_VISUAL_FIXTURE } from "@/app/demo-visual/growth-map/fixture";
import { GrowthMapChart } from "@/lib/charts/GrowthMapChart";
import { rampColor } from "@/lib/design/ramp";

beforeEach(() => {
  built.length = 0;
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function drawn(data = GROWTH_MAP_VISUAL_FIXTURE) {
  render(<GrowthMapChart data={data} describedBy="t" timeZone="UTC" />);
  await waitFor(() => expect(built.length).toBe(1));
  return built[0]!;
}

describe("STORY-090 AC13: the competitor median is drawn", () => {
  it("STORY-090 AC13: the median is the one dotted, unbridged series, in the baseline colour, carrying the payload's median points", async () => {
    const { opts, data } = await drawn();
    // series[0] is x; one drawn series per payload series, in payload order.
    const medianIx = GROWTH_MAP_VISUAL_FIXTURE.series.findIndex((s) => s.color_role === "baseline");
    expect(medianIx).toBeGreaterThan(0);
    const s = opts.series[medianIx + 1]!;
    expect(s.label).toBe("Competitor Baseline (median)");
    expect(s.dash).toEqual([2, 3]); // dotted
    expect(s.spanGaps).toBe(false);
    expect(s.stroke).toBe(rampColor(7));
    expect(data[medianIx + 1]).toEqual(GROWTH_MAP_VISUAL_FIXTURE.series[medianIx]!.points.map((p) => p.visibility_score));
    // Exactly one dotted line; the brand is solid and the competitors dashed, so the three read apart in greyscale.
    expect(opts.series.filter((x) => x.dash && x.dash[0] === 2)).toHaveLength(1);
    expect(opts.series[1]!.dash).toBeUndefined();
    expect(opts.series[2]!.dash).toEqual([6, 4]);
    expect(opts.series.length).toBe(GROWTH_MAP_VISUAL_FIXTURE.series.length + 1);
  });

  it("STORY-090 AC13: a median with a gap day is a null in the data and spanGaps stays off, so the line is never bridged", async () => {
    const d = structuredClone(GROWTH_MAP_VISUAL_FIXTURE);
    const med = d.series.find((s) => s.color_role === "baseline")!;
    med.points[4] = { ...med.points[4]!, visibility_score: null };
    const { opts, data } = await drawn(d);
    const ix = d.series.indexOf(med) + 1;
    expect(data[ix]![4]).toBeNull();
    expect(opts.series[ix]!.spanGaps).toBe(false);
  });
});
