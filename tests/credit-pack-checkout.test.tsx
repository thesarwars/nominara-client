import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkoutTarget, packReturn, PACK_RETURN_COPY } from "@/lib/billing/pack-return";
import { usePackReturnRefresh } from "@/lib/billing/use-pack-return-refresh";

/**
 * NEW-A-1 checkpoint-2 (the app half of STORY-076a): a pack is paid on Stripe's hosted page, and
 * credits land only on the verified webhook. The UI redirects, never announces "credits added",
 * and after the return waits a bounded time for the wallet to move.
 */
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("NEW-A-1 / STORY-076a: where a purchase sends the operator", () => {
  it("an absolute hosted Checkout URL is followed (the browser leaves the app)", () => {
    expect(checkoutTarget("https://checkout.stripe.com/c/pay_1")).toEqual({ kind: "hosted", url: "https://checkout.stripe.com/c/pay_1" });
  });
  it("a relative URL (demo mode) is never navigated to as if it were a payment page", () => {
    expect(checkoutTarget("/settings/plan?credit_pack=success")).toEqual({ kind: "demo", path: "/settings/plan?credit_pack=success" });
  });
  it("a javascript: or protocol-relative URL is refused, not followed", () => {
    expect(checkoutTarget("javascript:alert(1)").kind).toBe("refused");
    expect(checkoutTarget("//evil.example/x").kind).toBe("refused");
    expect(checkoutTarget("http://checkout.stripe.com/c/1").kind).toBe("refused");
  });
});

describe("NEW-A-1 / STORY-076a: the return from Checkout", () => {
  it("reads ?credit_pack=success|cancel; anything else is no return", () => {
    expect(packReturn(new URLSearchParams("credit_pack=success"))).toBe("success");
    expect(packReturn(new URLSearchParams("credit_pack=cancel"))).toBe("cancel");
    expect(packReturn(new URLSearchParams("credit_pack=x"))).toBeNull();
    expect(packReturn(new URLSearchParams(""))).toBeNull();
  });
  it("the copy never claims credits were added, and the cancel copy says nothing was charged", () => {
    expect(PACK_RETURN_COPY.success).not.toMatch(/credits added|were added|has been added/i);
    expect(PACK_RETURN_COPY.success).toMatch(/confirm/i);
    expect(PACK_RETURN_COPY.cancel).toMatch(/nothing was charged/i);
  });
});

describe("NEW-A-1 / STORY-076a: bounded wallet refresh after a successful return", () => {
  const refetch = vi.fn(async () => undefined);
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
  beforeEach(() => {
    refetch.mockClear();
    vi.useFakeTimers();
  });
  it("does nothing on an idle page (no return state): no refetch, ever", async () => {
    renderHook(() => usePackReturnRefresh({ state: null, available: 100, refetch }), { wrapper });
    await act(async () => void (await vi.advanceTimersByTimeAsync(10 * 60_000)));
    expect(refetch).not.toHaveBeenCalled();
  });
  it("on success it refetches on an interval, and stops once the balance has moved", async () => {
    const { rerender } = renderHook((p: { available: number }) => usePackReturnRefresh({ state: "success", available: p.available, refetch }), { wrapper, initialProps: { available: 100 } });
    await act(async () => void (await vi.advanceTimersByTimeAsync(9_000)));
    const n = refetch.mock.calls.length;
    expect(n).toBeGreaterThanOrEqual(2);
    rerender({ available: 1100 });
    await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
    expect(refetch.mock.calls.length).toBe(n);
  });
  it("on success with no webhook yet it gives up after a bound (about a minute), not forever", async () => {
    renderHook(() => usePackReturnRefresh({ state: "success", available: 100, refetch }), { wrapper });
    await act(async () => void (await vi.advanceTimersByTimeAsync(5 * 60_000)));
    const n = refetch.mock.calls.length;
    expect(n).toBeGreaterThan(5);
    expect(n).toBeLessThanOrEqual(20);
    await act(async () => void (await vi.advanceTimersByTimeAsync(5 * 60_000)));
    expect(refetch.mock.calls.length).toBe(n);
  });
  it("on cancel it does not poll at all", async () => {
    renderHook(() => usePackReturnRefresh({ state: "cancel", available: 100, refetch }), { wrapper });
    await act(async () => void (await vi.advanceTimersByTimeAsync(2 * 60_000)));
    expect(refetch).not.toHaveBeenCalled();
  });
});
