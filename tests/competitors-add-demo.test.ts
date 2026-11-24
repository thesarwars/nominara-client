// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

/** Decision 112(c): the demo backend answers add-by-name and accept-a-proposal as the API does. */
const BASE = "http://demo.nominara.internal";
async function session() {
  const res = await demoFetch(new Request(`${BASE}/v1/auth/otp/verify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: DEMO_EMAIL, code: "12345678" }) }));
  const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
  return async (method: string, path: string, body?: unknown) => {
    const r = await demoFetch(new Request(`${BASE}${path}`, { method, headers: { cookie, "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, body: body ? JSON.stringify(body) : undefined }));
    return { status: r.status, json: await r.json() };
  };
}

describe("demo · competitors added without a scan", () => {
  it("tracks by name, refuses a duplicate with 409, and confirming a proposal tracks it (a repeat is a no-op)", async () => {
    const call = await session();
    const made = await call("POST", "/v1/projects", { root_url: "https://add-competitor.example" });
    const id = (made.json.data ?? made.json).project_id as string;
    expect((await call("POST", `/v1/projects/${id}/competitors`, { name: "Profound" })).status).toBe(201);
    const dup = await call("POST", `/v1/projects/${id}/competitors`, { name: "profound" });
    expect(dup.status).toBe(409);
    expect((await call("POST", `/v1/projects/${id}/discovery/confirm`, { competitors: [{ name: "Peec AI" }] })).status).toBe(200);
    expect((await call("POST", `/v1/projects/${id}/discovery/confirm`, { competitors: [{ name: "Peec AI" }] })).status).toBe(200);
    const panel = await call("GET", `/v1/projects/${id}/competitors/panel?timeframe=30d`);
    expect(panel.status, JSON.stringify(panel.json).slice(0, 300)).toBe(200);
    const rows = ((panel.json.data ?? panel.json).rows as { label: string; tracked: boolean }[]).filter((r) => r.tracked).map((r) => r.label);
    expect(rows.filter((l) => l === "Peec AI")).toHaveLength(1);
    expect(rows).toContain("Profound");
  });

  it("confirming past the cap is refused whole", async () => {
    const call = await session();
    const made = await call("POST", "/v1/projects", { root_url: "https://cap-competitor.example" });
    const id = (made.json.data ?? made.json).project_id as string;
    const many = Array.from({ length: 60 }, (_, i) => ({ name: `Rival ${i}` }));
    const r = await call("POST", `/v1/projects/${id}/discovery/confirm`, { competitors: many });
    expect(r.status).toBe(403);
    expect(r.json.code ?? r.json.error?.code).toBe("entitlement_exceeded");
  });
});
