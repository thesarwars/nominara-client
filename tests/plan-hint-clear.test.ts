import { describe, expect, it } from "vitest";
import { clearPlanHintCookie, planHintCookie } from "@/lib/plans/hint";

describe("decision 85(a): clearing the plan hint", () => {
  it("expires the same cookie on the same Path and Domain it was set with", () => {
    expect(clearPlanHintCookie("nominara.com")).toBe("nominara_plan=; Path=/; Max-Age=0; SameSite=Lax; Domain=nominara.com");
    expect(clearPlanHintCookie()).toBe("nominara_plan=; Path=/; Max-Age=0; SameSite=Lax");
    expect(planHintCookie("growth", "nominara.com")).toContain("Domain=nominara.com");
  });
});
