import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReportPreview } from "@/components/reports/ReportPreview";
import type { ReportSection, Scorecards } from "@/lib/api/contract";

// Follow-up to STORY-100 (preview) / NFR-UI-05: a section that is SELECTED but has no data must say so. It used to render nothing at all (or a heading over an
// empty list), which reads as "this section is fine and empty" and is indistinguishable from a section that failed to load or is still loading.
afterEach(cleanup);

const footer = { data_through: "2026-10-27", engines: ["chatgpt"], engine_data_sources: [{ engine_key: "chatgpt", data_source: "live" }], timeframe: "30d", sample_size: 12, live_capture_ratio: 0.5, scoring_version: "v3", caveats: [] };
const base = { projectName: "Acme", timeframe: "30d", hideCompetitors: false, theme: null, footer: footer as never, sc: undefined, gm: undefined, tasks: undefined, sources: undefined, audit: undefined, competitors: [], tz: "UTC" };
const empty = (s: ReportSection) => document.querySelector(`[data-section-state="empty"][data-section="${s}"]`);

describe("report preview: a selected section with no data says so", () => {
  const cases: [ReportSection, string][] = [
    ["overview", "Visibility overview"],
    ["growth_map", "Growth Map"],
    ["matrix", "Prompt matrix"],
    ["sources", "Sources"],
    ["tasks", "Action plan"],
    ["aux", "AUX health"],
  ];
  for (const [section, label] of cases) {
    it(`NFR-UI-05: ${section} selected with no data renders its heading and an explicit empty state, not nothing`, () => {
      render(<ReportPreview {...base} sections={[section]} />);
      expect(screen.getByRole("heading", { level: 3, name: label })).toBeTruthy();
      const el = empty(section)!;
      expect(el).toBeTruthy();
      expect(el.textContent).toMatch(/No data/i);
      // Absence is not zero: the empty state shows no figure of its own.
      expect(el.textContent).not.toMatch(/\b0\b/);
      // The next action is stated: the section is a checkbox the operator owns.
      expect(el.textContent).toMatch(/Untick it to leave it out/);
    });
  }

  it("NFR-UI-05: sources with a settled but empty list, and a task list with nothing open, are empty states too (not a heading over an empty list)", () => {
    render(<ReportPreview {...base} sections={["sources", "tasks"]} sources={{ domains: [] } as never} tasks={[{ task_id: "t", title: "Done thing", status: "done" }] as never} />);
    expect(empty("sources")).toBeTruthy();
    expect(empty("tasks")).toBeTruthy();
    expect(document.querySelectorAll("ul")).toHaveLength(0);
  });

  it("NFR-UI-05: loading is a skeleton, and a failed read is an error with a retry, neither is called 'no data'", () => {
    const retry = vi.fn();
    render(<ReportPreview {...base} sections={["growth_map", "sources"]} load={{ growth_map: "loading", sources: { failed: retry } }} />);
    expect(empty("growth_map")).toBeNull();
    expect(empty("sources")).toBeNull();
    expect(document.querySelector('[data-section="growth_map"][data-section-state="loading"]')).toBeTruthy();
    const err = document.querySelector('[data-section="sources"][data-section-state="error"]')!;
    expect(err.textContent).toMatch(/could not be loaded/i);
    fireEvent.click(err.querySelector("button")!);
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("NFR-UI-05: a section that has data renders it with no empty state", () => {
    const sc = { blended: { visibility_score: 41, visibility_delta: 3, confidence: "high", measured_cells: 40, metrics: { presence_rate: 0.4, cells_total: 40 } }, engines: [{ engine_key: "chatgpt", display_name: "ChatGPT", visibility_score: 41 }] } as unknown as Scorecards;
    render(<ReportPreview {...base} sections={["overview", "matrix"]} sc={sc} />);
    expect(document.querySelector('[data-section-state="empty"]')).toBeNull();
  });

  it("NFR-UI-05: a section with no preview at all (attribution) says that, rather than rendering nothing", () => {
    render(<ReportPreview {...base} sections={["attribution"]} />);
    expect(screen.getByRole("heading", { level: 3, name: "Attribution" })).toBeTruthy();
    expect(document.querySelector('[data-section="attribution"]')!.textContent).toMatch(/not previewed/i);
  });
});
