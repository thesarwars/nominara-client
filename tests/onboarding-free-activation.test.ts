// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { activateFreeAllowance, type FreeActivationDeps } from "@/lib/prompts/activate-free";

/**
 * Onboarding says "the first 10 start tracking now". Generation activates nothing (FR-FAN-01g; `auto_activate` is
 * refused by the API), so the onboarding step activates them itself — but only what the server quotes as free.
 */
type P = { id: string; status: "active" | "paused" | "archived"; is_priority: boolean; generation_source: string };
const p = (id: string, over: Partial<P> = {}): P => ({ id, status: "archived", is_priority: false, generation_source: "generated", ...over });
const ok = <T>(data: T) => ({ ok: true as const, data });

function deps(prompts: P[], quote: (ids: string[]) => { credits: number; free: number }): FreeActivationDeps & { activated: string[][] } {
  const activated: string[][] = [];
  return {
    activated,
    list: vi.fn(async () => ok({ prompts }) as never),
    preview: vi.fn(async (ids: string[]) => {
      const q = quote(ids);
      return ok({ credits: q.credits, prompts: { requested: ids.length, already_active: 0, free: q.free, charged: ids.length - q.free }, credits_charged: 0 }) as never;
    }),
    activate: vi.fn(async (ids: string[]) => {
      activated.push(ids);
      return ok({}) as never;
    }),
  };
}

describe("activateFreeAllowance", () => {
  it("activates up to the allowance of archived generated prompts, priority first, with no confirmed figure", async () => {
    const prompts = [p("a"), p("b", { is_priority: true }), p("c"), p("m", { generation_source: "manual" }), p("x", { status: "active" })];
    const d = deps(prompts, (ids) => ({ credits: 0, free: ids.length }));
    const n = await activateFreeAllowance("proj", 2, d);
    expect(d.activated).toEqual([["b", "a"]]);
    expect(d.activate).toHaveBeenCalledWith(["b", "a"]);
    expect(n).toBe(2);
  });

  it("trims to the free part of the quote and never activates anything charged", async () => {
    const prompts = [p("a"), p("b"), p("c")];
    const d = deps(prompts, (ids) => ({ credits: Math.max(0, ids.length - 1), free: Math.min(1, ids.length) }));
    const n = await activateFreeAllowance("proj", 3, d);
    expect(d.activated).toEqual([["a"]]);
    expect(n).toBe(1);
  });

  it("activates nothing when nothing is free", async () => {
    const d = deps([p("a"), p("b")], (ids) => ({ credits: ids.length, free: 0 }));
    expect(await activateFreeAllowance("proj", 10, d)).toBe(0);
    expect(d.activate).not.toHaveBeenCalled();
  });

  it("activates nothing with no allowance and does not throw when a call fails", async () => {
    const d = deps([p("a")], () => ({ credits: 0, free: 1 }));
    expect(await activateFreeAllowance("proj", 0, d)).toBe(0);
    expect(d.list).not.toHaveBeenCalled();
    const failing = { ...d, activate: vi.fn(async () => ({ ok: false as const, status: 403, error: { code: "entitlement_exceeded", message: "", request_id: "" }, wallet: null }) as never) };
    expect(await activateFreeAllowance("proj", 1, failing)).toBe(0);
    const throwing = { ...d, list: vi.fn(async () => { throw new Error("network"); }) };
    expect(await activateFreeAllowance("proj", 1, throwing)).toBe(0);
  });
});
