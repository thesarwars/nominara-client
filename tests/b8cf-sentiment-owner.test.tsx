import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/lib/api/session", () => ({ getMe: vi.fn(), listWorkspaces: vi.fn() }));
vi.mock("@/lib/api/notifications", () => ({ updateSentimentAlerts: vi.fn() }));
import * as notifications from "@/lib/api/notifications";
import * as session from "@/lib/api/session";
import { routeAfterAuth } from "@/components/onboarding/AuthStep";
import { useSignOut } from "@/components/shell/useShell";
import { HELD_SENTIMENT_MAX_AGE_MS, holdSentimentOff, takeHeldSentimentOff } from "@/lib/onboarding/sentiment-choice";

const KEY = "nominara.onboarding.sentiment_alerts";
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
const ok = (data: unknown) => ({ ok: true, status: 200, data, wallet: null }) as never;

beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  vi.useRealTimers();
});
afterEach(() => vi.unstubAllGlobals());

describe("review B8 item 3: a held sentiment 'off' belongs to the person who chose it", () => {
  it("is applied for the same user, once", () => {
    holdSentimentOff("u1");
    expect(takeHeldSentimentOff("u1")).toBe(true);
    expect(takeHeldSentimentOff("u1")).toBe(false);
  });

  it("another user on the same tab does not inherit it, and it is gone afterwards", () => {
    holdSentimentOff("u1");
    expect(takeHeldSentimentOff("u2")).toBe(false);
    expect(sessionStorage.getItem(KEY)).toBeNull();
    expect(takeHeldSentimentOff("u1")).toBe(false);
  });

  it("a stale choice is not applied (bound: 30 minutes) and is removed", () => {
    vi.useFakeTimers();
    holdSentimentOff("u1");
    vi.advanceTimersByTime(HELD_SENTIMENT_MAX_AGE_MS + 1);
    expect(takeHeldSentimentOff("u1")).toBe(false);
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("an unknown user, or the old bare 'off' value, is never applied", () => {
    holdSentimentOff("u1");
    expect(takeHeldSentimentOff(null)).toBe(false);
    sessionStorage.setItem(KEY, "off");
    expect(takeHeldSentimentOff("u1")).toBe(false);
  });

  it("a confirmed sign-out clears it; an unconfirmed one leaves it", async () => {
    holdSentimentOff("u1");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true }));
    const { result } = renderHook(() => useSignOut(), { wrapper });
    await act(async () => void (await result.current()));
    expect(sessionStorage.getItem(KEY)).not.toBeNull();
    await act(async () => void (await result.current()));
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("joining by invitation: signing in to an existing workspace applies the held 'off' to the workspace that becomes active", async () => {
    holdSentimentOff("u1");
    vi.mocked(session.listWorkspaces).mockResolvedValue(ok([{ workspace_id: "w7" }]));
    vi.mocked(session.getMe).mockResolvedValue(ok({ user: { user_id: "u1" }, active_workspace_id: "w7" }));
    vi.mocked(notifications.updateSentimentAlerts).mockResolvedValue(ok({}));
    await routeAfterAuth({ push: vi.fn(), refresh: vi.fn() } as never, null);
    expect(notifications.updateSentimentAlerts).toHaveBeenCalledWith("w7", false);
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("another user signing in to a workspace is not given the previous user's choice", async () => {
    holdSentimentOff("u1");
    vi.mocked(session.listWorkspaces).mockResolvedValue(ok([{ workspace_id: "w7" }]));
    vi.mocked(session.getMe).mockResolvedValue(ok({ user: { user_id: "u2" }, active_workspace_id: "w7" }));
    await routeAfterAuth({ push: vi.fn(), refresh: vi.fn() } as never, null);
    expect(notifications.updateSentimentAlerts).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });
});
