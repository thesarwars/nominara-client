import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RealtimeBridge } from "@/components/shell/RealtimeBridge";
import { useShell, useSwitchWorkspace } from "@/components/shell/useShell";
import { qk } from "@/lib/query/keys";
import { getLiveRuns } from "@/lib/realtime/live-runs";
import { useLiveStore } from "@/lib/stores/useLiveStore";

/**
 * STORY-125 scenario 5 / AC4. The hazard: a realtime frame from the OLD workspace's socket landing
 * while the switch is in flight must not leave an old-tenant notice, run or degraded-engine flag in the
 * live store of the NEW workspace. The harness mounts the bridge exactly the way AppShell does
 * (`{ws && <RealtimeBridge ws={ws} />}`, ws from /me), so teardown and re-subscribe are the real ones.
 */
const log: string[] = [];
class FakeSocket {
  static all: FakeSocket[] = [];
  listeners = new Map<string, (d?: unknown) => void>();
  io = { opts: { reconnection: true } };
  closed = false;
  n = FakeSocket.all.length + 1;
  constructor() {
    FakeSocket.all.push(this);
    log.push(`open#${this.n}`);
  }
  on(name: string, f: (d?: unknown) => void) {
    this.listeners.set(name, f);
    return this;
  }
  // models socket.io-client: after disconnect() the socket is unsubscribed and delivers nothing
  deliver(name: string, d?: unknown) {
    if (!this.closed) this.listeners.get(name)?.(d);
  }
  /** A frame already handed to the page before the socket closed: the listener fires even though disconnect() ran. */
  deliverQueued(name: string, d?: unknown) {
    this.listeners.get(name)?.(d);
  }
  disconnect() {
    if (this.closed) return this;
    this.closed = true;
    log.push(`close#${this.n}`);
    this.listeners.get("disconnect")?.("io client disconnect");
    return this;
  }
}
vi.mock("socket.io-client", () => ({ io: vi.fn(() => new FakeSocket()) }));
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));

let active = "w1";
let onRefresh: () => void = () => {};
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: () => { onRefresh(); h.rerender(); }, replace: vi.fn() }), usePathname: () => "/" }));
vi.mock("@/lib/api/session", () => ({
  getMe: vi.fn(async () => ({ ok: true, status: 200, data: { active_workspace_id: active }, wallet: null })),
  getEntitlements: vi.fn(async () => ({ ok: true, status: 200, data: { entitlements: [] }, wallet: null })),
  getWallet: vi.fn(async () => ({ ok: true, status: 200, data: null, wallet: null })),
  getAccessGrants: vi.fn(async () => ({ ok: true, status: 200, data: [], wallet: null })),
  listWorkspaces: vi.fn(async () => ({ ok: true, status: 200, data: [], wallet: null })),
}));
vi.mock("@/lib/api/projects", () => ({ listProjects: vi.fn(async () => ({ ok: true, status: 200, data: [], wallet: null })) }));

let qc: QueryClient;
const h: { go: (id: string) => Promise<boolean>; rerender: () => void } = { go: async () => false, rerender: () => {} };
// The observers of a cleared cache only re-evaluate when their component renders again — which in the app is
// router.push/refresh re-rendering the tree. The harness models that with a forced render after refresh().
function Harness() {
  const [, tick] = useState(0);
  const { ws } = useShell();
  const sw = useSwitchWorkspace();
  useEffect(() => {
    h.go = sw;
    h.rerender = () => tick((n) => n + 1);
  });
  return <>{ws ? <RealtimeBridge ws={ws} /> : null}<span data-testid="ws">{ws ?? "none"}</span></>;
}
const frame = (n: number, name: string, data: Record<string, unknown>) => FakeSocket.all[n - 1]!.deliver(name, data);

beforeEach(() => {
  FakeSocket.all.length = 0;
  log.length = 0;
  active = "w1";
  onRefresh = () => {};
  vi.stubEnv("NEXT_PUBLIC_NOMINARA_GATEWAY_URL", "https://gw.test");
  useLiveStore.getState().reset();
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const mount = async () => {
  render(<QueryClientProvider client={qc}><Harness /></QueryClientProvider>);
  await waitFor(() => expect(screen.getByTestId("ws")).toHaveTextContent("w1"));
  await waitFor(() => expect(FakeSocket.all).toHaveLength(1));
};

describe("STORY-125 #5: the switch's ordering and the old socket's frames", () => {
  it("STORY-125 #5: POST, then cache clear, then the old socket closes, then a new one opens — in that order", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { log.push("post"); active = "w2"; return new Response("{}", { status: 200 }); }));
    const clear = qc.clear.bind(qc);
    qc.clear = () => { log.push("clear"); clear(); };
    await mount();
    log.length = 0;
    await act(async () => void (await h.go("w2")));
    await waitFor(() => expect(screen.getByTestId("ws")).toHaveTextContent("w2"));
    await waitFor(() => expect(log).toContain("open#2"));
    expect(log).toEqual(["post", "clear", "close#1", "open#2"]);
  });

  it("STORY-125 #5: a frame from the OLD workspace in the instant between the cache clear and the teardown leaves nothing in the NEW workspace's live state", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { active = "w2"; return new Response("{}", { status: 200 }); }));
    // router.refresh() runs synchronously after qc.clear(), before React has re-rendered: the window.
    onRefresh = () => {
      frame(1, "run.completed", { run_id: "r-old", project_id: "p-old", captured: 9 });
      frame(1, "credits.depleted", {});
      frame(1, "engine.degraded", { engine_key: "gemini", circuit_state: "open", since: "2026-01-01T00:00:00Z" });
    };
    await mount();
    await act(async () => void (await h.go("w2")));
    await waitFor(() => expect(screen.getByTestId("ws")).toHaveTextContent("w2"));
    await waitFor(() => expect(FakeSocket.all).toHaveLength(2));
    const s = useLiveStore.getState();
    expect(s.notices).toEqual([]);
    expect(getLiveRuns(qc, "w2")).toEqual({});
    // ...and no row of the old tenant (its live run) was written into the cache the switch had just emptied.
    expect(qc.getQueryData(qk.liveRuns("w1"))).toBeUndefined();
    expect(s.degradedEngines).toEqual({});
  });

  it("STORY-125 #5: a frame already queued on the old socket when it closed cannot reach the new workspace's cache or live state", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { active = "w2"; return new Response("{}", { status: 200 }); }));
    await mount();
    await act(async () => void (await h.go("w2")));
    await waitFor(() => expect(FakeSocket.all).toHaveLength(2));
    qc.setQueryData(qk.wallet("w2"), { available: 5 });
    const old = FakeSocket.all[0]!;
    old.deliverQueued("run.completed", { run_id: "r-old", project_id: "p-old", captured: 9 });
    old.deliverQueued("credits.depleted", {});
    old.deliverQueued("credits.debited", { available_after: 1 });
    old.deliverQueued("run.progress", { run_id: "r-old", project_id: "p-old", pct: 50, eta_ms: null });
    // A resync is the one frame that invalidates broadly. Both scopes, on the closed socket: the drop must be the transport's
    // (the `terminated` guard), so seed the OLD workspace's keys too: a guard-less handler would invalidate those.
    qc.setQueryData(qk.summary("w2"), { seeded: true });
    qc.setQueryData(qk.projects("w2"), []);
    qc.setQueryData(qk.wallet("w1"), { seeded: true });
    qc.setQueryData(qk.summary("w1"), { seeded: true });
    old.deliverQueued("resync", { reason: "rate_limited", scope: "socket", project_id: null });
    old.deliverQueued("resync", { reason: "rate_limited", scope: "project", project_id: "p-old" });
    const stale = [qk.wallet("w2"), qk.summary("w2"), qk.projects("w2"), qk.wallet("w1"), qk.summary("w1")].filter((k) => qc.getQueryState(k)?.isInvalidated);
    expect(stale).toEqual([]);
    const s = useLiveStore.getState();
    expect(s.notices).toEqual([]);
    expect(getLiveRuns(qc, "w2")).toEqual({});
    // ...and no row of the old tenant (its live run) was written into the cache the switch had just emptied.
    expect(qc.getQueryData(qk.liveRuns("w1"))).toBeUndefined();
    expect(qc.getQueryData(qk.wallet("w2"))).toEqual({ available: 5 });
    expect(qc.getQueryState(qk.wallet("w2"))?.isInvalidated).toBe(false);
  });
});
