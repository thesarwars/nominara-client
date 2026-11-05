// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

async function call(method: string, path: string, cookie?: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined }));
  return res;
}
const data = async (r: Response) => (await r.json()).data;

describe("Tools (page-inventory §14)", () => {
  it("streams a scan per engine, charges the flat price once, stores a snapshot that reopens for free", { timeout: 20_000 }, async () => {
    const login = await call("POST", "/v1/auth/otp/verify", undefined, { email: DEMO_EMAIL, code: "12345678" });
    const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
    const before = (await data(await call("GET", "/v1/billing/wallet", cookie))).available;
    expect((await call("POST", "/v1/tools/visibility-scan", cookie, { brand_name: "Acme", query_text: "best crm" }, { "x-nominara-confirmed-credits": "9" })).status).toBe(409);

    const res = await call("POST", "/v1/tools/visibility-scan", cookie, { brand_name: "Acme CRM", brand_url: "https://acme.test", query_text: "best crm for startups" }, { "x-nominara-confirmed-credits": "10" });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const text = await res.text();
    const events = [...text.matchAll(/^event: (.*)$/gm)].map((m) => m[1]);
    expect(events[0]).toBe("scan.accepted");
    expect(events.at(-1)).toBe("scan.completed");
    const done = JSON.parse(/event: scan.completed\ndata: (.*)/.exec(text)![1]!);
    // Answered engines stream; a failed one is named in the terminal event (the wire the API serves).
    expect(events.filter((e) => e === "scan.engine_result").length + done.engine_failures.length).toBe(4);
    expect(done.credits).toEqual({ charged: 10, refunded: 0 });
    expect(done.sample_statement).toMatch(/One sample per engine/);
    expect(done.convert_cta.prefill.prompts).toEqual(["best crm for startups"]);
    const after = (await data(await call("GET", "/v1/billing/wallet", cookie))).available;
    expect(after).toBe(before - done.credits.charged);

    const run = await data(await call("GET", `/v1/tools/runs/${done.tool_run_id}`, cookie));
    expect(run.presentation.not_tracked_note).toMatch(/Not tracked/);
    expect(run.conversion.prefill.prompts).toEqual(["best crm for startups"]);
    expect(run.result.engines.every((e: { engine: string }) => !["gemini", "claude"].includes(e.engine))).toBe(true);
    expect((await data(await call("GET", "/v1/billing/wallet", cookie))).available).toBe(after);

    const res2 = await call("POST", "/v1/tools/visibility-scan", cookie, { brand_name: "Acme CRM", brand_url: "https://acme.test", query_text: "best crm for startups" }, { "x-nominara-confirmed-credits": "10" });
    const id2 = JSON.parse(/event: scan.completed\ndata: (.*)/.exec(await res2.text())![1]!).tool_run_id;
    const diff = await data(await call("POST", "/v1/tools/compare-runs", cookie, { a: done.tool_run_id, b: id2 }));
    expect(diff.scan.length).toBe(4);
    const other = (await data(await call("GET", "/v1/tools/runs?tool_key=schema_builder", cookie)))[0];
    expect(other.id).toBeTruthy();
    expect((await call("POST", "/v1/tools/compare-runs", cookie, { a: done.tool_run_id, b: other.id })).status).toBe(422);
  });

  it("prompt research charges only kept prompts and caps a run at 10; site files are free", async () => {
    const login = await call("POST", "/v1/auth/otp/verify", undefined, { email: DEMO_EMAIL, code: "12345678" });
    const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
    const d = await data(await call("POST", "/v1/tools/prompt-research/discover", cookie, { topic: "help desk software" }));
    expect(d.result.candidates).toHaveLength(15);
    expect(d.credits_charged).toBe(0);
    const ids = d.result.candidates.slice(0, 3).map((c: { id: string }) => c.id);
    const kept = await data(await call("POST", "/v1/tools/prompt-research/keep", cookie, { tool_run_id: d.tool_run_id, prompt_ids: ids }, { "x-nominara-confirmed-credits": "3" }));
    expect(kept.credits_charged).toBe(3);
    const again = await data(await call("POST", "/v1/tools/prompt-research/keep", cookie, { tool_run_id: d.tool_run_id, prompt_ids: ids }, { "x-nominara-confirmed-credits": "0" }));
    expect(again.credits_charged).toBe(3);
    expect((await call("POST", "/v1/tools/prompt-research/run", cookie, { prompt_texts: Array.from({ length: 11 }, (_, i) => `q${i}`) }, { "x-nominara-confirmed-credits": "220" })).status).toBe(400);

    const sf = await data(await call("POST", "/v1/tools/aux-audit", cookie, { mode: "site_files", url: "https://zendesk.com/" }, { "x-nominara-confirmed-credits": "0" }));
    expect(sf.credits_charged).toBe(0);
    expect(sf.result.site_files[0].verdicts.find((v: { agent: string }) => v.agent === "GPTBot").verdict).toBe("blocked");
    const full = await data(await call("POST", "/v1/tools/aux-audit", cookie, { mode: "full", url: "https://zendesk.com/pricing" }, { "x-nominara-confirmed-credits": "10" }));
    expect(full.result.verified).toBe(false);
    expect(full.result.excluded_rules.length).toBeGreaterThan(0);
  });
});
