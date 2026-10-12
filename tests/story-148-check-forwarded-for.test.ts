// @vitest-environment node
import { describe, expect, it } from "vitest";
import { scanForwardedFor, scanRepo } from "@/lib/build/check-forwarded-for";

// STORY-148: a fifteenth caller cannot forget. An AST walk (not a text grep: a comment naming the helper must not
// satisfy it, and a relay placed after the call must not either), and an empty scan is a failure.
const f = (text: string, path = "lib/x.ts") => scanForwardedFor([{ path, text }]);

describe("check:forwarded-for", () => {
  it("STORY-148 AC6: the real repo passes, and the scan is not vacuous", () => {
    const r = scanRepo();
    expect(r.problems).toEqual([]);
    expect(r.sites.length).toBeGreaterThanOrEqual(5);
  });

  it("STORY-148 AC6: an API call with the relay passes", () => {
    expect(f(`export async function a(){ const h = new Headers(await forwardedHeaders()); return upstream(new Request("http://x", {headers:h})); }`).problems).toEqual([]);
  });

  it("STORY-148 AC6: an API call with no relay fails", () => {
    expect(f(`export async function a(){ return upstream(new Request("http://x", {headers:new Headers()})); }`).problems).toHaveLength(1);
  });

  it("STORY-148 AC6: a comment naming the helper does not satisfy it", () => {
    expect(f(`export async function a(){ // forwardedHeaders\n return upstream(new Request("http://x")); }`).problems).toHaveLength(1);
  });

  it("STORY-148 AC6: a relay moved below the call does not satisfy it", () => {
    expect(f(`export async function a(){ const r = await upstream(new Request("http://x")); await forwardedHeaders(); return r; }`).problems).toHaveLength(1);
  });

  it("STORY-148 AC6: a raw server fetch to the API is a call site too", () => {
    expect(f(`export async function a(){ return fetch(process.env.NOMINARA_API_URL + "/v1/x"); }`).problems).toHaveLength(1);
  });

  it("STORY-148 AC6: a browser fetch of a same-origin path is not a call site", () => {
    expect(f(`"use client";\nexport async function a(){ return fetch("/api/auth/logout"); }`).sites).toHaveLength(0);
  });

  it("STORY-148 AC6: an empty scan is a failure", () => {
    expect(scanForwardedFor([]).problems.length).toBeGreaterThan(0);
  });
});
