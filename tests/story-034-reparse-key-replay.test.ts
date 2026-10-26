// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** STORY-034: the silent 401 refresh replays the SAME request, so a re-parse retried after a refresh carries the same Idempotency-Key. */
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [{ name: "__Host-nominara-refresh", value: "R1" }],
    get: (n: string) => (n === "__Host-nominara-refresh" ? { name: n, value: "R1" } : undefined),
    set: vi.fn(),
  }),
}));

const meta = { request_id: "r", scoring_version: "v1", computed_at: "2026-10-01T00:00:00Z" };
const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.resetModules();
});
afterEach(() => vi.unstubAllGlobals());

it("STORY-034-E: after a token_expired refresh the replayed re-parse reuses the first attempt's Idempotency-Key", async () => {
  const refreshed = new Headers();
  refreshed.append("set-cookie", "__Host-nominara-access=A2; Max-Age=900; Path=/; HttpOnly; Secure; SameSite=Lax");
  refreshed.append("set-cookie", "__Host-nominara-refresh=R2; Max-Age=2592000; Path=/; HttpOnly; Secure; SameSite=Lax");
  fetchMock
    .mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: "token_expired", message: "x", request_id: "r" } }), { status: 401, headers: { "content-type": "application/problem+json" } }))
    .mockResolvedValueOnce(new Response(null, { status: 200, headers: refreshed }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ data: { result_id: "r1", scoring_version: "v2", changed: false, credits_charged: 0, before: {}, after: {} }, meta }), { status: 200, headers: { "content-type": "application/json" } }));
  const { resetRefreshFlights } = await import("@/lib/session/refresh");
  resetRefreshFlights();
  const { reparseResult } = await import("@/lib/api/prompts");
  const r = await reparseResult("r1");
  expect(r.ok).toBe(true);
  expect(fetchMock).toHaveBeenCalledTimes(3);
  const first = (fetchMock.mock.calls[0]![0] as Request).headers.get("idempotency-key");
  const replay = (fetchMock.mock.calls[2]![0] as Request).headers.get("idempotency-key");
  expect(first).toMatch(/^reparse-/);
  expect(replay).toBe(first);
});
