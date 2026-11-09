import { describe, expect, it } from "vitest";
import { PLAN_HINT_COOKIE, planHintCookie } from "@/lib/plans/hint";

describe("STORY-103 AC8 / decision 78(b): the plan-only hint cookie /pricing reads", () => {
  it("AC8: carries the plan key and nothing else, readable by script, with no Domain unless configured", () => {
    const c = planHintCookie("growth")!;
    expect(c.startsWith(`${PLAN_HINT_COOKIE}=growth;`)).toBe(true);
    expect(c).toContain("Path=/");
    expect(c).toContain("SameSite=Lax");
    expect(c).not.toContain("HttpOnly");
    expect(c).not.toContain("Domain");
  });

  it("AC8: shares with the marketing site when a parent domain is configured", () => {
    expect(planHintCookie("business", "nominara.com")).toContain("Domain=nominara.com");
  });

  it("AC8: a value that is not one of the five plans is never written", () => {
    expect(planHintCookie("growth; Domain=evil.test")).toBeNull();
    expect(planHintCookie("")).toBeNull();
  });
});
