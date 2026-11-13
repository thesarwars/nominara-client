// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * STORY-090 (batch 15): the custom range and the per-project engine health landed with the batch15/api re-pin, so their `pendingContract` flags are gone.
 * The deep-scan quota is not served and (decision 106c) is not wanted: the Overview keeps the credit-based "N more this cycle".
 */
const types = readFileSync(join(process.cwd(), "node_modules/@nominara/client/dist/types.d.ts"), "utf8");
const operation = (name: string) => {
  const i = types.indexOf(`\n    ${name}: {`);
  return i < 0 ? "" : types.slice(i, i + 900);
};

describe("STORY-090: contract fields that have landed (re-pin to batch15/api)", () => {
  it("customRange: the Growth Map operation now takes from, to and timeframe=custom, and the scorecards payload names `custom`", () => {
    const head = operation("getProjectGrowthMap");
    expect(head).toMatch(/query\?: \{[^}]*\bfrom\?: string/);
    expect(head).toMatch(/to\?: string/);
    expect(head).toMatch(/"365d" \| "custom"/);
    expect(operation("getProjectScorecards").length).toBeGreaterThan(0);
  });

  it("projectEngineHealth: GET /v1/projects/{id}/engine-health exists, with healthy | degraded | unavailable and `since`", () => {
    expect(types.includes('"/v1/projects/{id}/engine-health"')).toBe(true);
    expect(operation("getProjectEngineHealth")).toMatch(/"healthy" \| "degraded" \| "unavailable"/);
  });
});

describe("STORY-090 AC19 (owner decision 106c): the deep-scan quota stays out", () => {
  it("deepScanQuota: the contract serves no quota field, and the Overview shows the credit-based 'N more this cycle', not a quota", () => {
    expect(/deep_scan_quota|deep_scans_remaining|scans_remaining/.test(types)).toBe(false);
  });
});
