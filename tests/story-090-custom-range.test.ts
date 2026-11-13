// @vitest-environment node
import { describe, expect, it } from "vitest";
import { rangeBounds, validateRange } from "@/lib/filters/custom-range";
import { DEFAULT_FILTERS, filtersToQuery, parseFilters } from "@/lib/stores/useFilterStore";

/**
 * STORY-090 AC9 / FR-OVW-03 (scenario 7): a custom range is bounded by plan retention, with out-of-range dates disabled and explained, never silently clamped.
 * The rule is pure and lives in one place; the picker and the filter bar only render what it says.
 */
describe("STORY-090 AC9: the custom range bounds", () => {
  it("scenario 7: the earliest date is today minus the plan's rollup retention, the latest is today", () => {
    expect(rangeBounds(395, "2026-10-27")).toEqual({ earliest: "2025-09-27", latest: "2026-10-27", retentionDays: 395 });
  });

  it("scenario 7: an unlimited plan has no earliest date, and an unknown retention is unknown, not assumed", () => {
    expect(rangeBounds("unlimited", "2026-10-27")).toEqual({ earliest: null, latest: "2026-10-27", retentionDays: "unlimited" });
    expect(rangeBounds(null, "2026-10-27")).toEqual({ earliest: null, latest: "2026-10-27", retentionDays: null });
  });

  it("scenario 7: a range inside the bounds has no problem", () => {
    expect(validateRange({ from: "2026-09-01", to: "2026-10-01" }, rangeBounds(395, "2026-10-27"))).toEqual([]);
  });

  it("scenario 7: a start before the retention window is a named problem on `from`, with the earliest allowed date; it is reported, never clamped", () => {
    const r = { from: "2024-01-01", to: "2026-10-01" };
    const problems = validateRange(r, rangeBounds(395, "2026-10-27"));
    expect(problems).toEqual([{ field: "from", code: "before_retention", message: "Your plan keeps 395 days of history, so the earliest date is 2025-09-27." }]);
    expect(r).toEqual({ from: "2024-01-01", to: "2026-10-01" });
  });

  it("scenario 7: an end in the future, an inverted range, a missing date and a malformed date each have their own problem", () => {
    const b = rangeBounds(395, "2026-10-27");
    expect(validateRange({ from: "2026-10-01", to: "2026-11-01" }, b).map((p) => [p.field, p.code])).toEqual([["to", "in_future"]]);
    expect(validateRange({ from: "2026-10-10", to: "2026-10-01" }, b).map((p) => [p.field, p.code])).toEqual([["range", "inverted"]]);
    expect(validateRange({ from: "", to: "2026-10-01" }, b).map((p) => [p.field, p.code])).toEqual([["from", "missing"]]);
    expect(validateRange({ from: "2026-13-45", to: "2026-10-01" }, b).map((p) => [p.field, p.code])).toEqual([["from", "invalid"]]);
  });

  it("scenario 7: with the retention unknown no range is accepted, and the reason says so (a limit that is not known cannot be enforced, so it is not guessed)", () => {
    expect(validateRange({ from: "2026-09-01", to: "2026-10-01" }, rangeBounds(null, "2026-10-27")).map((p) => p.code)).toEqual(["retention_unknown"]);
  });
});

describe("STORY-090 AC9: the range travels in the address", () => {
  it("scenario 7 + State AC2: tf=custom with from and to round-trips through the URL, so a copied link opens the same view", () => {
    const q = filtersToQuery({ ...DEFAULT_FILTERS, timeframe: "custom", from: "2026-09-01", to: "2026-10-01" });
    expect(q.toString()).toBe("tf=custom&from=2026-09-01&to=2026-10-01");
    expect(parseFilters(q)).toEqual({ timeframe: "custom", from: "2026-09-01", to: "2026-10-01" });
  });

  it("State AC2: a preset timeframe carries no dates, even if the store still remembers some", () => {
    expect(filtersToQuery({ ...DEFAULT_FILTERS, timeframe: "30d", from: "2026-09-01", to: "2026-10-01" }).toString()).toBe("tf=30d");
  });

  it("State AC2: a malformed date in the address is ignored rather than trusted", () => {
    expect(parseFilters(new URLSearchParams("tf=custom&from=yesterday&to=2026-10-01"))).toEqual({ timeframe: "custom", to: "2026-10-01" });
  });
});
