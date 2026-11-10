import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api/prompts", () => ({ getPromptGeneration: vi.fn() }));
import * as prompts from "@/lib/api/prompts";
import type { ApiResult } from "@/lib/api/contract";
import { usePromptGeneration } from "@/lib/prompts/use-prompt-generation";

const accepted = (id: string) => ({ ok: true, status: 202, data: { generation_batch_id: id, status: "pending", poll_url: "/x" }, wallet: null }) as unknown as ApiResult<never>;
const running = { ok: true, status: 200, data: { generation_batch_id: "g", project_id: "p1", status: "running", result: null, failure_code: null, requested_at: "2026-11-10T10:00:00Z", completed_at: null }, wallet: null } as never;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
const later = <T,>() => {
  let settle!: (v: T) => void;
  const p = new Promise<T>((r) => (settle = r));
  return { p, settle };
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(prompts.getPromptGeneration).mockResolvedValue(running);
});
afterEach(cleanup);

describe("review B8 item 1: an older 202 never overwrites a newer pass", () => {
  it("Cancel (reset) while the request is in flight: the 202 that lands afterwards starts no polling and leaves the hook idle", async () => {
    const a = later<ApiResult<never>>();
    const { result: h } = renderHook(() => usePromptGeneration("w1"), { wrapper });
    await act(async () => void h.current.start("p1", () => a.p as never));
    expect(h.current.state.phase).toBe("starting");
    act(() => h.current.reset());
    await act(async () => a.settle(accepted("old")));
    expect(h.current.state.phase).toBe("idle");
    expect(prompts.getPromptGeneration).not.toHaveBeenCalled();
  });

  it("reopen after Cancel: the old pass's 202 does not replace the new pass", async () => {
    const a = later<ApiResult<never>>();
    const b = later<ApiResult<never>>();
    const { result: h } = renderHook(() => usePromptGeneration("w1"), { wrapper });
    await act(async () => void h.current.start("p1", () => a.p as never));
    act(() => h.current.reset());
    await act(async () => void h.current.start("p1", () => b.p as never));
    await act(async () => a.settle(accepted("old")));
    expect(h.current.state.phase).toBe("starting");
    await act(async () => b.settle(accepted("new")));
    await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
    expect(prompts.getPromptGeneration).toHaveBeenCalledWith("p1", "new");
    expect(prompts.getPromptGeneration).not.toHaveBeenCalledWith("p1", "old");
  });

  it("a second Generate while one is starting is ignored: the request is sent once", async () => {
    const a = later<ApiResult<never>>();
    const request = vi.fn(() => a.p as never);
    const { result: h } = renderHook(() => usePromptGeneration("w1"), { wrapper });
    await act(async () => void h.current.start("p1", request));
    await act(async () => void h.current.start("p1", request));
    expect(request).toHaveBeenCalledTimes(1);
  });
});
