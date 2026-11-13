// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL, PURGE_EMAIL } from "@/lib/demo/seed";

async function call(method: string, path: string, cookie: string) {
  const res = await demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { cookie } }));
  return { status: res.status, json: await res.json().catch(() => null) };
}
async function login(email: string) {
  const r = await demoFetch(new Request("http://demo.nominara.internal/v1/auth/otp/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, code: "12345678" }) }));
  return r.headers.get("set-cookie")!.split(";")[0]!;
}
async function firstResultId(cookie: string, slug: string): Promise<string> {
  const projects = (await call("GET", "/v1/projects", cookie)).json.data as { id: string; slug: string }[];
  const p = projects.find((x) => x.slug === slug)!;
  const matrix = (await call("GET", `/v1/projects/${p.id}/matrix`, cookie)).json.data;
  return matrix.prompts.flatMap((r: { cells: { result_id: string | null }[] }) => r.cells).find((c: { result_id: string | null }) => c.result_id)!.result_id;
}

describe("STORY-077 R2: the demo serves raw_expired", () => {
  it("STORY-077 R2-demo: a capture older than the retention in force is 200 with the facts and an excerpt, no text, no highlights, no occurrences; /raw and /reparse stay 507", async () => {
    const nw = await login(PURGE_EMAIL);
    const id = await firstResultId(nw, "northwind-archive");
    const r = await call("GET", `/v1/results/${id}`, nw);
    expect(r.status).toBe(200);
    const d = r.json.data;
    expect(d.raw_expired).toBe(true);
    expect(d.raw_response).toMatchObject({ text: "", char_count: 0, normalized_text_offsets: false });
    expect(typeof d.raw_response.excerpt).toBe("string");
    expect(d.capture.response_chars).toBe(0);
    expect(d.highlight_map).toEqual([]);
    expect(d.entities.every((e: { occurrences: unknown[] }) => e.occurrences.length === 0)).toBe(true);
    expect(d.metrics.citation_count).toBeGreaterThan(0); // the facts are kept
    expect((await call("GET", `/v1/results/${id}/raw`, nw)).status).toBe(507);
    expect((await call("POST", `/v1/results/${id}/reparse`, nw)).status).toBe(507);
  });

  it("STORY-077 R2-demo: a fresh capture is not expired and carries its text", async () => {
    const apex = await login(DEMO_EMAIL);
    const id = await firstResultId(apex, "hubspot-crm");
    const d = (await call("GET", `/v1/results/${id}`, apex)).json.data;
    expect(d.raw_expired).toBe(false);
    expect(d.raw_response.text.length).toBeGreaterThan(0);
    expect(d.raw_response.excerpt).toBeUndefined();
    expect(d.highlight_map.length).toBeGreaterThan(0);
  });
});
