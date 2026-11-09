// @vitest-environment node
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import proxy from "@/proxy.portal";

/** STORY-099 scenario 7/16 + decision 71(a): the portal's own CSP. Same-origin only, `img-src data:` for the agency logo, nothing from a platform origin. */
const call = () => proxy(new NextRequest("http://portal.test/r/abc"));
const csp = (res: Response) => Object.fromEntries((res.headers.get("content-security-policy") ?? "").split(";").map((d) => d.trim()).filter(Boolean).map((d) => [d.split(" ")[0]!, d.split(" ").slice(1)]));

describe("STORY-099: the portal response headers", () => {
  it("STORY-099 scenario 16: private, non-cacheable and search-excluded", () => {
    const res = call();
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("x-robots-tag")).toMatch(/noindex/);
  });
  it("STORY-099 scenario 7: the CSP allows data: images (the agency logo) and no third-party origin anywhere", () => {
    const d = csp(call());
    expect(d["img-src"]).toEqual(["'self'", "data:"]);
    expect(d["default-src"]).toEqual(["'self'"]);
    expect(d["font-src"]).toEqual(["'self'"]);
    expect(d["connect-src"]).toEqual(["'self'"]);
    for (const values of Object.values(d)) for (const v of values) expect(v).not.toMatch(/^(https?:|\*)/);
  });
  it("STORY-099: framing, plugins, base and form targets are closed; scripts need a per-request nonce", () => {
    const a = csp(call());
    expect(a["frame-ancestors"]).toEqual(["'none'"]);
    expect(a["object-src"]).toEqual(["'none'"]);
    expect(a["base-uri"]).toEqual(["'self'"]);
    expect(a["form-action"]).toEqual(["'self'"]);
    const nonce = (r: Response) => /'nonce-([^']+)'/.exec(r.headers.get("content-security-policy") ?? "")?.[1];
    const n1 = nonce(call());
    expect(n1).toBeTruthy();
    expect(n1).not.toBe(nonce(call()));
    expect(a["script-src"]).not.toContain("'unsafe-inline'");
  });
});
