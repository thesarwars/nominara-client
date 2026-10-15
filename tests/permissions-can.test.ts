import { PERMISSION_MATRIX } from "@nominara/client";
import { describe, expect, it } from "vitest";
import { evaluate, grantedToText, OUT_OF_SCOPE_REASON } from "@/lib/permissions/can";

/** STORY-019 (client half): the controls are driven by the REAL matrix, never a hand-copied role list. */

const ROLES = PERMISSION_MATRIX.roles;

describe("STORY-019 evaluate: every role against the real matrix", () => {
  it("STORY-019 billing:write: owner and admin are allowed, everyone else is told 'Requires Owner or Admin access'", () => {
    for (const role of ROLES) {
      const c = evaluate(role, null, "billing:write");
      if (role === "owner" || role === "admin") expect(c).toMatchObject({ allowed: true, pending: false });
      else expect(c).toMatchObject({ allowed: false, reason: "Requires Owner or Admin access", pending: false });
    }
  });

  it("STORY-019 prompt:write: a viewer is denied naming the granted roles; the reason lists granted_to and infers no minimum role", () => {
    expect(evaluate("viewer", null, "prompt:write").reason).toBe("Requires Owner, Admin or Manager access");
    expect(evaluate("analyst", null, "prompt:write").reason).toBe("Requires Owner, Admin or Manager access");
    // analyst holds task:comment and viewer does not: roles are not a strict ladder
    expect(evaluate("analyst", null, "task:comment").allowed).toBe(true);
    expect(evaluate("viewer", null, "task:comment").reason).toBe("Requires Owner, Admin, Manager or Analyst access");
  });

  it("STORY-019 workspace:transfer_ownership: only the owner, and the matrix says a step-up is expected", () => {
    expect(evaluate("owner", null, "workspace:transfer_ownership")).toMatchObject({ allowed: true, stepUp: true });
    expect(evaluate("admin", null, "workspace:transfer_ownership")).toMatchObject({ allowed: false, reason: "Requires Owner access", stepUp: false });
  });

  it("STORY-019 apikey:create: step-up for owner and admin, denied below", () => {
    expect(evaluate("admin", null, "apikey:create")).toMatchObject({ allowed: true, stepUp: true });
    expect(evaluate("manager", null, "apikey:create")).toMatchObject({ allowed: false, reason: "Requires Owner or Admin access" });
  });

  it("STORY-019 grantedToText matches granted_to for every permission", () => {
    for (const p of PERMISSION_MATRIX.permissions) {
      const roles = PERMISSION_MATRIX.granted_to[p];
      const text = grantedToText(p);
      for (const r of roles) expect(text.toLowerCase()).toContain(r);
      for (const r of ROLES.filter((x) => !(roles as readonly string[]).includes(x))) expect(text.toLowerCase()).not.toContain(r);
    }
  });
});

describe("STORY-019 evaluate: scoped access", () => {
  it("STORY-019 a manager is enabled on a project in project_scope and disabled outside it with 'outside your project access'", () => {
    expect(evaluate("manager", ["p1"], "prompt:write", "p1")).toMatchObject({ allowed: true });
    expect(evaluate("manager", ["p1"], "prompt:write", "p2")).toMatchObject({ allowed: false, reason: OUT_OF_SCOPE_REASON });
    expect(OUT_OF_SCOPE_REASON).toBe("outside your project access");
  });

  it("STORY-019 project_scope null means every project; an empty scope means none", () => {
    expect(evaluate("manager", null, "tracking:trigger", "p9").allowed).toBe(true);
    expect(evaluate("manager", [], "tracking:trigger", "p9")).toMatchObject({ allowed: false, reason: OUT_OF_SCOPE_REASON });
  });

  it("STORY-019 a scope that has not loaded is pending: disabled, with no reason to show yet", () => {
    expect(evaluate("manager", undefined, "prompt:write", "p1")).toMatchObject({ allowed: false, pending: true });
    expect(evaluate("manager", undefined, "prompt:write", "p1").reason).toBeUndefined();
  });

  it("STORY-019 scope never narrows an unscoped role: an owner with a stale scope list is still allowed", () => {
    expect(evaluate("owner", ["p1"], "prompt:write", "p2").allowed).toBe(true);
  });

  it("STORY-019 a deny is not rescued by scope", () => {
    expect(evaluate("manager", ["p1"], "billing:write", "p1")).toMatchObject({ allowed: false, reason: "Requires Owner or Admin access" });
  });
});

describe("STORY-019 evaluate: unknown and not-yet-known roles", () => {
  it("STORY-019 an unknown role is denied by default with the granted-to reason", () => {
    expect(evaluate("superuser", null, "billing:write")).toMatchObject({ allowed: false, reason: "Requires Owner or Admin access", pending: false });
  });

  it("STORY-019 an absent role (still loading) is disabled and pending, never allowed", () => {
    expect(evaluate(undefined, null, "billing:write")).toMatchObject({ allowed: false, pending: true });
  });
});
