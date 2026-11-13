import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { milestonePinIndexes } from "@/lib/charts/growth-map-marks";
import { Sparkline } from "@/components/metrics/Sparkline";

afterEach(cleanup);
const days = ["2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04"].map((d) => ({ d }));
const M = (id: string, at: string, title = id) => ({ milestone_id: id, occurred_at: at, title });

describe("STORY-099 s9: milestones are pins on the trend chart", () => {
  it("STORY-099 s9: a milestone pins to the point of the workspace-local day it happened on", () => {
    // 02:00 UTC on the 3rd is still the 2nd in New York.
    const pins = milestonePinIndexes(days, [M("a", "2026-10-03T02:00:00Z"), M("b", "2026-10-04T12:00:00Z")], "day", "America/New_York");
    expect(pins.map((p) => [p.id, p.index])).toEqual([["a", 1], ["b", 3]]);
  });
  it("STORY-099 s9: a milestone outside the window has no pin (it stays in the dated list)", () => {
    expect(milestonePinIndexes(days, [M("old", "2026-09-01T00:00:00Z")], "day", "UTC")).toEqual([]);
  });
  it("STORY-099 s9: the chart's table equivalent names the milestone on its day, so a keyboard reader gets the pin too", () => {
    render(<Sparkline values={[40, null, 42, 44]} label="Visibility Score" pins={[{ index: 2, label: "Schema fixed" }]} />);
    const table = document.querySelector("table[hidden]") as HTMLElement;
    const rows = within(table).getAllByRole("row", { hidden: true });
    expect(rows[3]!.textContent).toContain("Schema fixed");
    expect(rows[1]!.textContent).not.toContain("Schema fixed");
    expect(screen.getByRole("img", { name: /Visibility Score/ }).getAttribute("aria-label")).toMatch(/1 milestone/);
  });
});
