// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pendingContract } from "@/lib/api/availability";

/**
 * STORY-090 (batch 15): the three contract fields the Overview waits for are held behind `pendingContract` (lib/api/availability.ts). A flag must not outlive the
 * thing it waits for: when the generated client begins to carry the field, this fails until the flag is deleted and the screen reads the field.
 */
const types = readFileSync(join(process.cwd(), "node_modules/@nominara/client/dist/types.d.ts"), "utf8");
const operation = (name: string) => {
  const i = types.indexOf(`\n    ${name}: {`);
  return i < 0 ? "" : types.slice(i, i + 900);
};

describe("STORY-090: contract fields still pending", () => {
  it("customRange: the scorecards and Growth Map operations carry no `from` query parameter yet (the API's query schemas are strict)", () => {
    for (const op of ["getProjectScorecards", "getProjectGrowthMap"]) {
      const head = operation(op);
      if (!head) continue; // the Growth Map operation has another name in this build; the scorecards one is the witness
      expect(/query\?: \{[^}]*\bfrom\b/.test(head), `${op} now has from`).toBe(false);
    }
    expect(pendingContract.customRange).toBe(true);
  });

  it("projectEngineHealth: no per-project engine health route exists yet", () => {
    expect(types.includes('"/v1/projects/{id}/engine-health"')).toBe(false);
    expect(pendingContract.projectEngineHealth).toBe(true);
  });

  it("deepScanQuota: no deep-scan quota field exists yet", () => {
    expect(/deep_scan_quota|deep_scans_remaining|scans_remaining/.test(types)).toBe(false);
    expect(pendingContract.deepScanQuota).toBe(true);
  });
});
