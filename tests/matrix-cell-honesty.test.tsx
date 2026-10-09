import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MatrixCell } from "@/components/prompts/MatrixCell";
import type { MatrixCell as Cell } from "@/lib/api/contract";

/**
 * NEW-A-15 acceptance 2 (honesty rules, ui-ux §12): "pending", "failed" and "not mentioned" are
 * three different facts, and an absent figure is never drawn as zero. Cell statuses are the served
 * ones (contracts/tracking/matrix-response.schema.ts): `skipped` means a cache layer ANSWERED.
 */
afterEach(cleanup);
const base: Cell = {
  engine_key: "gemini", result_id: "r1", status: "parsed", error_code: null, captured_at: "2026-10-08T10:00:00Z", last_success_at: null, cache_layer: "live",
  brand_present: true, brand_rank_position: 2, sov: 0.4, sentiment_label: "neutral", cache_age_ms: null, data_source: "live",
};
const show = (over: Partial<Cell>) => render(<MatrixCell cell={{ ...base, ...over }} timeZone="UTC" onOpen={() => undefined} />);

describe("NEW-A-15: matrix cell honesty", () => {
  it("NEW-A-15: a measured cell shows rank and share of voice", () => {
    show({});
    expect(screen.getByRole("button", { name: /Rank 2, share of voice 40%/ })).toBeTruthy();
  });

  it("NEW-A-15: a cell answered from a cache layer (status skipped) is an answer, not a failure", () => {
    show({ status: "skipped", cache_layer: "l1", cache_age_ms: 7_200_000 });
    expect(screen.getByRole("button", { name: /Rank 2.*cached 2h/ })).toBeTruthy();
    expect(screen.queryByText(/capture failed/i)).toBeNull();
  });

  it("NEW-A-15: pending, failed and not-mentioned are three distinct readings", () => {
    const pending = show({ status: "pending", result_id: null, brand_present: null, brand_rank_position: null, sov: null, sentiment_label: null, data_source: null });
    expect(pending.container.textContent).toMatch(/…/);
    expect(pending.container.querySelector("button")).toBeNull();
    cleanup();
    const failed = show({ status: "failed", error_code: "engine_unavailable", result_id: null, brand_present: null, brand_rank_position: null, sov: null, sentiment_label: null, data_source: null });
    expect(failed.container.textContent).toMatch(/capture failed/);
    cleanup();
    show({ brand_present: false, brand_rank_position: null, sov: 0, sentiment_label: "absent" });
    expect(screen.getByRole("button", { name: /Not mentioned/ })).toBeTruthy();
  });

  it("NEW-A-15: a parsed cell whose brand_present is null is 'not measured', never 'not mentioned'", () => {
    show({ brand_present: null, brand_rank_position: null, sov: null, sentiment_label: null });
    expect(screen.queryByRole("button", { name: /Not mentioned/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Not measured/ })).toBeTruthy();
  });

  it("NEW-A-15: an absent share of voice is a dash, never 0%", () => {
    const { container } = show({ sov: null });
    expect(container.textContent).not.toMatch(/0%/);
    expect(screen.getByRole("button", { name: /share of voice not measured/ })).toBeTruthy();
  });
});
