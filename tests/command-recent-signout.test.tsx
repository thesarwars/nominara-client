import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, act } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

// STORY-085: what the command bar remembers (project names, task titles, invitee addresses) does not outlive the session that made it.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
import { useSignOut } from "@/components/shell/useShell";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;

describe("STORY-085 recent actions and sign-out", () => {
  it("a confirmed sign-out removes every remembered list on the browser, the old unkeyed one included", async () => {
    localStorage.setItem("nominara.cmd.recent:u1:ws1", "[]");
    localStorage.setItem("nominara.cmd.recent:u2:ws9", "[]");
    localStorage.setItem("nominara.cmd.recent", "[]");
    localStorage.setItem("nominara.sidebar", "keep");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
    const { result } = renderHook(() => useSignOut(), { wrapper });
    await act(async () => {
      expect(await result.current()).toBe(true);
    });
    expect(Object.keys(localStorage)).toEqual(["nominara.sidebar"]);
  });

  it("a sign-out the server did not confirm clears nothing: the session is still there", async () => {
    localStorage.setItem("nominara.cmd.recent:u1:ws1", "[]");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    const { result } = renderHook(() => useSignOut(), { wrapper });
    await act(async () => {
      expect(await result.current()).toBe(false);
    });
    expect(localStorage.getItem("nominara.cmd.recent:u1:ws1")).toBe("[]");
  });
});
