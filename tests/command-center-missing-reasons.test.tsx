import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MISSING, ProjectGrid, ProjectTable } from "@/components/command-center/ProjectMatrix";
import type { ProjectSummaryRow } from "@/lib/api/contract";

function project(over: Partial<ProjectSummaryRow> = {}): ProjectSummaryRow {
  return {
    id: "11111111-1111-4111-8111-111111111111", name: "Acme", slug: "acme", root_domain: "acme.com", kind: "brand", status: "active", paused_by_downgrade_at: null, discovery_status: "completed",
    prompts_active: 10, prompts_cap: 50, open_task_count: 0, open_tasks_by_severity: { critical: 0, high: 0, medium: 0, low: 0 }, domain_verified_at: null, created_at: "2026-10-01T00:00:00Z",
    visibility_blended: 40, visibility_delta_30d: 2, rendering_quality: null, rendering_delta_30d: null, source_coverage: null, aux_score_current: null, sentiment_score: 54, sentiment_delta_30d: null,
    sentiment_band: null, confidence: "low", engine_scores: null, sparkline_30d: null, demo_seeded: false, last_scan: null, ...over,
  };
}
const views = {
  grid: (r: ProjectSummaryRow, engines: string[] = []) => render(<ProjectGrid rows={[r]} hrefFor={(x) => `/p/${x.slug}/overview`} tile={<div />} engines={engines} />),
  list: (r: ProjectSummaryRow, engines: string[] = []) => render(<ProjectTable rows={[r]} hrefFor={(x) => `/p/${x.slug}/overview`} engines={engines} />),
} as const;

afterEach(cleanup);

describe("matrix: an empty figure says why instead of a bare dash", () => {
  for (const [name, view] of Object.entries(views)) {
    describe(name, () => {
      it("names the missing producer for AUX, sources, rendering and best/worst, with an explanation on hover", () => {
        view(project());
        expect(screen.getByText(MISSING.aux.label)).toHaveAttribute("title", MISSING.aux.title);
        expect(screen.getByText(MISSING.sources.label)).toHaveAttribute("title", MISSING.sources.title);
        expect(screen.getByText(MISSING.rendering.label)).toHaveAttribute("title", MISSING.rendering.title);
        expect(screen.getAllByText(MISSING.engines.label).length).toBeGreaterThan(0);
        expect(screen.queryByText("—")).toBeNull();
      });
      it("one engine score is still no contrast", () => {
        view(project({ engine_scores: [{ engine_key: "chatgpt", score: 50, delta_30d: null, data_source: null }] }));
        expect(screen.getAllByText(MISSING.engines.label).length).toBeGreaterThan(0);
      });
      it("real values replace every reason, and a zero is a value, not a gap", () => {
        view(project({
          aux_score_current: 0, source_coverage: 62, rendering_quality: 71,
          engine_scores: [{ engine_key: "chatgpt", score: 60, delta_30d: null, data_source: null }, { engine_key: "perplexity", score: 30, delta_30d: null, data_source: null }],
        }));
        for (const k of Object.keys(MISSING) as (keyof typeof MISSING)[]) expect(screen.queryByText(MISSING[k].label)).toBeNull();
        expect(screen.getByText(/62%/)).toBeInTheDocument();
        expect(screen.getByText(/71/)).toBeInTheDocument();
      });
      it("an engine filter that leaves one engine falls back to the reason", () => {
        view(project({ engine_scores: [{ engine_key: "chatgpt", score: 60, delta_30d: null, data_source: null }, { engine_key: "perplexity", score: 30, delta_30d: null, data_source: null }] }), ["chatgpt"]);
        expect(screen.getAllByText(MISSING.engines.label).length).toBeGreaterThan(0);
      });
    });
  }
});
