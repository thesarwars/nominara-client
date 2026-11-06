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

  it("prompt research charges only kept prompts and caps a run at 10; site files are free", { timeout: 20_000 }, async () => {
    const login = await call("POST", "/v1/auth/otp/verify", undefined, { email: DEMO_EMAIL, code: "12345678" });
    const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
    const d = await data(await call("POST", "/v1/tools/prompt-research/discover", cookie, { topic: "help desk software" }));
    expect(d.candidates).toHaveLength(15);
    expect(d.generated).toBe(15);
    expect(d.credits_charged).toBe(0);
    const before = (await data(await call("GET", "/v1/billing/wallet", cookie))).available;
    const texts = d.candidates.slice(0, 3).map((c: { text: string }) => c.text);
    // The estimate is recomputed for the selection and is the figure the keep must echo.
    const est = await data(await call("GET", "/v1/tools/prompt-research/estimate?mode=keep&prompt_count=3", cookie));
    expect(est.total_credits).toBe(3);
    expect((await call("POST", "/v1/tools/prompt-research/keep", cookie, { prompts: texts }, { "x-nominara-confirmed-credits": "2" })).status).toBe(409);
    const kept = await data(await call("POST", "/v1/tools/prompt-research/keep", cookie, { prompts: texts, topic: "help desk software" }, { "x-nominara-confirmed-credits": "3" }));
    expect(kept.credits_charged).toBe(3);
    expect(kept.kept_count).toBe(3);
    expect((await data(await call("GET", "/v1/billing/wallet", cookie))).available).toBe(before - 3);
    const keptRun = await data(await call("GET", `/v1/tools/runs/${kept.tool_run_id}`, cookie));
    expect(keptRun.headline.items_kept).toBe(3);
    expect(keptRun.conversion.prefill.prompts).toEqual(texts);

    const tooMany = Array.from({ length: 11 }, (_, i) => `q${i}`);
    const cap = await call("POST", "/v1/tools/prompt-research/run", cookie, { prompt_texts: tooMany }, { "x-nominara-confirmed-credits": "220" });
    expect(cap.status).toBe(400);
    expect((await cap.json()).error.message).toMatch(/capped at 10 prompts/);
    expect((await data(await call("GET", "/v1/tools/prompt-research/estimate?mode=run&prompt_count=11", cookie))).within_cap).toBe(false);

    // A run is accepted (202), charged at accept, and settles on a later read with a brand-agnostic result.
    const runEst = await data(await call("GET", "/v1/tools/prompt-research/estimate?mode=run&prompt_count=2", cookie));
    const afterKeep = before - 3;
    const accepted = await call("POST", "/v1/tools/prompt-research/run", cookie, { prompt_texts: ["best help desk?", "help desk for startups?"] }, { "x-nominara-confirmed-credits": String(runEst.total_credits) });
    expect(accepted.status).toBe(202);
    const acc = await data(accepted);
    expect(acc.status).toBe("running");
    expect(acc.answers).toBe(2 * runEst.engines.length);
    expect((await data(await call("GET", "/v1/billing/wallet", cookie))).available).toBe(afterKeep - runEst.total_credits);
    const running = await data(await call("GET", `/v1/tools/runs/${acc.tool_run_id}`, cookie));
    expect(running.status).toBe("running");
    expect(running.result).toBeNull();
    await new Promise((r) => setTimeout(r, 2600));
    const done = await data(await call("GET", `/v1/tools/runs/${acc.tool_run_id}`, cookie));
    expect(["completed", "partial", "failed"]).toContain(done.status);
    expect(done.result.mode).toBe("run");
    expect(done.result.also_mentioned_threshold).toBe(3);
    expect(done.result.entities.every((e: Record<string, unknown>) => !("brand" in e) && !("is_own" in e) && !("owned" in e))).toBe(true);
    expect(done.result.answers.asked).toBe(acc.answers);
    expect(done.result.answers.answered + done.result.answers.failed).toBe(acc.answers);

    // STORY-082: the AUX Audit tool is accepted (202) and answered by the worker; site files are free and cached per host.
    const sfRes = await call("POST", "/v1/tools/aux-audit", cookie, { mode: "site_files", url: "https://zendesk.com/" }, { "x-nominara-confirmed-credits": "0" });
    expect(sfRes.status).toBe(202);
    const sf = await data(sfRes);
    expect(sf.credits_charged).toBe(0);
    expect(sf.cached).toBe(false);
    const again = await data(await call("POST", "/v1/tools/aux-audit", cookie, { mode: "site_files", url: "https://zendesk.com/" }, { "x-nominara-confirmed-credits": "0" }));
    expect(again.cached).toBe(true);
    expect(again.status).toBe("completed");
    const quote = await data(await call("GET", "/v1/tools/aux-audit/estimate?pages=3", cookie));
    expect(quote).toMatchObject({ credits: 10, price_depends_on_verification: false, patches_free: true, site_files_included: true });
    const fullRes = await call("POST", "/v1/tools/aux-audit", cookie, { mode: "full", url: "https://zendesk.com/pricing", pages: 3 }, { "x-nominara-confirmed-credits": "10" });
    expect(fullRes.status).toBe(202);
    const full = await data(fullRes);
    expect(full.domain_verified).toBe(false);
    expect(full.credits_charged).toBe(10);
    await new Promise((r) => setTimeout(r, 1800));
    const sfRun = await data(await call("GET", `/v1/tools/runs/${sf.tool_run_id}`, cookie));
    expect(sfRun.result.site_files.agents.find((v: { agent: string }) => v.agent === "GPTBot").access).toBe("blocked");
    const fullRun = await data(await call("GET", `/v1/tools/runs/${full.tool_run_id}`, cookie));
    expect(fullRun.status).toBe("completed");
    expect(fullRun.result.audit.excluded_rules.length).toBeGreaterThan(0);
    expect(fullRun.result.audit.score.partial).toBe(true);
  });
});
