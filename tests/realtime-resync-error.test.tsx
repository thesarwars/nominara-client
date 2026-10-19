import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RealtimeBridge } from "@/components/shell/RealtimeBridge";
import { qk } from "@/lib/query/keys";
import { applyEvent } from "@/lib/query/realtime-map";
import { useLiveStore } from "@/lib/stores/useLiveStore";

/** STORY-123 scenarios 1-6. Seeds a cache, fires a frame, reads which entries were marked stale. */
const WS = "w1";
const resync = (scope: "socket" | "project", project_id: string | null) => ({ event: "resync", data: { reason: "rate_limited", scope, project_id } });

function seeded() {
  const qc = new QueryClient();
  const keys = {
    wallet: qk.wallet(WS),
    summary: qk.summary(WS),
    projects: qk.projects(WS),
    p1Score: qk.scorecards(WS, "p1"),
    p1Tasks: qk.tasks(WS, "p1"),
    p2Score: qk.scorecards(WS, "p2"),
    otherWs: qk.wallet("w2"),
  };
  for (const k of Object.values(keys)) qc.setQueryData(k, { seeded: true });
  const stale = () => Object.entries(keys).filter(([, k]) => qc.getQueryState(k)?.isInvalidated).map(([n]) => n).sort();
  return { qc, stale };
}

describe("STORY-123: resync refetches exactly the scope the gateway named", () => {
  it("STORY-123 #1: scope=project for the joined project invalidates that project's keys only", () => {
    const { qc, stale } = seeded();
    applyEvent(qc, WS, resync("project", "p1"), { projectId: "p1" });
    expect(stale()).toEqual(["p1Score", "p1Tasks"]);
  });
  it("STORY-123 #2: scope=socket invalidates the workspace and the joined project, never another workspace", () => {
    const { qc, stale } = seeded();
    applyEvent(qc, WS, resync("socket", null), { projectId: "p1" });
    expect(stale()).toEqual(["p1Score", "p1Tasks", "p2Score", "projects", "summary", "wallet"]);
  });
  it("STORY-123 #3: a resync naming a project the client is not in invalidates nothing", () => {
    const { qc, stale } = seeded();
    applyEvent(qc, WS, resync("project", "p2"), { projectId: "p1" });
    applyEvent(qc, WS, resync("project", "p2"), { projectId: null });
    applyEvent(qc, WS, resync("project", null), { projectId: "p1" });
    expect(stale()).toEqual([]);
  });
  it("STORY-123 #4: a resync arriving after a switch cleared the cache drops, and resurrects nothing", () => {
    const { qc } = seeded();
    qc.clear(); // the switch: cache reset, route back to "/" so no project is joined
    applyEvent(qc, WS, resync("project", "p1"), { projectId: null });
    applyEvent(qc, WS, resync("socket", null), { projectId: null });
    expect(qc.getQueryCache().getAll()).toHaveLength(0);
  });
});

// A fake socket.io: records options and listeners; reconnection is observable on io.opts.
const sockets: FakeSocket[] = [];
class FakeSocket {
  listeners = new Map<string, (d?: unknown) => void>();
  io = { opts: { reconnection: true } as { reconnection: boolean } };
  disconnected = false;
  connectCalls = 0;
  on(n: string, f: (d?: unknown) => void) {
    this.listeners.set(n, f);
    return this;
  }
  emit_(n: string, d?: unknown) {
    this.listeners.get(n)?.(d);
  }
  disconnect() {
    this.disconnected = true;
    this.emit_("disconnect", "io client disconnect");
    return this;
  }
  connect() {
    this.connectCalls++;
    return this;
  }
}
vi.mock("socket.io-client", () => ({ io: vi.fn(() => { const s = new FakeSocket(); sockets.push(s); return s; }) }));
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));
let path = "/p/p1/overview";
vi.mock("next/navigation", () => ({ usePathname: () => path }));

describe("STORY-123: error (4403) ends the socket instead of looping it", () => {
  beforeEach(() => {
    sockets.length = 0;
    path = "/p/p1/overview";
    vi.stubEnv("NEXT_PUBLIC_NOMINARA_GATEWAY_URL", "https://gw.test");
    vi.useFakeTimers();
    useLiveStore.setState({ connection: "offline" });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });
  const mount = (qc = new QueryClient()) =>
    render(
      <QueryClientProvider client={qc}>
        <RealtimeBridge ws={WS} />
      </QueryClientProvider>,
    );

  it("STORY-123 #5: error 4403 tears the socket down, state offline, reconnection off", () => {
    mount();
    const s = sockets[0]!;
    s.emit_("connect");
    expect(useLiveStore.getState().connection).toBe("live");
    s.emit_("error", { close_code: 4403, reason: "forbidden" });
    expect(s.disconnected).toBe(true);
    expect(s.io.opts.reconnection).toBe(false);
    expect(useLiveStore.getState().connection).toBe("offline");
  });
  it("STORY-123 #5: the disconnect the teardown causes does not degrade the pip to polling", () => {
    mount();
    const s = sockets[0]!;
    s.emit_("error", { close_code: 4403, reason: null });
    s.emit_("disconnect", "io server disconnect");
    s.emit_("connect_error", new Error("x"));
    expect(useLiveStore.getState().connection).toBe("offline");
  });
  it("STORY-123 #6: time passing after a 4403 produces no reconnect attempt", () => {
    mount();
    const s = sockets[0]!;
    s.emit_("error", { close_code: 4403, reason: null });
    vi.advanceTimersByTime(10 * 60_000);
    expect(sockets).toHaveLength(1);
    expect(s.connectCalls).toBe(0);
    expect(useLiveStore.getState().connection).toBe("offline");
  });
  it("STORY-123 #1: through the bridge, a project resync follows the route's project and navigating does not reconnect", () => {
    const qc = seeded().qc;
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <RealtimeBridge ws={WS} />
      </QueryClientProvider>,
    );
    path = "/p/p2/overview";
    rerender(
      <QueryClientProvider client={qc}>
        <RealtimeBridge ws={WS} />
      </QueryClientProvider>,
    );
    expect(sockets).toHaveLength(1);
    sockets[0]!.emit_("resync", { reason: "rate_limited", scope: "project", project_id: "p1" });
    expect(qc.getQueryState(qk.scorecards(WS, "p1"))?.isInvalidated).toBe(false);
    sockets[0]!.emit_("resync", { reason: "rate_limited", scope: "project", project_id: "p2" });
    expect(qc.getQueryState(qk.scorecards(WS, "p2"))?.isInvalidated).toBe(true);
  });
});
