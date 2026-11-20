import type { DemoStamp } from "../lib/demo/stamp";
import { workingTreeFingerprint } from "../lib/demo/stamp";
import { DEMO_NOW } from "./demo-clock";

export type { DemoStamp };

/**
 * STORY-196 AC3. playwright.config.ts sets `reuseExistingServer`, so a pixel run can land on a dev server started from older code (six routes
 * failed that way at STORY-088 round 2 and passed on a fresh one). The pixel spec asks the server what it was started from and refuses, with
 * the reason, rather than compare pixels against it. Returns null when the server can be trusted.
 */
export function refusalFor(stamp: DemoStamp | null, want: { fingerprint: string; pinnedNow: string }): string | null {
  if (!stamp) return "The server at E2E_BASE_URL cannot say what it was started from (GET /api/demo/stamp failed): it predates this check or is not a demo server. Restart it from this working tree.";
  if (stamp.fingerprint !== want.fingerprint) return "The server was not started from this working tree (its demo sources differ from lib/demo on disk). Pixel baselines compare rendered output, so a stale server fails on code, not on pixels. Restart it and run again.";
  if (stamp.pinned_now !== want.pinnedNow) return `The server's demo clock is ${stamp.pinned_now === null ? "the real clock" : stamp.pinned_now}, not ${want.pinnedNow}. Every seeded date follows that clock, so a month boundary changes pixels. Start it with NOMINARA_DEMO_NOW=${want.pinnedNow}.`;
  return null;
}

/**
 * A second e2e run against the SAME demo server process. The first run's specs mutate the seeded owner (a scheduled downgrade, completed
 * tasks, a connected property, debited credits) and nothing resets it, so the pixel baselines and several journeys then fail for reasons that
 * are not regressions. `lastRun` is what the previous run left in the marker file for this server; null when there was none.
 */
export function usedServerRefusal(stamp: DemoStamp | null, lastRun: { baseURL: string; started_at: string } | null, baseURL: string): string | null {
  if (!stamp?.started_at || !lastRun) return null;
  if (lastRun.baseURL !== baseURL || lastRun.started_at !== stamp.started_at) return null;
  return `The demo server at ${baseURL} already served an e2e run (it has been up since ${stamp.started_at}). Those specs change its in-memory demo state and nothing resets it, so this run would fail on stale state, not on regressions. Restart the demo server (pnpm dev resets the demo) and run again.`;
}

/** Fetches the server's stamp and throws the refusal, if any. */
export async function assertFreshServer(baseURL: string): Promise<void> {
  const res = await fetch(new URL("/api/demo/stamp", baseURL)).catch(() => null);
  const stamp = res?.ok ? ((await res.json()) as DemoStamp) : null;
  const why = refusalFor(stamp, { fingerprint: workingTreeFingerprint(), pinnedNow: DEMO_NOW });
  if (why) throw new Error(`Refusing to compare pixels: ${why}`);
}
