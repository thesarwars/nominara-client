import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RealtimeBridge } from "@/components/shell/RealtimeBridge";
import { useShell, useSwitchWorkspace } from "@/components/shell/useShell";
import { qk } from "@/lib/query/keys";
import { useLiveStore } from "@/lib/stores/useLiveStore";

/**
 * STORY-086 Query AC3 (scenarios 12, 13): on a workspace switch the cache is fully reset and the socket re-subscribes,
 * inside the 300 ms round trip (ui-ux §2). Two tenants with different projects; nothing of tenant A may survive.
 * The harness mounts the bridge exactly as AppShell does ({ws && <RealtimeBridge ws={ws} />}, ws from /me).
 * What this measures is the CLIENT's share of the budget (the server's answer is stubbed to resolve at once): clear,
 * teardown of the old socket, a new socket, and `join:workspace` for the new workspace on the wire. The real round trip
 * is asserted by e2e/api-mode/workspace-isolation.spec.ts, which needs the :4100 test stack.
 */
const SWITCH_BUDGET_MS = 300;

type Ack = (r: { joined: boolean }) => void;
class FakeSocket {
  static all: FakeSocket[] = [];
  listeners = new Map<string, (d?: unknown) => void>();
  io = { reconnection: () => true };
  emitted: { name: string; data: unknown; at: number }[] = [];
  closed = false;
  constructor() {
    FakeSocket.all.push(this);
  }
  on(n: string, f: (d?: unknown) => void) {
    this.listeners.set(n, f);
    return this;
  }
  emit(name: string, data?: unknown, ack?: Ack) {
    this.emitted.push({ name, data, at: performance.now() });
    ack?.({ joined: true });
    return this;
  }
  fire(n: string, d?: unknown) {
    if (!this.closed) this.listeners.get(n)?.(d);
  }
  disconnect() {
    this.closed = true;
    return this;
  }
  connect() {
    return this;
  }
}
vi.mock("socket.io-client", () => ({ io: vi.fn(() => new FakeSocket()) }));
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));

const router = { push: vi.fn(), refresh: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/" }));
let active = "wA";
const ok = <T,>(data: T) => ({ ok: true as const, status: 200, data, wallet: null });
vi.mock("@/lib/api/session", () => ({
  getMe: vi.fn(async () => ok({ active_workspace_id: active, user: { name: "A", email: "a@x.test" } })),
  getEntitlements: vi.fn(async () => ok({ entitlements: {} })),
  getWallet: vi.fn(async () => ok({ available: 1, reserved: 0 })),
  getAccessGrants: vi.fn(async () => ok([])),
  listWorkspaces: vi.fn(async () => ok([])),
}));
vi.mock("@/lib/api/projects", () => ({
  listProjects: vi.fn(async () => ok(active === "wA" ? [{ id: "pA", slug: "tenant-a-only", name: "Tenant A project" }] : [{ id: "pB", slug: "tenant-b-only", name: "Tenant B project" }])),
}));

let qc: QueryClient;
const h: { go: (id: string) => Promise<boolean>; rerender: () => void } = { go: async () => false, rerender: () => {} };
function Harness() {
  const [, tick] = useState(0);
  const { ws, projects } = useShell();
  const sw = useSwitchWorkspace();
  useEffect(() => {
    h.go = sw;
    h.rerender = () => tick((n) => n + 1);
  });
  return (
    <>
      {ws ? <RealtimeBridge ws={ws} /> : null}
      <span data-testid="ws">{ws ?? "none"}</span>
      <ul>{projects.data?.map((p) => <li key={p.id}>{p.name}</li>)}</ul>
    </>
  );
}

beforeEach(() => {
  FakeSocket.all.length = 0;
  active = "wA";
  router.refresh.mockImplementation(() => h.rerender());
  vi.stubEnv("NEXT_PUBLIC_NOMINARA_GATEWAY_URL", "https://gw.test");
  useLiveStore.getState().reset();
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const rowsOf = (ws: string) => qc.getQueryCache().getAll().filter((q) => q.queryKey[0] === "ws" && q.queryKey[1] === ws && q.state.data !== undefined);

async function mountAndSwitch() {
  render(
    <QueryClientProvider client={qc}>
      <Harness />
    </QueryClientProvider>,
  );
  await screen.findByText("Tenant A project");
  await waitFor(() => expect(FakeSocket.all).toHaveLength(1));
  FakeSocket.all[0]!.fire("connect");
  // Tenant A rows held at the instant of the switch, in several surfaces.
  qc.setQueryData(qk.scorecards("wA", "pA"), { rows: ["A"] });
  qc.setQueryData(qk.tasks("wA", "pA"), [{ task_id: "tA" }]);
  qc.setQueryData(qk.actionItems("wA"), { pages: [{ items: [{ id: "ai-A" }] }] });
  expect(rowsOf("wA").length).toBeGreaterThan(3);
  vi.stubGlobal("fetch", vi.fn(async () => { active = "wB"; return new Response("{}", { status: 200 }); }));
  const t0 = performance.now();
  await act(async () => void (await h.go("wB")));
  return t0;
}

describe("STORY-086 Query AC3: workspace switch resets the cache and re-subscribes", () => {
  it("STORY-086 scenario 12: after switching between two tenants no row of tenant A remains in the cache or on screen", async () => {
    await mountAndSwitch();
    await screen.findByText("Tenant B project");
    expect(screen.queryByText("Tenant A project")).toBeNull();
    expect(rowsOf("wA")).toEqual([]);
    expect(qc.getQueryCache().getAll().filter((q) => JSON.stringify(q.queryKey).includes("pA"))).toEqual([]);
  });

  it("STORY-086 scenario 12: the socket re-subscribes: the old one is closed and the new one joins the NEW workspace room only", async () => {
    await mountAndSwitch();
    await waitFor(() => expect(FakeSocket.all).toHaveLength(2));
    const [old, next] = FakeSocket.all as [FakeSocket, FakeSocket];
    expect(old.closed).toBe(true);
    next.fire("connect");
    expect(next.emitted.filter((e) => e.name === "join:workspace").map((e) => e.data)).toEqual([{ workspace_id: "wB" }]);
    expect(old.emitted.filter((e) => e.name === "join:workspace").map((e) => e.data)).toEqual([{ workspace_id: "wA" }]);
  });

  it(`STORY-086 scenario 13: the client's share of the switch (clear, teardown, new socket on the wire) fits well inside ${SWITCH_BUDGET_MS} ms`, async () => {
    const t0 = await mountAndSwitch();
    await waitFor(() => expect(FakeSocket.all).toHaveLength(2));
    FakeSocket.all[1]!.fire("connect");
    const joined = FakeSocket.all[1]!.emitted.find((e) => e.name === "join:workspace")!;
    const elapsed = joined.at - t0;
    expect(elapsed).toBeLessThan(SWITCH_BUDGET_MS);
    console.info(`[STORY-086 scenario 13] switch -> join:workspace(new) in ${elapsed.toFixed(1)} ms (budget ${SWITCH_BUDGET_MS} ms; client share, server stubbed)`);
  });
});
