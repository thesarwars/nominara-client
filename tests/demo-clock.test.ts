import { afterEach, describe, expect, it } from "vitest";
import { installDemoClock } from "@/lib/demo/clock";

const RealDate = Date;
afterEach(() => {
  globalThis.Date = RealDate;
  delete (globalThis as unknown as Record<symbol, unknown>)[Symbol.for("nominara.demo.clock")];
});

describe("demo clock pin", () => {
  it("starts Date.now() and new Date() at the pinned instant and keeps running", async () => {
    installDemoClock("2026-10-27T12:00:00Z");
    const t0 = Date.now();
    expect(Math.abs(t0 - RealDate.parse("2026-10-27T12:00:00Z"))).toBeLessThan(1000);
    expect(new Date().getUTCFullYear()).toBe(2026);
    expect(new Date().getUTCMonth()).toBe(9);
    await new Promise((r) => setTimeout(r, 30));
    expect(Date.now()).toBeGreaterThan(t0);
  });
  it("leaves explicit dates alone", () => {
    installDemoClock("2026-10-27T12:00:00Z");
    expect(new Date(0).toISOString()).toBe("1970-01-01T00:00:00.000Z");
    expect(new Date("2020-02-03T00:00:00Z").getTime()).toBe(RealDate.parse("2020-02-03T00:00:00Z"));
  });
  it("is still callable without new, and instanceof Date holds", () => {
    installDemoClock("2026-10-27T12:00:00Z");
    const text = (Date as unknown as () => string)();
    expect(typeof text).toBe("string");
    expect(text).toContain("2026");
    expect(new Date() instanceof Date).toBe(true);
    expect(Date.UTC(2020, 0, 1)).toBe(RealDate.UTC(2020, 0, 1));
  });
  it("does nothing when unset, and rejects a non-date", () => {
    installDemoClock(undefined);
    expect(Date).toBe(RealDate);
    expect(() => installDemoClock("tomorrow-ish")).toThrow();
  });
});
