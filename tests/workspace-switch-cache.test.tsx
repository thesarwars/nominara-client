import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSignOut, useSwitchWorkspace } from "@/components/shell/useShell";
import { qk } from "@/lib/query/keys";

/**
 * NEW-A-6 checkpoint-2 / tenant isolation at the interface layer (ui-ux §2): after a workspace
 * switch or a logout NOTHING cached for the previous workspace survives. A stale row from another
 * workspace is treated like an RLS defect. (The same check against a real API is in NEW-A-17.)
 */
const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn(), replace: vi.fn() }) }));
afterEach(() => {
  push.mockClear();
  cleanup();
  vi.unstubAllGlobals();
});

function setup() {
  const qc = new QueryClient();
  qc.setQueryData(qk.projects("w1"), [{ id: "p-of-w1", name: "Workspace one project" }]);
  qc.setQueryData(qk.wallet("w1"), { available: 111 });
  qc.setQueryData(["ws", "w1", "ledger", "all"], [{ id: "l1" }]);
  qc.setQueryData(qk.tasks("w1", "p-of-w1"), [{ task_id: "t-w1" }]);
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  return { qc, wrapper };
}
const rowsOf = (qc: QueryClient) => qc.getQueryCache().getAll().filter((q) => q.state.data !== undefined);

describe("NEW-A-6: a workspace switch leaves no row from the previous workspace in the cache", () => {
  it("NEW-A-6: after a successful switch the cache holds nothing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const { qc, wrapper } = setup();
    expect(rowsOf(qc)).toHaveLength(4);
    const { result } = renderHook(() => useSwitchWorkspace(), { wrapper });
    let ok = false;
    await act(async () => void (ok = await result.current("w2")));
    expect(ok).toBe(true);
    expect(rowsOf(qc)).toHaveLength(0);
    expect(qc.getQueryData(qk.projects("w1"))).toBeUndefined();
  });
  it("NEW-A-6: a refused switch (403) reports false and does not pretend to have switched", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 403 })));
    const { qc, wrapper } = setup();
    const { result } = renderHook(() => useSwitchWorkspace(), { wrapper });
    let ok = true;
    await act(async () => void (ok = await result.current("w2")));
    expect(ok).toBe(false);
    expect(rowsOf(qc)).toHaveLength(4);
  });
  it("STORY-125 #3: a 401 on switch (the proxy already tried a refresh) means the session is gone: cache cleared, sign-in, not a 'couldn't switch'", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
    const { qc, wrapper } = setup();
    const { result } = renderHook(() => useSwitchWorkspace(), { wrapper });
    let ok = true;
    await act(async () => void (ok = await result.current("w2")));
    expect(ok).toBe(false);
    expect(rowsOf(qc)).toHaveLength(0);
    expect(push).toHaveBeenCalledWith("/onboarding/auth?mode=sign_in");
  });
  it("NEW-A-6: logout clears the cache too", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const { qc, wrapper } = setup();
    const { result } = renderHook(() => useSignOut(), { wrapper });
    await act(async () => void (await result.current()));
    expect(rowsOf(qc)).toHaveLength(0);
  });
  it("NEW-A-6: the switch asks the BFF for the new workspace by id, with POST", async () => {
    const f = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", f);
    const { wrapper } = setup();
    const { result } = renderHook(() => useSwitchWorkspace(), { wrapper });
    await act(async () => void (await result.current("w2")));
    expect(f).toHaveBeenCalledWith("/api/auth/switch/w2", { method: "POST" });
  });
  it("STORY-125 #4: an unreachable server is a refusal too: false, cache untouched, no navigation", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("network"))));
    const { qc, wrapper } = setup();
    const { result } = renderHook(() => useSwitchWorkspace(), { wrapper });
    let ok = true;
    await act(async () => void (ok = await result.current("w2")));
    expect(ok).toBe(false);
    expect(rowsOf(qc)).toHaveLength(4);
    expect(push).not.toHaveBeenCalled();
  });
  it("STORY-125 #6: sign-out calls the server's logout (which clears the session cookies via the proxy), then clears the cache and lands at sign-in", async () => {
    const f = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", f);
    const { qc, wrapper } = setup();
    const { result } = renderHook(() => useSignOut(), { wrapper });
    let done = false;
    await act(async () => void (done = await result.current()));
    expect(done).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
    expect(f).toHaveBeenCalledWith("/api/auth/logout", { method: "POST" });
    expect(rowsOf(qc)).toHaveLength(0);
    expect(push).toHaveBeenCalledWith("/onboarding/auth?mode=sign_in");
  });
  it("STORY-125 #6: a logout the server did not confirm (500) is reported, and neither clears the cache nor leaves for sign-in", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    const { qc, wrapper } = setup();
    const { result } = renderHook(() => useSignOut(), { wrapper });
    let done = true;
    await act(async () => void (done = await result.current()));
    expect(done).toBe(false);
    expect(rowsOf(qc)).toHaveLength(4);
    expect(push).not.toHaveBeenCalled();
  });
  it("STORY-125 #6: an unreachable server on logout is the same: false, no unhandled rejection, no navigation", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("network"))));
    const { qc, wrapper } = setup();
    const { result } = renderHook(() => useSignOut(), { wrapper });
    let done = true;
    await act(async () => void (done = await result.current()));
    expect(done).toBe(false);
    expect(rowsOf(qc)).toHaveLength(4);
    expect(push).not.toHaveBeenCalled();
  });
});
