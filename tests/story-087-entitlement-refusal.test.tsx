import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Refusal } from "@/components/tools/shared";
import { activationFailure } from "@/components/prompts/activation";
import { ApiError, problemMessage } from "@/lib/api/errors";
import type { Problem } from "@/lib/api/contract";
import { entitlementRefusal } from "@/lib/plans/refusal";
import { PLAN_NAME, resolveEntitlements } from "@/lib/plans/snapshot";

/**
 * STORY-087 AC25 (client side): "An entitlement gate is never hidden and never a generic error after the click."
 * BEFORE the click the gate is a disabled control naming the plan (EntitlementGate and the tile/tab/checkbox variants).
 * AFTER it (a race, a plan change in another tab) the API answers 403 feature_not_in_plan or entitlement_exceeded; whatever
 * screen made the call must say which plan unlocks it, never the server's bare sentence and never a generic failure.
 * The refusal sentence lives in ONE place (lib/plans/refusal.ts, reached through problemMessage), so a screen cannot forget it.
 */
const ROOT = join(__dirname, "..");
const problem = (code: string, message: string, details?: Record<string, unknown>): Problem => ({ code, message, details, request_id: "r" }) as unknown as Problem;
afterEach(cleanup);

describe("STORY-087 AC25: a refusal after the click names the plan", () => {
  it("STORY-087 AC25: feature_not_in_plan names details.min_plan, and falls back to the snapshot's lowest plan for details.key", () => {
    expect(entitlementRefusal(problem("feature_not_in_plan", "AUX audits are not included in this plan", { key: "aux.scheduled_audits", min_plan: "starter" }))).toMatch(/Starter plan/);
    expect(entitlementRefusal(problem("feature_not_in_plan", "no", { key: "exports.csv" }))).toMatch(new RegExp(`${PLAN_NAME.growth} plan`));
    // Neither a plan nor a known key: still a sentence that says what to do, never blank and never the server's words alone.
    expect(entitlementRefusal(problem("feature_not_in_plan", "no"))).toMatch(/higher plan/);
  });

  it("STORY-087 AC25: entitlement_exceeded keeps the server's figures and names the plan whose limit is higher", () => {
    const text = entitlementRefusal(problem("entitlement_exceeded", "Your plan allows 1 projects and all 1 are in use.", { key: "projects.max", limit: 1, current: 1 }))!;
    expect(text).toContain("all 1 are in use");
    expect(text).toMatch(/(Starter|Growth|Business|Enterprise) plan/);
    expect(entitlementRefusal(problem("entitlement_exceeded", "full", { key: "scan.nonexistent", limit: 3 }))).toMatch(/higher plan or an add-on/);
  });

  it("STORY-087 AC25: any other problem is not an entitlement refusal", () => {
    expect(entitlementRefusal(problem("rate_limited", "slow down"))).toBeNull();
    expect(entitlementRefusal(problem("insufficient_credits", "short"))).toBeNull();
  });

  it("STORY-087 AC25: problemMessage and ApiError.message (what every toast and alert reads) carry the plan-named sentence", () => {
    const p = problem("feature_not_in_plan", "not in plan", { key: "optimizer.enabled", min_plan: "business" });
    expect(problemMessage(p)).toMatch(/Business plan/);
    expect(new ApiError(403, p).message).toMatch(/Business plan/);
    expect(new ApiError(500, problem("degraded", "upstream boom")).message).toBe("upstream boom");
  });

  it("STORY-087 AC25: the shared tool Refusal renders the plan-named sentence, not the server's bare one", () => {
    render(<Refusal problem={problem("feature_not_in_plan", "AUX audits are not included in this plan", { key: "aux.scheduled_audits", min_plan: "starter" })} tz="UTC" />);
    expect(screen.getByRole("alert")).toHaveTextContent(/Starter plan/);
  });

  it("STORY-087 AC25: a refused prompt activation (entitlement_exceeded) names the plan", () => {
    const f = activationFailure(problem("entitlement_exceeded", "This plan allows 30 prompts", { key: "prompts.max_total", limit: 30, current: 30 }), 10);
    expect(f.kind).toBe("other");
    expect((f as { message: string }).message).toMatch(/(Starter|Growth|Business|Enterprise) plan|higher plan/);
  });
});

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(p)) out.push(p);
  }
  return out;
}
const SOURCES = [...walk(join(ROOT, "components")), ...walk(join(ROOT, "app"))].map((f) => ({ file: f.slice(ROOT.length + 1), text: readFileSync(f, "utf8") }));

describe("STORY-087 AC25 sweep: every plan-gated control names its plan before the click", () => {
  it("STORY-087 AC25: every <EntitlementGate> is given the plan that unlocks it", () => {
    const offenders = SOURCES.flatMap(({ file, text }) => [...text.matchAll(/<EntitlementGate\b([^>]*)>/g)].filter((m) => !/\bplan=/.test(m[1]!)).map((m) => `${file}: <EntitlementGate${m[1]}>`));
    expect(offenders).toEqual([]);
  });

  it("STORY-087 AC25: every entitlement key a gate asks minPlanFor about exists in the plan snapshot (a typo would name no plan)", () => {
    const known = new Set(Object.keys(resolveEntitlements("business")));
    const offenders = SOURCES.flatMap(({ file, text }) => [...text.matchAll(/minPlanFor\(\s*"([^"]+)"/g)].filter((m) => !known.has(m[1]!)).map((m) => `${file}: ${m[1]}`));
    expect(offenders).toEqual([]);
  });

  it("STORY-087 AC25: a plan is never interpolated as its raw key (\"requires the growth plan\") or left blank (\"requires the  plan\")", () => {
    const offenders = SOURCES.flatMap(({ file, text }) => [...text.matchAll(/\$\{\s*minPlanFor\(/g)].map(() => `${file}: interpolates minPlanFor(...) directly; use PLAN_NAME[...]`));
    expect(offenders).toEqual([]);
  });

  it("STORY-087 AC25: no component builds the text of a refused entitlement from the server's bare `message`", () => {
    // A line that handles an entitlement code AND renders `.message` of the same problem is how a generic sentence slips in.
    const offenders = SOURCES.filter(({ file }) => !file.endsWith("lib/plans/refusal.ts")).flatMap(({ file, text }) =>
      text.split("\n").flatMap((line, i) => (/feature_not_in_plan|entitlement_exceeded/.test(line) && /\b(?:p|problem)\.message\b/.test(line) ? [`${file}:${i + 1}`] : [])),
    );
    expect(offenders).toEqual([]);
  });
});
