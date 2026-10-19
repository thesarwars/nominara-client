import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RealtimeBridge } from "@/components/shell/RealtimeBridge";
import { qk } from "@/lib/query/keys";
import { applyEvent } from "@/lib/query/realtime-map";
import { getLiveRuns, setLiveRun } from "@/lib/realtime/live-runs";
import { useLiveStore } from "@/lib/stores/useLiveStore";

/** STORY-123 scenarios 1-6. Seeds a cache, fires a frame, reads which entries were marked stale. */
const WS = "w1";
// The gateway speaks UUIDs; the route speaks slugs (app/(dashboard)/p/[project]). The shell's project list maps one to the other.
const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";
const PROJECTS = [
  { id: P1, slug: "hubspot-crm" },
  { id: P2, slug: "acme-app" },
];
const ctx = (...ids: string[]) => ({ joinedProjects: new Set(ids) });
const resync = (scope: "socket" | "project", project_id: string | null) => ({ event: "resync", data: { reason: "rate_limited", scope, project_id } });

function seeded() {
  const qc = new QueryClient();
  const keys = {
    wallet: qk.wallet(WS),
    summary: qk.summary(WS),
    projects: qk.projects(WS),
    p1Score: qk.scorecards(WS, P1),
    p1Tasks: qk.tasks(WS, P1),
    p2Score: qk.scorecards(WS, P2),
    otherWs: qk.wallet("w2"),
  };
  for (const k of Object.values(keys)) qc.setQueryData(k, { seeded: true });
  qc.setQueryData(keys.projects, PROJECTS);
  const stale = () => Object.entries(keys).filter(([, k]) => qc.getQueryState(k)?.isInvalidated).map(([n]) => n).sort();
  return { qc, stale };
}

describe("STORY-123: resync refetches exactly the scope the gateway named", () => {
  it("STORY-123 #1: scope=project for the joined project invalidates that project's keys only", () => {
    const { qc, stale } = seeded();
    applyEvent(qc, WS, resync("project", P1), ctx(P1));
    expect(stale()).toEqual(["p1Score", "p1Tasks"]);
  });
  it("STORY-123 #2: scope=socket invalidates the workspace-level keys and the JOINED project, never an unjoined project or another workspace", () => {
    const { qc, stale } = seeded();
    applyEvent(qc, WS, resync("socket", null), ctx(P1));
    // p2Score is a project this socket never joined: the gateway cannot have dropped a frame for it.
    expect(stale()).toEqual(["p1Score", "p1Tasks", "projects", "summary", "wallet"]);
  });
  it("STORY-123 #2: scope=socket with no project joined invalidates no project key at all", () => {
    const { qc, stale } = seeded();
    applyEvent(qc, WS, resync("socket", null), ctx());
    expect(stale()).toEqual(["projects", "summary", "wallet"]);
  });
  it("STORY-123 #3: a resync naming a project the client is not in invalidates nothing", () => {
    const { qc, stale } = seeded();
    applyEvent(qc, WS, resync("project", P2), ctx(P1));
    applyEvent(qc, WS, resync("project", P2), ctx());
    applyEvent(qc, WS, resync("project", null), ctx(P1));
    expect(stale()).toEqual([]);
  });
  it("STORY-123 #4: a resync from the OLD workspace's socket, applied after a switch repopulated the cache, touches nothing of the new workspace", () => {
    const qc = new QueryClient();
    qc.setQueryData(qk.scorecards("w1", P1), { seeded: true });
    qc.clear(); // the switch: cache reset
    const fresh = [qk.wallet("w2"), qk.summary("w2"), qk.scorecards("w2", P1), qk.tasks("w2", P1)];
    for (const k of fresh) qc.setQueryData(k, { seeded: true });
    applyEvent(qc, "w1", resync("socket", null), ctx(P1));
    applyEvent(qc, "w1", resync("project", P1), ctx(P1));
    expect(fresh.filter((k) => qc.getQueryState(k)?.isInvalidated)).toEqual([]);
  });
});

// A fake socket.io that models the two Manager behaviours the app relies on: a client-side disconnect()
// sets skipReconnect, and a transport drop reconnects after a delay unless reconnection is off or skipReconnect is set.
const sockets: FakeSocket[] = [];
type Ack = (r: { joined: boolean }) => void;
class FakeSocket {
  listeners = new Map<string, (d?: unknown) => void>();
  emitted: { name: string; data: unknown; ack?: Ack }[] = [];
  private _reconnection = true;
  private skipReconnect = false;
  disconnected = false;
  reconnects = 0;
  /** Manual connect() calls: how the app opens a fresh handshake after the gateway closed the socket. */
  connects = 0;
  io = {
    reconnection: (v?: boolean) => {
      if (v === undefined) return this._reconnection;
      this._reconnection = v;
      return this.io;
    },
  };
  on(n: string, f: (d?: unknown) => void) {
    this.listeners.set(n, f);
    return this;
  }
  emit(name: string, data?: unknown, ack?: Ack) {
    this.emitted.push({ name, data, ack });
    return this;
  }
  fire(n: string, d?: unknown) {
    this.listeners.get(n)?.(d);
  }
  disconnect() {
    this.disconnected = true;
    this.skipReconnect = true;
    this.fire("disconnect", "io client disconnect");
    return this;
  }
  connect() {
    this.connects++;
    this.disconnected = false;
    this.skipReconnect = false;
    return this;
  }
  /** The network drops: what the Manager does next is the part under test. */
  transportDrop() {
    this.fire("disconnect", "transport close");
    if (this._reconnection && !this.skipReconnect) {
      setTimeout(() => {
        this.reconnects++;
        this.fire("connect");
      }, 1000);
    }
  }
  sent = (name: string) => this.emitted.filter((e) => e.name === name);
  /** Answer the n-th emission of `name`. */
  ack = (name: string, reply: { joined: boolean }, n = 0) => this.sent(name)[n]!.ack!(reply);
}
vi.mock("socket.io-client", () => ({ io: vi.fn(() => { const s = new FakeSocket(); sockets.push(s); return s; }) }));
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));
let path = "/p/hubspot-crm/overview";
vi.mock("next/navigation", () => ({ usePathname: () => path }));

describe("STORY-123: error (4403) ends the socket instead of looping it", () => {
  beforeEach(() => {
    sockets.length = 0;
    path = "/p/hubspot-crm/overview";
    vi.stubEnv("NEXT_PUBLIC_NOMINARA_GATEWAY_URL", "https://gw.test");
    vi.useFakeTimers();
    useLiveStore.setState({ connection: "offline" });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });
  const tree = (qc: QueryClient) => (
    <QueryClientProvider client={qc}>
      <RealtimeBridge ws={WS} />
    </QueryClientProvider>
  );
  const withProjects = () => {
    const qc = new QueryClient();
    qc.setQueryData(qk.projects(WS), PROJECTS);
    qc.setQueryData(qk.me(), { active_workspace_id: WS });
    return qc;
  };
  const mount = (qc = withProjects()) => render(tree(qc));
  /** Connect and have the gateway accept the workspace and the route's project. */
  const joinedSocket = () => {
    const s = sockets[0]!;
    s.fire("connect");
    s.ack("join:workspace", { joined: true });
    s.ack("join:project", { joined: true });
    return s;
  };

  it("STORY-123 #5: error 4403 tears the socket down, state offline, reconnection off (read through the Manager API)", () => {
    mount();
    const s = sockets[0]!;
    s.fire("connect");
    expect(useLiveStore.getState().connection).toBe("live");
    s.fire("error", { close_code: 4403, reason: "forbidden" });
    expect(s.disconnected).toBe(true);
    expect(s.io.reconnection()).toBe(false);
    expect(useLiveStore.getState().connection).toBe("offline");
  });
  it("STORY-123 #5: the disconnect the teardown causes does not degrade the pip to polling", () => {
    mount();
    const s = sockets[0]!;
    s.fire("error", { close_code: 4403, reason: null });
    s.fire("disconnect", "io server disconnect");
    s.fire("connect_error", new Error("x"));
    expect(useLiveStore.getState().connection).toBe("offline");
  });
  it("STORY-123 #6: a transport drop after a 4403 does not reconnect, however long we wait", () => {
    mount();
    const s = sockets[0]!;
    s.fire("connect");
    s.fire("error", { close_code: 4403, reason: null });
    s.transportDrop();
    vi.advanceTimersByTime(10 * 60_000);
    expect(s.reconnects).toBe(0);
    expect(sockets).toHaveLength(1);
    expect(useLiveStore.getState().connection).toBe("offline");
  });
  it("STORY-123 #6 (control): without a 4403 the same transport drop does reconnect, so the test above can fail", () => {
    mount();
    const s = sockets[0]!;
    s.fire("connect");
    s.transportDrop();
    vi.advanceTimersByTime(2000);
    expect(s.reconnects).toBe(1);
  });

  it("STORY-123 AC4: a membership_changed 4403 re-authorises once: one fresh connect, then the rooms are re-joined", () => {
    mount();
    const s = joinedSocket();
    s.fire("error", { close_code: 4403, reason: "membership_changed" });
    expect(s.connects).toBe(1);
    expect(s.io.reconnection()).toBe(true);
    expect(useLiveStore.getState().connection).not.toBe("offline");
    s.fire("connect"); // the new handshake
    expect(s.sent("join:workspace")).toHaveLength(2);
    s.ack("join:workspace", { joined: true }, 1);
    expect(s.sent("join:project").map((e) => e.data)).toEqual([{ project_id: P1 }, { project_id: P1 }]);
    expect(useLiveStore.getState().connection).toBe("live");
  });
  it("STORY-123 AC4: a second refusal on that re-join is terminal: offline, no further reconnect", () => {
    mount();
    const s = joinedSocket();
    s.fire("error", { close_code: 4403, reason: "membership_changed" });
    s.fire("connect");
    s.fire("error", { close_code: 4403, reason: "membership_changed" }); // still refused before the join was accepted
    s.transportDrop();
    vi.advanceTimersByTime(10 * 60_000);
    expect(s.connects).toBe(1);
    expect(s.reconnects).toBe(0);
    expect(s.io.reconnection()).toBe(false);
    expect(useLiveStore.getState().connection).toBe("offline");
  });
  it("STORY-123 AC4: a {joined:false} on the re-join after membership_changed is terminal", () => {
    mount();
    const s = joinedSocket();
    s.fire("error", { close_code: 4403, reason: "membership_changed" });
    s.fire("connect");
    s.ack("join:workspace", { joined: false }, 1);
    expect(s.connects).toBe(1);
    expect(useLiveStore.getState().connection).toBe("offline");
  });
  it("STORY-123 AC4: once the re-join was accepted, a LATER membership_changed re-authorises again", () => {
    mount();
    const s = joinedSocket();
    s.fire("error", { close_code: 4403, reason: "membership_changed" });
    s.fire("connect");
    s.ack("join:workspace", { joined: true }, 1);
    s.fire("error", { close_code: 4403, reason: "membership_changed" });
    expect(s.connects).toBe(2);
    expect(useLiveStore.getState().connection).not.toBe("offline");
  });
  it("STORY-123 AC4: a 4403 with reason null (or any other reason) never reconnects", () => {
    for (const reason of [null, "forbidden", undefined]) {
      cleanup();
      sockets.length = 0;
      mount();
      const s = joinedSocket();
      s.fire("error", { close_code: 4403, reason });
      vi.advanceTimersByTime(60_000);
      expect(s.connects).toBe(0);
      expect(s.disconnected).toBe(true);
      expect(useLiveStore.getState().connection).toBe("offline");
    }
  });
  it("STORY-123 #4: a frame delivered to the listener after the socket was closed reaches nothing (live run entries untouched)", () => {
    const qc = withProjects();
    const { unmount } = mount(qc);
    const s = joinedSocket();
    unmount();
    setLiveRun(qc, WS, { run_id: "r9", project_id: P1, planned: 2, captured: 1, pct: 50, eta_seconds: null, state: "running" });
    s.fire("resync", { reason: "rate_limited", scope: "socket", project_id: null });
    expect(getLiveRuns(qc, WS)[P1]).toBeDefined();
  });

  it("STORY-123 AC2: the app joins its workspace room on connect, and again on every reconnect", () => {
    mount();
    const s = sockets[0]!;
    expect(s.sent("join:workspace")).toHaveLength(0); // nothing before the socket is up
    s.fire("connect");
    expect(s.sent("join:workspace").map((e) => e.data)).toEqual([{ workspace_id: WS }]);
    s.transportDrop();
    vi.advanceTimersByTime(1500);
    expect(s.reconnects).toBe(1);
    expect(s.sent("join:workspace")).toHaveLength(2); // a reconnected socket is in no room
  });
  it("STORY-123 AC2: the project room is joined only after the workspace room was accepted, for the route's project", () => {
    mount();
    const s = sockets[0]!;
    s.fire("connect");
    expect(s.sent("join:project")).toHaveLength(0);
    s.ack("join:workspace", { joined: true });
    expect(s.sent("join:project").map((e) => e.data)).toEqual([{ project_id: P1 }]);
  });
  it("STORY-123 AC2: navigating to another project joins its room without reconnecting; the same project twice joins once", () => {
    const qc = withProjects();
    const { rerender } = mount(qc);
    const s = joinedSocket();
    path = "/p/acme-app/overview";
    rerender(tree(qc));
    expect(sockets).toHaveLength(1);
    expect(s.sent("join:project").map((e) => e.data)).toEqual([{ project_id: P1 }, { project_id: P2 }]);
    path = "/p/acme-app/prompts";
    rerender(tree(qc));
    expect(s.sent("join:project")).toHaveLength(2);
  });
  it("STORY-123 AC2: the join carries the project's UUID, never the route's slug", () => {
    mount();
    const s = joinedSocket();
    const sent = s.sent("join:project").map((e) => (e.data as { project_id: string }).project_id);
    expect(sent).toEqual([P1]);
    expect(sent.join()).not.toContain("hubspot-crm");
  });
  it("STORY-123 AC2: no join is sent while the slug is unresolved, and it is sent once the list arrives", () => {
    const qc = new QueryClient(); // projects not loaded yet
    const { rerender } = mount(qc);
    const s = sockets[0]!;
    s.fire("connect");
    s.ack("join:workspace", { joined: true });
    expect(s.sent("join:project")).toHaveLength(0);
    expect(s.disconnected).toBe(false);
    act(() => void qc.setQueryData(qk.projects(WS), PROJECTS));
    rerender(tree(qc));
    expect(s.sent("join:project").map((e) => e.data)).toEqual([{ project_id: P1 }]);
  });
  it("STORY-123 AC2: a slug that matches no project in the workspace is never sent as an id", () => {
    path = "/p/not-a-project/overview";
    mount();
    const s = sockets[0]!;
    s.fire("connect");
    s.ack("join:workspace", { joined: true });
    expect(s.sent("join:project")).toHaveLength(0);
    expect(s.disconnected).toBe(false);
  });
  it("STORY-123 AC3: a project resync carrying the UUID, on a slug route, refetches that project", () => {
    const qc = seeded().qc;
    mount(qc);
    const s = joinedSocket();
    s.fire("resync", { reason: "rate_limited", scope: "project", project_id: P1 });
    expect(qc.getQueryState(qk.scorecards(WS, P1))?.isInvalidated).toBe(true);
  });
  it("STORY-123 AC2: {joined:false} on the workspace room is terminal, like a 4403: offline, no reconnect", () => {
    mount();
    const s = sockets[0]!;
    s.fire("connect");
    s.ack("join:workspace", { joined: false });
    s.transportDrop();
    vi.advanceTimersByTime(60_000);
    expect(s.disconnected).toBe(true);
    expect(s.reconnects).toBe(0);
    expect(useLiveStore.getState().connection).toBe("offline");
  });
  it("STORY-123 AC2: {joined:false} on a project room is terminal too", () => {
    mount();
    const s = sockets[0]!;
    s.fire("connect");
    s.ack("join:workspace", { joined: true });
    s.ack("join:project", { joined: false });
    expect(s.disconnected).toBe(true);
    expect(useLiveStore.getState().connection).toBe("offline");
  });
  it("STORY-123 AC3: 'the joined project' is the one the gateway accepted, not the one in the URL", () => {
    const qc = seeded().qc;
    mount(qc);
    const s = sockets[0]!;
    s.fire("connect");
    s.ack("join:workspace", { joined: true }); // project join sent, not yet accepted
    s.fire("resync", { reason: "rate_limited", scope: "project", project_id: P1 });
    expect(qc.getQueryState(qk.scorecards(WS, P1))?.isInvalidated).toBe(false);
    s.ack("join:project", { joined: true });
    s.fire("resync", { reason: "rate_limited", scope: "project", project_id: P1 });
    expect(qc.getQueryState(qk.scorecards(WS, P1))?.isInvalidated).toBe(true);
  });
  it("STORY-123 AC3: after a reconnect the old acceptance is void until the rooms are re-joined", () => {
    const qc = seeded().qc;
    mount(qc);
    const s = joinedSocket();
    s.transportDrop();
    vi.advanceTimersByTime(1500); // reconnected, rooms not yet re-acked
    s.fire("resync", { reason: "rate_limited", scope: "project", project_id: P1 });
    expect(qc.getQueryState(qk.scorecards(WS, P1))?.isInvalidated).toBe(false);
  });
  it("STORY-123 #1: through the bridge, a project resync follows the rooms joined, and navigating does not reconnect", () => {
    const qc = seeded().qc;
    const { rerender } = mount(qc);
    const s = joinedSocket();
    path = "/p/acme-app/overview";
    rerender(tree(qc));
    s.ack("join:project", { joined: true }, 1);
    expect(sockets).toHaveLength(1);
    s.fire("resync", { reason: "rate_limited", scope: "project", project_id: P2 });
    expect(qc.getQueryState(qk.scorecards(WS, P2))?.isInvalidated).toBe(true);
    // p1's room is still held (the gateway has no leave), so its resync is attributable.
    s.fire("resync", { reason: "rate_limited", scope: "project", project_id: P1 });
    expect(qc.getQueryState(qk.scorecards(WS, P1))?.isInvalidated).toBe(true);
  });
  it("STORY-123 #1: a project resync drops that project's live run entry, so run polling resumes", () => {
    const qc = withProjects();
    mount(qc);
    const s = joinedSocket();
    setLiveRun(qc, WS, { run_id: "r1", project_id: P1, planned: 2, captured: 1, pct: 50, eta_seconds: null, state: "running" });
    setLiveRun(qc, WS, { run_id: "r2", project_id: P2, planned: 2, captured: 1, pct: 50, eta_seconds: null, state: "running" });
    s.fire("resync", { reason: "rate_limited", scope: "project", project_id: P1 });
    expect(getLiveRuns(qc, WS)[P1]).toBeUndefined();
    expect(getLiveRuns(qc, WS)[P2]).toBeDefined();
  });
  it("STORY-123 #2: a socket resync drops every live run entry, so a dropped run.completed cannot leave a run 'running'", () => {
    const qc = withProjects();
    mount(qc);
    const s = joinedSocket();
    setLiveRun(qc, WS, { run_id: "r1", project_id: P1, planned: 2, captured: 1, pct: 50, eta_seconds: null, state: "running" });
    setLiveRun(qc, WS, { run_id: "r2", project_id: P2, planned: 2, captured: 1, pct: 50, eta_seconds: null, state: "running" });
    s.fire("resync", { reason: "rate_limited", scope: "socket", project_id: null });
    expect(getLiveRuns(qc, WS)).toEqual({});
  });
  it("STORY-123 AC1: run.progress keeps an unknown ETA unknown (eta_ms null) and converts a known one", () => {
    const qc = withProjects();
    qc.setQueryData(qk.run(WS, "r1"), { run_id: "r1", status: "queued", eta_ms: 5 });
    mount(qc);
    const s = joinedSocket();
    const frame = { run_id: "r1", project_id: P1, planned: 4, captured: 1, skipped: 0, failed: 0, pct: 25 };
    s.fire("run.progress", { ...frame, eta_ms: null });
    expect((qc.getQueryData(qk.run(WS, "r1")) as { eta_ms: number | null }).eta_ms).toBeNull();
    expect(getLiveRuns(qc, WS)[P1]?.eta_seconds).toBeNull();
    s.fire("run.progress", { ...frame, eta_ms: 42_000 });
    expect((qc.getQueryData(qk.run(WS, "r1")) as { eta_ms: number | null }).eta_ms).toBe(42_000);
    expect(getLiveRuns(qc, WS)[P1]?.eta_seconds).toBe(42);
  });
});
