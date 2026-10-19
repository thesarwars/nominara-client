import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PollingFallback } from "@/app/providers";
import { RealtimeBridge } from "@/components/shell/RealtimeBridge";
import { ConnectionPip } from "@/components/shell/TopBar";
import { POLL_MS, qk } from "@/lib/query/keys";
import { useLiveStore } from "@/lib/stores/useLiveStore";

/**
 * STORY-086 Query AC5 (scenario 14): the shell degrades to polling rather than going silent. The pip alone
 * reading "Polling" while nothing polls is the defect this file exists to catch.
 */
const sockets: FakeSocket[] = [];
class FakeSocket {
  listeners = new Map<string, (d?: unknown) => void>();
  io = { reconnection: () => true };
  on(n: string, f: (d?: unknown) => void) {
    this.listeners.set(n, f);
    return this;
  }
  emit() {
    return this;
  }
  fire(n: string, d?: unknown) {
    this.listeners.get(n)?.(d);
  }
  disconnect() {
    return this;
  }
  connect() {
    return this;
  }
}
vi.mock("socket.io-client", () => ({ io: vi.fn(() => { const s = new FakeSocket(); sockets.push(s); return s; }) }));
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: vi.fn() }) }));

const WS = "w1";
function Probe({ queryKey, fn, staleTime = 0 }: { queryKey: readonly unknown[]; fn: () => Promise<unknown>; staleTime?: number }) {
  useQuery({ queryKey, queryFn: fn, staleTime });
  return null;
}
const tick = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

describe("STORY-086 Query AC5 (scenario 14): polling fallback", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sockets.length = 0;
    useLiveStore.setState({ connection: "offline" });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });
  const mount = (probes: { key: readonly unknown[]; fn: () => Promise<unknown>; staleTime?: number }[]) =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <PollingFallback />
        {probes.map((p, i) => (
          <Probe key={i} queryKey={p.key} fn={p.fn} staleTime={p.staleTime} />
        ))}
      </QueryClientProvider>,
    );

  it("STORY-086 scenario 14: with the connection at 'polling', an active stale query is refetched every interval", async () => {
    const fn = vi.fn(async () => "x");
    useLiveStore.setState({ connection: "polling" });
    mount([{ key: qk.tasks(WS, "p1"), fn }]);
    await tick(0);
    expect(fn).toHaveBeenCalledTimes(1);
    await tick(POLL_MS);
    expect(fn).toHaveBeenCalledTimes(2);
    await tick(POLL_MS);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("STORY-086 scenario 14 (control): live and offline never poll, however long the session idles", async () => {
    const fn = vi.fn(async () => "x");
    useLiveStore.setState({ connection: "live" });
    mount([{ key: qk.tasks(WS, "p1"), fn }]);
    await tick(10 * POLL_MS);
    expect(fn).toHaveBeenCalledTimes(1);
    // A 4403 leaves the connection 'offline' for good: that must stay silent, not poll around the refusal (STORY-123).
    act(() => useLiveStore.setState({ connection: "offline" }));
    await tick(10 * POLL_MS);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("STORY-086 scenario 14: polling starts when the connection degrades and stops when it recovers", async () => {
    const fn = vi.fn(async () => "x");
    useLiveStore.setState({ connection: "live" });
    mount([{ key: qk.tasks(WS, "p1"), fn }]);
    await tick(2 * POLL_MS);
    expect(fn).toHaveBeenCalledTimes(1);
    act(() => useLiveStore.setState({ connection: "polling" }));
    await tick(POLL_MS);
    expect(fn).toHaveBeenCalledTimes(2);
    act(() => useLiveStore.setState({ connection: "live" }));
    await tick(5 * POLL_MS);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("STORY-086 scenario 14: polling respects each surface's staleTime (a 120 s Growth Map is not refetched every 30 s)", async () => {
    const growth = vi.fn(async () => "g");
    const tasks = vi.fn(async () => "t");
    useLiveStore.setState({ connection: "polling" });
    mount([
      { key: qk.growthMap(WS, "p1", { tf: "30d" }), fn: growth, staleTime: 120_000 },
      { key: qk.tasks(WS, "p1"), fn: tasks, staleTime: 0 },
    ]);
    await tick(POLL_MS * 3);
    expect(growth).toHaveBeenCalledTimes(1);
    expect(tasks).toHaveBeenCalledTimes(4);
    // Stale from 120 s + 1 ms, so the tick at 150 s (not the one at exactly 120 s) refreshes it, once.
    await tick(POLL_MS * 2);
    expect(growth).toHaveBeenCalledTimes(2);
  });

  it("STORY-086 scenario 14: the wallet is never polled, even degraded (NFR-UI-09)", async () => {
    const wallet = vi.fn(async () => ({ available: 1 }));
    useLiveStore.setState({ connection: "polling" });
    mount([{ key: qk.wallet(WS), fn: wallet, staleTime: 0 }]);
    await tick(5 * POLL_MS);
    expect(wallet).toHaveBeenCalledTimes(1);
  });

  it("STORY-086 scenario 14: a hidden tab does not poll", async () => {
    const fn = vi.fn(async () => "x");
    useLiveStore.setState({ connection: "polling" });
    const vis = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    mount([{ key: qk.tasks(WS, "p1"), fn }]);
    await tick(5 * POLL_MS);
    expect(fn).toHaveBeenCalledTimes(1);
    vis.mockRestore();
  });

  it("STORY-086 scenario 14: block the socket: connect_error makes the pip read Polling AND the data actually refreshes", async () => {
    vi.stubEnv("NEXT_PUBLIC_NOMINARA_GATEWAY_URL", "https://gw.test");
    const fn = vi.fn(async () => "x");
    const qc = new QueryClient();
    qc.setQueryData(qk.projects(WS), []);
    const { container } = render(
      <QueryClientProvider client={qc}>
        <PollingFallback />
        <RealtimeBridge ws={WS} />
        <Probe queryKey={qk.tasks(WS, "p1")} fn={fn} />
        <ConnectionPip />
      </QueryClientProvider>,
    );
    await tick(0);
    act(() => sockets[0]!.fire("connect_error", new Error("blocked by proxy")));
    expect(useLiveStore.getState().connection).toBe("polling");
    expect(container.textContent).toContain("Polling");
    await tick(POLL_MS);
    expect(fn.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("STORY-086 scenario 14: a 4403 leaves the shell offline and silent, and the pip says Offline", async () => {
    vi.stubEnv("NEXT_PUBLIC_NOMINARA_GATEWAY_URL", "https://gw.test");
    const fn = vi.fn(async () => "x");
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <PollingFallback />
        <RealtimeBridge ws={WS} />
        <Probe queryKey={qk.tasks(WS, "p1")} fn={fn} />
        <ConnectionPip />
      </QueryClientProvider>,
    );
    await tick(0);
    act(() => sockets[0]!.fire("error", { close_code: 4403, reason: "forbidden" }));
    await tick(5 * POLL_MS);
    expect(container.textContent).toContain("Offline");
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
