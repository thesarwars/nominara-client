// @vitest-environment node
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runShape } from "../e2e/global-setup";
import { refusalFor, usedServerRefusal, type DemoStamp } from "../e2e/server-freshness";
import { loadedStamp, workingTreeFingerprint } from "@/lib/demo/stamp";

/**
 * STORY-196 AC3: the pixel spec refuses a server that was not started from this working tree, and says why. At STORY-088 round 2 six routes
 * failed on a stale server and passed on a fresh one, because playwright.config.ts reuses whatever answers on the port.
 */
const PIN = "2026-10-27T12:00:00Z";
const tree = (files: Record<string, string>) => {
  const root = mkdtempSync(path.join(tmpdir(), "s196-"));
  mkdirSync(path.join(root, "lib/demo/routes"), { recursive: true });
  for (const [f, c] of Object.entries(files)) writeFileSync(path.join(root, "lib/demo", f), c);
  return root;
};

describe("STORY-196 AC3: the working-tree fingerprint", () => {
  it("is stable for the same demo sources and changes when any demo source changes, including a nested route file", () => {
    const a = tree({ "seed.ts": "export const a = 1;", "routes/settings.ts": "export const b = 2;" });
    const same = tree({ "seed.ts": "export const a = 1;", "routes/settings.ts": "export const b = 2;" });
    const edited = tree({ "seed.ts": "export const a = 1;", "routes/settings.ts": "export const b = 3;" });
    expect(workingTreeFingerprint(a)).toBe(workingTreeFingerprint(same));
    expect(workingTreeFingerprint(a)).not.toBe(workingTreeFingerprint(edited));
  });
});

describe("STORY-196 AC3: refusalFor names the reason a server cannot be trusted for pixels", () => {
  const good: DemoStamp = { fingerprint: "abc", pinned_now: PIN };
  const want = { fingerprint: "abc", pinnedNow: PIN };
  it("accepts a server started from this tree with the clock pinned to the baseline day", () => {
    expect(refusalFor(good, want)).toBeNull();
  });
  it("refuses a server whose demo code differs from the working tree, and says to restart it", () => {
    const why = refusalFor({ ...good, fingerprint: "old" }, want)!;
    expect(why).toMatch(/not started from this working tree/i);
    expect(why).toMatch(/restart/i);
  });
  it("refuses a server whose clock is not pinned to the baseline day: a seeded date would follow the calendar", () => {
    expect(refusalFor({ ...good, pinned_now: null }, want)).toMatch(/NOMINARA_DEMO_NOW/);
    expect(refusalFor({ ...good, pinned_now: "2026-11-30T12:00:00Z" }, want)).toMatch(/NOMINARA_DEMO_NOW/);
  });
  it("refuses a server that cannot say what it was started from (it predates this check, or is not a demo server)", () => {
    expect(refusalFor(null, want)).toMatch(/cannot say what it was started from/i);
  });
});

describe("STORY-196 AC3: a second e2e run against the same demo server is refused up front", () => {
  const url = "http://localhost:3198";
  const stamp: DemoStamp = { fingerprint: "abc", pinned_now: PIN, started_at: "2026-11-20T10:00:00.000Z" };
  it("refuses a server whose process already served a run, and says to restart the demo server", () => {
    const why = usedServerRefusal(stamp, { baseURL: url, started_at: stamp.started_at! }, url)!;
    expect(why).toMatch(/restart the demo server \(pnpm dev resets the demo\)/i);
  });
  it("accepts a restarted server (new start time), a different server, a first run, and a server that cannot say when it started", () => {
    expect(usedServerRefusal(stamp, { baseURL: url, started_at: "2026-11-20T09:00:00.000Z" }, url)).toBeNull();
    expect(usedServerRefusal(stamp, { baseURL: "http://localhost:3000", started_at: stamp.started_at! }, url)).toBeNull();
    expect(usedServerRefusal(stamp, null, url)).toBeNull();
    expect(usedServerRefusal({ fingerprint: "abc", pinned_now: PIN }, { baseURL: url, started_at: "x" }, url)).toBeNull();
  });
});

describe("STORY-196 AC3: which runs the used-server refusal applies to", () => {
  const argv = (...a: string[]) => ["node", "playwright", "test", ...a];
  it("a full run includes the pixel project and the others; --project=chromium (or one other spec) does not include pixels", () => {
    expect(runShape(argv("--reporter=line"))).toEqual({ runsPixels: true, runsOthers: true });
    expect(runShape(argv("--project=chromium", "--no-deps"))).toEqual({ runsPixels: false, runsOthers: true });
    expect(runShape(argv("e2e/story-090-topic-filter.spec.ts", "--project", "chromium"))).toEqual({ runsPixels: false, runsOthers: true });
  });
  it("a pixel-only run leaves the demo state as it found it, so it does not mark the server used", () => {
    expect(runShape(argv("--project=pixels"))).toEqual({ runsPixels: true, runsOthers: false });
    expect(runShape(argv("e2e/design-literal-sweep-visual.spec.ts"))).toEqual({ runsPixels: true, runsOthers: false });
  });
});

describe("STORY-196 AC3: a server that cannot read lib/demo answers 503, never a 500, and never breaks the demo state", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete (globalThis as unknown as Record<symbol, unknown>)[Symbol.for("nominara.demo.stamp")];
  });
  it("loadedStamp returns null (and the demo state, which calls it, does not throw) when lib/demo is not on disk", () => {
    vi.spyOn(process, "cwd").mockReturnValue(mkdtempSync(path.join(tmpdir(), "s196-empty-")));
    expect(loadedStamp()).toBeNull();
  });
  it("the route says 503 with the reason when there is no stamp", async () => {
    vi.spyOn(process, "cwd").mockReturnValue(mkdtempSync(path.join(tmpdir(), "s196-empty-")));
    vi.resetModules();
    vi.doMock("@/lib/api/transport", () => ({ DATA_SOURCE: "demo" }));
    const { GET } = await import("@/app/api/demo/stamp/route");
    const res = await GET();
    expect(res.status).toBe(503);
    expect(await res.text()).toMatch(/lib\/demo/);
    vi.doUnmock("@/lib/api/transport");
  });
});
