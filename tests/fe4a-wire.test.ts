import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Lane fe-4a (checkpoint 3): the REAL lib/api wrappers run against a recording typed client, so a
 * wrapper that goes through pending() (a hand-built request) instead of the generated client, or
 * that sends a body the contract does not define, fails here.
 */
type Call = { method: string; path: string; init?: { params?: { path?: Record<string, string>; query?: Record<string, string> }; body?: unknown; headers?: Record<string, string> } };
const calls: Call[] = [];
const reply = { data: { data: [] }, response: new Response(null, { status: 200 }) };
const rec = (method: string) => async (path: string, init?: Call["init"]) => {
  calls.push({ method, path, init });
  return reply;
};
const pendingCalls: string[] = [];
vi.mock("@/lib/api/transport", async (orig) => {
  const real = await orig<typeof import("@/lib/api/transport")>();
  return {
    ...real,
    client: async () => ({ GET: rec("GET"), POST: rec("POST"), PUT: rec("PUT"), PATCH: rec("PATCH"), DELETE: rec("DELETE") }),
    pending: async (method: string, path: string) => {
      pendingCalls.push(`${method} ${path}`);
      return { ok: true, data: null, wallet: null };
    },
  };
});

import * as analytics from "@/lib/api/analytics";
import * as competitors from "@/lib/api/competitors";
import * as engines from "@/lib/api/engines";
import * as projects from "@/lib/api/projects";
import * as settings from "@/lib/api/settings";
import * as tasks from "@/lib/api/tasks";

beforeEach(() => {
  calls.length = 0;
  pendingCalls.length = 0;
});

describe("NEW-A-1 (fe-4a): settings wrappers use the typed client", () => {
  it("NEW-A-1 fe-4a: setAutoTopup is PUT /v1/billing/wallet/auto-topup with the config body", async () => {
    await settings.setAutoTopup({ enabled: true, pack_key: "pack_500", threshold: 100, max_per_cycle: 2 });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ method: "PUT", path: "/v1/billing/wallet/auto-topup", init: { body: { enabled: true, pack_key: "pack_500", threshold: 100, max_per_cycle: 2 } } });
    expect(pendingCalls).toEqual([]);
  });

  it("NEW-A-1 fe-4a: listInvoices and getUsage are typed GETs", async () => {
    await settings.listInvoices();
    await settings.getUsage();
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(["GET /v1/billing/invoices", "GET /v1/billing/usage"]);
    expect(pendingCalls).toEqual([]);
  });

  it("NEW-A-1 fe-4a: listAddons is a typed GET and addAddon sends the units to ADD as {kind, quantity} with an Idempotency-Key", async () => {
    await settings.listAddons();
    await settings.addAddon("extra_seat", 1);
    expect(calls[0]).toMatchObject({ method: "GET", path: "/v1/billing/addons" });
    expect(calls[1]).toMatchObject({ method: "POST", path: "/v1/billing/addons", init: { body: { kind: "extra_seat", quantity: 1 } } });
    expect(calls[1]!.init!.headers!["Idempotency-Key"]).toMatch(/^addon-/);
    expect(pendingCalls).toEqual([]);
  });

  it("NEW-A-1 fe-4a: removeAddon is DELETE /v1/billing/addons/{kind}", async () => {
    await settings.removeAddon("extra_project");
    expect(calls[0]).toMatchObject({ method: "DELETE", path: "/v1/billing/addons/{kind}", init: { params: { path: { kind: "extra_project" } } } });
    expect(pendingCalls).toEqual([]);
  });

  it("NEW-A-1 fe-4a: the wallet's auto_topup is the read path, there is no GET /billing/wallet/auto-topup call", async () => {
    expect("getAutoTopup" in settings).toBe(false);
  });
});

describe("NEW-A-1 (fe-4a): goals and rendering quality use the typed client", () => {
  it("NEW-A-1 fe-4a: listGoals is a typed GET of the project's goals", async () => {
    await tasks.listGoals("p1");
    expect(calls[0]).toMatchObject({ method: "GET", path: "/v1/projects/{id}/goals", init: { params: { path: { id: "p1" } } } });
    expect(pendingCalls).toEqual([]);
  });

  it("NEW-A-1 fe-4a: a goal with a topic is a topic_authority goal naming its prompt cluster; without one it is an engine_score goal with no cluster", async () => {
    const cluster = "8d0f7780-8536-41ef-9d23-3a9dd8a4d9a6";
    await tasks.createGoal("p1", { title: "Win scale", kind: "topic_authority", target_value: 80, prompt_cluster_id: cluster, target_date: "2026-12-01" });
    await tasks.createGoal("p1", { title: "Overall", kind: "engine_score", target_value: 70 });
    expect(calls[0]).toMatchObject({ method: "POST", path: "/v1/projects/{id}/goals", init: { body: { title: "Win scale", kind: "topic_authority", target: { metric: "visibility_score", target_value: 80, prompt_cluster_id: cluster }, target_date: "2026-12-01" } } });
    expect(calls[1]!.init!.body).toEqual({ title: "Overall", kind: "engine_score", target: { metric: "visibility_score", target_value: 70 } });
    expect(pendingCalls).toEqual([]);
  });

  it("NEW-A-1 fe-4a: rendering quality is a typed GET", async () => {
    await projects.getRenderingQuality("p1");
    expect(calls[0]).toMatchObject({ method: "GET", path: "/v1/projects/{id}/rendering-quality", init: { params: { path: { id: "p1" } } } });
    expect(pendingCalls).toEqual([]);
  });
});

describe("STORY-090 AC8: topics travel on the analytics reads (supersedes NEW-A-14 AC3, which held them back while the API refused them)", () => {
  it("STORY-090 AC8: scorecards and growth-map carry `topics` when the caller's filter holds some", async () => {
    const q = { timeframe: "30d", engines: "chatgpt", topics: "t1,t2" } as analytics.AnalyticsQuery;
    await analytics.getScorecards("p1", q);
    await analytics.getGrowthMap("p1", q);
    for (const c of calls) expect(c.init!.params!.query).toMatchObject({ timeframe: "30d", engines: "chatgpt", topics: "t1,t2" });
  });

  it("STORY-090 AC8: no topics selected sends no `topics` key at all (an empty value would be a 400)", async () => {
    await analytics.getScorecards("p1", { timeframe: "30d", engines: "" });
    await analytics.getGrowthMap("p1", { timeframe: "30d", engines: "", topics: "" });
    for (const c of calls) expect(Object.keys(c.init!.params!.query ?? {})).not.toContain("topics");
  });
});

describe("STORY-090 AC8: topics travel on the competitor panel read", () => {
  it("STORY-090 AC8: the panel carries `topics` when some are chosen, and no `topics` key when none are", async () => {
    await competitors.getCompetitorPanel("p1", { timeframe: "30d", engines: "", topics: "t1,t2" });
    await competitors.getCompetitorPanel("p1", { timeframe: "30d", engines: "", topics: "" });
    await competitors.getCompetitorPanel("p1", { timeframe: "30d", engines: "" });
    const panel = calls.filter((c) => c.path === "/v1/projects/{id}/competitors/panel");
    expect(panel[0]!.init!.params!.query).toMatchObject({ topics: "t1,t2" });
    expect(Object.keys(panel[1]!.init!.params!.query ?? {})).not.toContain("topics");
    expect(Object.keys(panel[2]!.init!.params!.query ?? {})).not.toContain("topics");
  });
});

describe("STORY-090 AC9: a custom range travels as from and to, only with a custom timeframe", () => {
  it("STORY-090 AC9: scorecards and growth-map carry from and to for timeframe=custom", async () => {
    const q = { timeframe: "custom", engines: "", from: "2026-09-01", to: "2026-10-01" };
    await analytics.getScorecards("p1", q);
    await analytics.getGrowthMap("p1", q);
    for (const c of calls) expect(c.init!.params!.query).toMatchObject({ timeframe: "custom", from: "2026-09-01", to: "2026-10-01" });
  });

  it("STORY-090 AC9: a preset timeframe never sends dates, even if the caller's query still holds some", async () => {
    const q = { timeframe: "30d", engines: "", from: "2026-09-01", to: "2026-10-01" };
    await analytics.getScorecards("p1", q);
    await analytics.getGrowthMap("p1", q);
    for (const c of calls) {
      expect(Object.keys(c.init!.params!.query ?? {})).not.toContain("from");
      expect(Object.keys(c.init!.params!.query ?? {})).not.toContain("to");
    }
  });
});

describe("STORY-090 AC7: per-project engine health is a typed GET", () => {
  it("STORY-090 AC7: getProjectEngineHealth is GET /v1/projects/{id}/engine-health", async () => {
    await engines.getProjectEngineHealth("p1");
    expect(calls[0]).toMatchObject({ method: "GET", path: "/v1/projects/{id}/engine-health", init: { params: { path: { id: "p1" } } } });
    expect(pendingCalls).toEqual([]);
  });
});
