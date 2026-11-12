import { beforeEach, describe, expect, it, vi } from "vitest";

/** Batch 6 small wirings: delete workspace (STORY-083a), project engines, and create-task from an AUX finding go through the generated client, never pending(). */
type Call = { method: string; path: string; init?: { params?: { path?: Record<string, string> }; body?: unknown; headers?: Record<string, string> } };
const calls: Call[] = [];
let data: unknown = {};
const rec = (method: string) => async (path: string, init?: Call["init"]) => {
  calls.push({ method, path, init });
  return { data: { data }, response: new Response(null, { status: 200 }) };
};
const pendingCalls: string[] = [];
vi.mock("@/lib/api/transport", async (orig) => {
  const real = await orig<typeof import("@/lib/api/transport")>();
  return {
    ...real,
    client: async () => ({ GET: rec("GET"), POST: rec("POST"), PUT: rec("PUT"), DELETE: rec("DELETE") }),
    pending: async (method: string, path: string) => {
      pendingCalls.push(`${method} ${path}`);
      return { ok: true, data: null, wallet: null };
    },
  };
});

import * as aux from "@/lib/api/aux";
import * as projects from "@/lib/api/projects";
import * as settings from "@/lib/api/settings";

beforeEach(() => {
  calls.length = 0;
  pendingCalls.length = 0;
  data = {};
});

describe("batch 6 small wire", () => {
  it("STORY-083a: deleting a workspace is a typed DELETE carrying confirm_slug", async () => {
    await settings.deleteWorkspace("w1", "acme");
    expect(calls[0]).toMatchObject({ method: "DELETE", path: "/v1/workspaces/{id}", init: { params: { path: { id: "w1" } }, body: { confirm_slug: "acme" } } });
    expect(pendingCalls).toEqual([]);
  });

  it("STORY-B6-ENGINES: engine settings are a typed PUT sending only the entries the operator changed", async () => {
    await projects.updateProjectEngines("p1", [{ engine_key: "gemini", enabled: false }, { engine_key: "claude", weight: 2 }]);
    expect(calls[0]).toMatchObject({ method: "PUT", path: "/v1/projects/{id}/engines", init: { params: { path: { id: "p1" } }, body: { engines: [{ engine_key: "gemini", enabled: false }, { engine_key: "claude", weight: 2 }] } } });
    expect(pendingCalls).toEqual([]);
  });

  it("STORY-B6-FINDING-TASK: create-task is a typed POST with an Idempotency-Key, and the served task is mapped to the view model", async () => {
    data = {
      id: "t1", short_ref: "ACM-1", project_id: "p1", goal_id: null, title: "Fix robots", description: "", kind: "technical", origin: "auto", status: "todo", severity: "high", source: "aux", rule_code: "AX-1",
      priority: 0, impact_score: 5, effort: "s", assignee_id: null, due_at: null, dismissed_reason: null, resurface_at: null, completed_at: null, affected_url: null, seeding: false, review: null, evidence: null, measured_impact: null, patch: null, playbook_slug: null, created_at: "x", updated_at: "x",
    };
    const r = await aux.createFindingTask("f1");
    expect(calls[0]).toMatchObject({ method: "POST", path: "/v1/aux-findings/{id}/create-task", init: { params: { path: { id: "f1" } }, body: {} } });
    expect(calls[0]!.init!.headers!["Idempotency-Key"]).toMatch(/^finding-task-/);
    expect(r).toMatchObject({ ok: true, data: { task_id: "t1", title: "Fix robots", effort: "S" } });
    expect(pendingCalls).toEqual([]);
  });

  it("STORY-094-AC10: a finding that already has a task is not a conflict: the existing task comes back as a success, not a 409", async () => {
    data = {
      id: "t-existing", short_ref: "ACM-7", project_id: "p1", goal_id: null, title: "Fix robots", description: "", kind: "technical", origin: "auto", status: "in_progress", severity: "high", source: "aux", rule_code: "AX-1",
      priority: 0, impact_score: 5, effort: "s", assignee_id: null, due_at: null, dismissed_reason: null, resurface_at: null, completed_at: null, affected_url: null, seeding: false, review: null, evidence: { kind: "finding", id: "f1" }, measured_impact: null, patch: null, playbook_slug: null, created_at: "x", updated_at: "x",
    };
    const r = await aux.createFindingTask("f1");
    expect(r).toMatchObject({ ok: true, data: { task_id: "t-existing", status: "in_progress", evidence: { kind: "finding", id: "f1" } } });
  });
});
