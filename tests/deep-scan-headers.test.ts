import { beforeEach, describe, expect, it, vi } from "vitest";

/** NEW-A-9 AC1: runs the REAL lib/api/tracking against a recording client. */
const post = vi.fn(async (_path: string, _init?: { headers?: Record<string, string>; body?: unknown }) => ({
  data: { data: { run_id: "r1" } },
  response: new Response(null, { status: 200 }),
}));
vi.mock("@/lib/api/transport", async (orig) => ({
  ...(await orig<object>()),
  client: async () => ({ POST: post }),
  params: (path: object) => ({ params: { path } }),
}));

import * as tracking from "@/lib/api/tracking";

describe("NEW-A-9 AC1: the confirm request carries both guard headers", () => {
  beforeEach(() => post.mockClear());
  it("NEW-A-9 AC1: triggerDeepScan sends Idempotency-Key and X-Nominara-Confirmed-Credits with the figure shown", async () => {
    await tracking.triggerDeepScan("p1", 10);
    expect(post).toHaveBeenCalledTimes(1);
    const [path, init] = post.mock.calls[0]!;
    expect(path).toBe("/v1/projects/{id}/runs");
    expect(init!.headers!["X-Nominara-Confirmed-Credits"]).toBe("10");
    expect(init!.headers!["Idempotency-Key"]).toMatch(/^deep-scan-/);
  });
  it("NEW-A-9 AC1: a retry that passes its key reuses it; two fresh scans never share one", async () => {
    await tracking.triggerDeepScan("p1", 10, "k-1");
    await tracking.triggerDeepScan("p1", 10, "k-1");
    await tracking.triggerDeepScan("p1", 10);
    await tracking.triggerDeepScan("p1", 10);
    const keys = post.mock.calls.map((c) => c[1]!.headers!["Idempotency-Key"]);
    expect(keys[0]).toBe("k-1");
    expect(keys[1]).toBe("k-1");
    expect(keys[2]).not.toBe(keys[3]);
  });
});
