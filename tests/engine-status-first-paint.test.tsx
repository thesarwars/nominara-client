import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * STORY-031 AC7 ("a degraded engine renders with a warning wherever it appears") and AC11 ("health state feeds ... the per-engine
 * status surface, so a customer can distinguish a platform problem from a vendor problem"), customer-facing half.
 *
 * `engine.degraded` is published only from the capture path, and only to a workspace that has a cell skipped. Once the engine is
 * degraded the planner excludes it, so new runs never skip a cell on it and never emit the event again. A workspace with no cell
 * in flight on that engine, or anyone who reloads, would never see the warning from the event alone. So the pip reads
 * GET /v1/engines/status on first paint (and on a workspace switch: the key is workspace-scoped and the switch clears the cache),
 * merged with the realtime event.
 */
vi.mock("next/navigation", () => ({
  usePathname: () => "/p/alpha/overview",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams("tf=30d"),
  useParams: () => ({ project: "alpha" }),
}));
const ok = <T,>(data: T) => ({ ok: true as const, status: 200, data, wallet: null });
const ent = (v: unknown) => ({ value: v, live: true });
vi.mock("@/lib/api/session", () => ({
  getMe: vi.fn(async () => ok({ active_workspace_id: "w1", timezone: "UTC", persona: null, user: { name: "Ada Lovelace", email: "ada@x.test" } })),
  getEntitlements: vi.fn(async () => ok({ entitlements: { "projects.max": ent(5), "share_links.enabled": ent(true), "integrations.gsc": ent(true) } })),
  getWallet: vi.fn(async () => ok({ available: 1462, reserved: 0, expiring_soon: null })),
  getAccessGrants: vi.fn(async () => ok([])),
  listWorkspaces: vi.fn(async () => ok([{ workspace_id: "w1", name: "Acme", plan_key: "growth", relationship: "owner", role: "owner" }])),
}));
vi.mock("@/lib/api/projects", () => ({
  listProjects: vi.fn(async () => ok([{ id: "alpha", slug: "alpha", name: "Alpha", status: "active", discovery_status: "done", root_domain: "alpha.com", visibility_blended: 40, open_task_count: 0, created_at: "2026-01-01T00:00:00Z", sparkline_30d: [] }])),
}));
vi.mock("@/lib/api/workspaces", () => ({
  getActionItems: vi.fn(async () => ok({ items: [], next: null })),
  getWorkspaceSummary: vi.fn(async () => ok({ engines: [] })),
}));

type Entry = { engine_key: string; status: "active" | "degraded" | "disabled" | "beta"; circuit_state: "closed" | "open" | "half_open"; unavailable_since: string | null };
let entries: Entry[] = [];
const getEngineStatus = vi.fn(async () =>
  ok({
    engines: entries.map((e) => ({ ...e, window_minutes: 60, attempts: 0, successes: 0, blocks: 0, timeouts: 0, rate_limited: 0, p50_latency_ms: null, p95_latency_ms: null })),
    generated_at: "2026-10-26T09:00:00.000Z",
  }),
);
vi.mock("@/lib/api/engines", () => ({ getEngineStatus: () => getEngineStatus() }));

import { ProjectChrome } from "@/components/project/ProjectChrome";
import { useLiveStore } from "@/lib/stores/useLiveStore";

let qc: QueryClient;
const wrap = (ui: ReactNode) => <QueryClientProvider client={qc}>{ui}</QueryClientProvider>;
const healthy = (engine_key: string): Entry => ({ engine_key, status: "active", circuit_state: "closed", unavailable_since: null });

beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  entries = [healthy("gemini"), healthy("chatgpt")];
  getEngineStatus.mockClear();
  useLiveStore.getState().reset();
});
afterEach(cleanup);

const statusPip = () => screen.findByTitle("Run detail");

describe("STORY-031 AC7/AC11 · the degraded warning is there on first paint, without any realtime event", () => {
  it("an engine the API reports `degraded` renders the warning with no engine.degraded event received", async () => {
    entries = [{ engine_key: "gemini", status: "degraded", circuit_state: "open", unavailable_since: "2026-10-26T08:00:00.000Z" }, healthy("chatgpt")];
    render(wrap(<ProjectChrome><p>content</p></ProjectChrome>));
    await waitFor(async () => expect(await statusPip()).toHaveTextContent("degraded — Gemini"));
    expect(useLiveStore.getState().degradedEngines).toEqual({});
  });

  // EC-06: the warning belongs to stage 5 (`degraded`). At stage 4 the breaker is open and cells are re-queued with a delay, not
  // lost, so an open breaker on an engine the catalog still calls `active` reads "delayed", never "degraded" (review round 2).
  it("an engine whose breaker is open (still `active` in the catalog) reads `delayed`, not `degraded` (EC-06 stage 4)", async () => {
    entries = [{ engine_key: "gemini", status: "active", circuit_state: "open", unavailable_since: "2026-10-26T08:50:00.000Z" }, healthy("chatgpt")];
    render(wrap(<ProjectChrome><p>content</p></ProjectChrome>));
    await waitFor(async () => expect(await statusPip()).toHaveTextContent("delayed — Gemini"));
    expect(await statusPip()).not.toHaveTextContent("degraded");
  });

  it("all engines healthy: no warning (control)", async () => {
    render(wrap(<ProjectChrome><p>content</p></ProjectChrome>));
    await waitFor(() => expect(getEngineStatus).toHaveBeenCalled());
    expect(await statusPip()).toHaveTextContent("tracking");
  });

  it("a realtime event still shows the warning when the read says healthy (the two are merged)", async () => {
    render(wrap(<ProjectChrome><p>content</p></ProjectChrome>));
    await waitFor(() => expect(getEngineStatus).toHaveBeenCalled());
    act(() => useLiveStore.getState().setEngineDegraded("chatgpt", "2026-10-26T09:01:00.000Z"));
    await waitFor(async () => expect(await statusPip()).toHaveTextContent("degraded — ChatGPT"));
  });

  it("a workspace switch (store reset + cache clear, as the shell does) reads the status again and no stale warning survives", async () => {
    entries = [{ engine_key: "gemini", status: "degraded", circuit_state: "open", unavailable_since: "2026-10-26T08:00:00.000Z" }, healthy("chatgpt")];
    const view = render(wrap(<ProjectChrome><p>content</p></ProjectChrome>));
    await waitFor(async () => expect(await statusPip()).toHaveTextContent("degraded — Gemini"));
    act(() => useLiveStore.getState().setEngineDegraded("chatgpt", "2026-10-26T09:01:00.000Z"));
    await waitFor(async () => expect(await statusPip()).toHaveTextContent("ChatGPT"));
    const readsBefore = getEngineStatus.mock.calls.length;

    // The switch: useSwitchWorkspace clears the whole cache and navigates; RealtimeBridge resets the live store on the new ws.
    entries = [healthy("gemini"), healthy("chatgpt")];
    view.unmount();
    act(() => {
      useLiveStore.getState().reset();
      qc.clear();
    });
    render(wrap(<ProjectChrome><p>content</p></ProjectChrome>));

    await waitFor(() => expect(getEngineStatus.mock.calls.length).toBeGreaterThan(readsBefore));
    await waitFor(async () => expect(await statusPip()).toHaveTextContent("tracking"));
    expect(await statusPip()).not.toHaveTextContent("degraded");
  });
});

/**
 * Recovery (review round 2). The API publishes no recovery event: `engine.degraded` is only sent when a cell is skipped, always with
 * `circuit_state: "open"`, and nothing sends `closed`. So the realtime push may not outlive a status read fetched AFTER it: once a
 * newer read reports the engine healthy, the warning goes. A read from before the push still loses to it (test above).
 */
describe("STORY-031 AC11 · the warning clears when the engine recovers, without a reload", () => {
  it("push received, then a newer status read reports the engine healthy: the warning disappears", async () => {
    entries = [{ engine_key: "gemini", status: "degraded", circuit_state: "open", unavailable_since: "2026-10-26T08:00:00.000Z" }, healthy("chatgpt")];
    render(wrap(<ProjectChrome><p>content</p></ProjectChrome>));
    await waitFor(async () => expect(await statusPip()).toHaveTextContent("degraded — Gemini"));
    act(() => useLiveStore.getState().setEngineDegraded("gemini", "2026-10-26T08:00:00.000Z", Date.now() - 1));

    // The breaker closes and the ladder sets the engine back to `active`; the next read (here, the event's own re-read) says so.
    entries = [healthy("gemini"), healthy("chatgpt")];
    await act(() => qc.invalidateQueries({ queryKey: ["ws", "w1", "engine-status"] }));

    await waitFor(async () => expect(await statusPip()).toHaveTextContent("tracking"));
  });

  it("control: a push received AFTER the latest read still shows, even though that read said healthy", async () => {
    render(wrap(<ProjectChrome><p>content</p></ProjectChrome>));
    await waitFor(() => expect(getEngineStatus).toHaveBeenCalled());
    const readAt = qc.getQueryState(["ws", "w1", "engine-status"])!.dataUpdatedAt;
    act(() => useLiveStore.getState().setEngineDegraded("gemini", "2026-10-26T09:01:00.000Z", readAt + 1));
    await waitFor(async () => expect(await statusPip()).toHaveTextContent("degraded — Gemini"));
  });
});
