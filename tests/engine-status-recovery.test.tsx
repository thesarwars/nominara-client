import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * STORY-031 AC7/AC11 (review round 3) — the degraded/delayed warning driven through the REAL realtime path, in the order the
 * bridge actually handles an `engine.degraded` frame, with no hand-made invalidation and no back-dated push.
 *
 * Hazards, from the reviewer's trace of production:
 *  1. The frame's own status re-read must be able to overrule the push it was triggered by. A quota skip publishes
 *     `engine.degraded` while the catalog still says `active` with the breaker `open`: EC-06 stage 4, which reads "delayed".
 *  2. Nothing else re-reads the status on an open page (refetchOnWindowFocus is off app-wide, no recovery event exists), so a
 *     recovered engine must still be observed: a bounded re-read while any warning shows, and none while nothing does.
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

// The socket is the only thing faked: the bridge's own onEvent (applyEvent + the live-store write, in its own order) runs as is.
type Frame = { event: string; data: Record<string, unknown> };
let emit: (e: Frame) => void = () => {
  throw new Error("realtime not connected");
};
vi.mock("@/lib/realtime/connect", () => ({
  connectRealtime: (_ws: string, onEvent: (e: Frame) => void) => {
    emit = onEvent;
    return { close: () => undefined, joinProject: () => undefined, joinedProjects: () => new Set<string>() };
  },
}));

import { ProjectChrome } from "@/components/project/ProjectChrome";
import { RealtimeBridge } from "@/components/shell/RealtimeBridge";
import { STALE } from "@/lib/query/keys";
import { useLiveStore } from "@/lib/stores/useLiveStore";

let qc: QueryClient;
const page = (ui: ReactNode) => (
  <QueryClientProvider client={qc}>
    <RealtimeBridge ws="w1" />
    {ui}
  </QueryClientProvider>
);
const healthy = (engine_key: string): Entry => ({ engine_key, status: "active", circuit_state: "closed", unavailable_since: null });
const degradedFrame = (engine_key: string): Frame => ({ event: "engine.degraded", data: { engine_key, circuit_state: "open", since: "2026-10-26T09:00:00.000Z", affected_projects: 1 } });
const statusPip = () => screen.findByTitle("Run detail");
const pastOneInterval = () => act(() => vi.advanceTimersByTimeAsync(STALE.engineStatus + 1_000));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } });
  entries = [healthy("gemini"), healthy("chatgpt")];
  getEngineStatus.mockClear();
  useLiveStore.getState().reset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("STORY-031 AC7/AC11 · an engine.degraded frame, handled in the bridge's real order", () => {
  it("a quota skip on an engine the catalog still calls active settles on 'delayed' (EC-06 stage 4), not 'degraded'", async () => {
    render(page(<ProjectChrome><p>content</p></ProjectChrome>));
    await waitFor(() => expect(getEngineStatus).toHaveBeenCalledTimes(1));
    entries = [{ engine_key: "gemini", status: "active", circuit_state: "open", unavailable_since: "2026-10-26T09:00:00.000Z" }, healthy("chatgpt")];

    act(() => emit(degradedFrame("gemini")));

    await waitFor(() => expect(getEngineStatus).toHaveBeenCalledTimes(2)); // the frame's own re-read
    await waitFor(async () => expect(await statusPip()).toHaveTextContent("delayed — Gemini"));
    expect(await statusPip()).not.toHaveTextContent("degraded");
  });

  it("the engine recovers: with no reload, no further event and no manual invalidation, the warning clears", async () => {
    render(page(<ProjectChrome><p>content</p></ProjectChrome>));
    await waitFor(() => expect(getEngineStatus).toHaveBeenCalledTimes(1));
    entries = [{ engine_key: "gemini", status: "degraded", circuit_state: "open", unavailable_since: "2026-10-26T08:00:00.000Z" }, healthy("chatgpt")];
    act(() => emit(degradedFrame("gemini")));
    await waitFor(async () => expect(await statusPip()).toHaveTextContent("degraded — Gemini"));

    // The breaker closes and the ladder sets the engine back to `active`. The API sends nothing about it.
    entries = [healthy("gemini"), healthy("chatgpt")];
    await pastOneInterval();

    await waitFor(async () => expect(await statusPip()).toHaveTextContent("tracking"));
  });

  it("a 'delayed' engine from the first-paint read clears on recovery too, with no event at all", async () => {
    entries = [{ engine_key: "gemini", status: "active", circuit_state: "open", unavailable_since: "2026-10-26T08:50:00.000Z" }, healthy("chatgpt")];
    render(page(<ProjectChrome><p>content</p></ProjectChrome>));
    await waitFor(async () => expect(await statusPip()).toHaveTextContent("delayed — Gemini"));

    entries = [healthy("gemini"), healthy("chatgpt")];
    await pastOneInterval();

    await waitFor(async () => expect(await statusPip()).toHaveTextContent("tracking"));
  });

  it("control: while nothing shows a warning the status is not polled (the re-read is bounded to a visible warning)", async () => {
    render(page(<ProjectChrome><p>content</p></ProjectChrome>));
    await waitFor(() => expect(getEngineStatus).toHaveBeenCalledTimes(1));
    await pastOneInterval();
    await pastOneInterval();
    expect(getEngineStatus).toHaveBeenCalledTimes(1);
    expect(await statusPip()).toHaveTextContent("tracking");
  });

  it("once the warning has cleared, the re-reading stops: a recovered engine's stale push does not keep the page polling", async () => {
    render(page(<ProjectChrome><p>content</p></ProjectChrome>));
    await waitFor(() => expect(getEngineStatus).toHaveBeenCalledTimes(1));
    entries = [{ engine_key: "gemini", status: "degraded", circuit_state: "open", unavailable_since: "2026-10-26T08:00:00.000Z" }, healthy("chatgpt")];
    act(() => emit(degradedFrame("gemini")));
    await waitFor(async () => expect(await statusPip()).toHaveTextContent("degraded — Gemini"));
    entries = [healthy("gemini"), healthy("chatgpt")];
    await pastOneInterval();
    await waitFor(async () => expect(await statusPip()).toHaveTextContent("tracking"));
    const reads = getEngineStatus.mock.calls.length;

    await pastOneInterval();
    await pastOneInterval();

    expect(getEngineStatus).toHaveBeenCalledTimes(reads);
  });

  it("control: when the frame's re-read fails, the push still shows the warning", async () => {
    render(page(<ProjectChrome><p>content</p></ProjectChrome>));
    await waitFor(() => expect(getEngineStatus).toHaveBeenCalledTimes(1));
    getEngineStatus.mockImplementationOnce(async () => {
      throw new Error("status read failed");
    });

    act(() => emit(degradedFrame("gemini")));

    await waitFor(() => expect(getEngineStatus).toHaveBeenCalledTimes(2));
    await waitFor(async () => expect(await statusPip()).toHaveTextContent("degraded — Gemini"));
  });
});
