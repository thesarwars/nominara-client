import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { BlendDisclosure, DataSourceTag } from "@/components/metrics";
import { MatrixCell } from "@/components/prompts/MatrixCell";
import { VisibilityPanel } from "@/components/overview/VisibilityPanel";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL, DEMO_WORKSPACE_ID } from "@/lib/demo/seed";
import type { MatrixCell as Cell, Scorecards } from "@/lib/api/contract";

afterEach(cleanup);

describe("NEW-A-5: data_source vocabulary is live | demo | mixed | null", () => {
  it("demo and mixed are labelled with a glyph and a word; live and null (nothing measured) render no marker", () => {
    const { container, rerender } = render(<DataSourceTag source="demo" />);
    expect(screen.getByText("Demo")).toBeInTheDocument();
    expect(container.querySelector("svg")).not.toBeNull();
    rerender(<DataSourceTag source="mixed" />);
    expect(screen.getByText("Mixed")).toBeInTheDocument();
    for (const s of ["live", null, undefined] as const) {
      rerender(<DataSourceTag source={s} />);
      expect(container).toBeEmptyDOMElement();
    }
  });

  it("the blend names how many demo engines fed it, and says nothing when none did", () => {
    const { container, rerender } = render(<BlendDisclosure blend={{ live_engines: 1, demo_engines: 3, mixed_engines: 0 }} />);
    expect(container).toHaveTextContent("includes demo engines");
    expect(container).toHaveTextContent("3 demo");
    rerender(<BlendDisclosure blend={{ live_engines: 4, demo_engines: 0, mixed_engines: 0 }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("a demo matrix cell announces itself to a screen reader; an unmeasured cell has no source", () => {
    const base: Cell = { engine_key: "perplexity", result_id: "r1", status: "parsed", error_code: null, captured_at: "2026-10-01T10:00:00Z", last_success_at: null, cache_layer: "live", brand_present: true, brand_rank_position: 2, sov: 0.3, sentiment_label: "positive", cache_age_ms: 0, data_source: "demo" };
    const { rerender } = render(<MatrixCell cell={base} timeZone="UTC" onOpen={() => undefined} />);
    expect(screen.getByRole("button")).toHaveAccessibleName(/Demo data/);
    rerender(<MatrixCell cell={{ ...base, data_source: "live" }} timeZone="UTC" onOpen={() => undefined} />);
    expect(screen.getByRole("button").getAttribute("aria-label")).not.toMatch(/Demo|Mixed/);
  });

  it("the Visibility panel marks each demo engine and the blend, beside the numbers", () => {
    const entry = (engine_key: string, data_source: "live" | "demo" | "mixed" | null): Scorecards["engines"][number] => ({
      engine_key, display_name: null, cadence_runs_per_cycle: 28, visibility_score: 60, visibility_delta: null, confidence: "high", confidence_half_width: 2, measured_cells: 120,
      metrics: { presence_rate: 0.5, share_of_voice: 0.2, sentiment_score: 60, citation_share: 0.1, rendering_quality: null, cells_total: 120, cells_present: 60, mentions_total: 80, citations_total: 10, citations_owned: 2 },
      metrics_delta: { presence_rate: null, share_of_voice: null, sentiment_score: null, citation_share: null, rendering_quality: null },
      last_captured_at: "2026-10-01T10:00:00Z", next_run_at: null, data_source,
    });
    const sc: Scorecards = {
      project_id: "p", timeframe: "30d", window: { from: "2026-09-01", to: "2026-10-01", timezone: "UTC" },
      engines: [entry("gemini", "live"), entry("chatgpt", "demo")], blended: { ...entry("all", "mixed") },
      blend: { policy: "all_measured_engines", live_engines: 1, demo_engines: 1, mixed_engines: 0 },
    };
    const { container } = render(<VisibilityPanel sc={sc} timeZone="UTC" promptsHref="/p/x/prompts" />);
    expect(container.querySelectorAll('[data-data-source="demo"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-data-source="mixed"]')).toHaveLength(1);
    expect(container.querySelector("[data-blend-disclosure]")).not.toBeNull();
  });

  it("the demo backend marks measured figures demo and unmeasured ones null (never zero, never 'demo')", async () => {
    const login = await demoFetch(new Request("http://demo.nominara.internal/v1/auth/otp/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: DEMO_EMAIL, code: "12345678" }) }));
    const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
    const get = async (path: string) => (await (await demoFetch(new Request(`http://demo.nominara.internal${path}`, { headers: { cookie } }))).json()).data;
    const summary = await get(`/v1/workspaces/${DEMO_WORKSPACE_ID}/summary`);
    expect(summary.engines.every((e: { data_source: string }) => e.data_source === "demo")).toBe(true);
    const measured = summary.projects.find((p: { engine_scores: unknown }) => p.engine_scores !== null);
    const sc = await get(`/v1/projects/${measured.id}/scorecards`);
    expect(sc.blend.demo_engines).toBeGreaterThan(0);
    expect(sc.engines.every((e: { data_source: string | null; measured_cells: number }) => (e.measured_cells > 0 ? e.data_source === "demo" : e.data_source === null))).toBe(true);
    const empty = summary.projects.find((p: { engine_scores: unknown }) => p.engine_scores === null);
    if (empty) {
      const esc = await get(`/v1/projects/${empty.id}/scorecards`);
      expect(esc.blended.data_source).toBeNull();
      expect(esc.blend).toEqual({ policy: "all_measured_engines", live_engines: 0, demo_engines: 0, mixed_engines: 0 });
    }
  });
});
