// @vitest-environment node
import { describe, expect, it } from "vitest";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

const BASE = "http://demo.nominara.internal";
async function call(method: string, path: string, cookie: string) {
  const res = await demoFetch(new Request(`${BASE}${path}`, { method, headers: { cookie } }));
  return { res, json: await res.json() };
}
const signIn = async () => (await demoFetch(new Request(`${BASE}/v1/auth/otp/verify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: DEMO_EMAIL, code: "12345678" }) }))).headers.get("set-cookie")!.split(";")[0]!;
const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);

describe("STORY-090 demo backend: the custom range and the engine health carry the served shapes", () => {
  it("AC9: a valid range is served with the window as asked; a preset with dates, a missing date, an inverted, a future and a too-old range are each a 400 naming the field", async () => {
    const cookie = await signIn();
    const { json: list } = await call("GET", "/v1/projects", cookie);
    const id = list.data.find((p: { slug: string }) => p.slug === "hubspot-crm").id;
    const ok = await call("GET", `/v1/projects/${id}/scorecards?timeframe=custom&from=${day(40)}&to=${day(10)}`, cookie);
    expect(ok.res.status).toBe(200);
    expect(ok.json.data.window).toMatchObject({ from: day(40), to: day(10) });
    const gm = await call("GET", `/v1/projects/${id}/growth-map?timeframe=custom&from=${day(40)}&to=${day(10)}`, cookie);
    expect(gm.res.status).toBe(200);
    const refused = async (q: string) => (await call("GET", `/v1/projects/${id}/scorecards?${q}`, cookie)).json.error.details.issues[0].path[0];
    expect(await refused(`timeframe=30d&from=${day(5)}`)).toBe("from");
    expect(await refused(`timeframe=custom&to=${day(1)}`)).toBe("from");
    expect(await refused(`timeframe=custom&from=${day(1)}&to=${day(9)}`)).toBe("from");
    expect(await refused(`timeframe=custom&from=${day(5)}&to=${day(-3)}`)).toBe("to");
    expect(await refused(`timeframe=custom&from=${day(5000)}&to=${day(1)}`)).toBe("from");
    const old = await call("GET", `/v1/projects/${id}/scorecards?timeframe=custom&from=${day(5000)}&to=${day(1)}`, cookie);
    expect(old.res.status).toBe(400);
    expect(old.json.error.message).toMatch(/earliest day available is \d{4}-\d{2}-\d{2}/);
  });

  it("AC7: engine-health lists the project's enabled engines as {engine_key, state, since}", async () => {
    const cookie = await signIn();
    const { json: list } = await call("GET", "/v1/projects", cookie);
    const id = list.data.find((p: { slug: string }) => p.slug === "hubspot-crm").id;
    const { res, json } = await call("GET", `/v1/projects/${id}/engine-health`, cookie);
    expect(res.status).toBe(200);
    expect(json.data.length).toBeGreaterThan(0);
    for (const e of json.data) expect(e).toEqual({ engine_key: expect.any(String), state: "healthy", since: null });
  });
});
