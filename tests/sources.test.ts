// @vitest-environment node
import { describe, expect, it } from "vitest";
import { sourcesCsv } from "@/components/sources/SourcesSection";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

async function call(method: string, path: string, cookie?: string, body?: unknown) {
  const res = await demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
  return { res, json: res.status === 204 ? null : await res.json() };
}

describe("Sources (page-inventory §8)", () => {
  it("ranks by influence, gates playbooks to critical/high seedable gaps, never seeds competitor-owned domains", async () => {
    const { res } = await call("POST", "/v1/auth/otp/verify", undefined, { email: DEMO_EMAIL, code: "12345678" });
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    const hub = (await call("GET", "/v1/projects", cookie)).json.data.find((p: { slug: string }) => p.slug === "hubspot-crm");
    const idx = (await call("GET", `/v1/projects/${hub.id}/sources?timeframe=30d`, cookie)).json.data;
    const inf = idx.domains.map((d: { influence: number }) => d.influence);
    expect(inf).toEqual([...inf].sort((a: number, b: number) => b - a));

    const vendor = idx.domains.find((d: { source_class: string }) => d.source_class === "vendor_owned");
    expect(vendor.seedable).toBe(false);
    expect((await call("GET", `/v1/projects/${hub.id}/sources/${vendor.domain}/playbook`, cookie)).res.status).toBe(409);

    const reddit = idx.domains.find((d: { domain: string }) => d.domain === "reddit.com");
    expect(reddit).toMatchObject({ brand_present: false, gap_severity: "critical", seedable: true });
    const pb = (await call("GET", `/v1/projects/${hub.id}/sources/reddit.com/playbook`, cookie)).json.data;
    expect(pb.rules.length).toBeGreaterThan(0);
    expect(pb.rules.every((r: { url: string }) => r.url.startsWith("https://"))).toBe(true);
    expect(pb.disclosure).toBeTruthy();

    const csv = sourcesCsv(idx);
    expect(csv.split("\n")[1]).toMatch(/^1,/);
    expect(csv).toContain("# Window");
  });
});
