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

/** Fetches the server's stamp and throws the refusal, if any. */
export async function assertFreshServer(baseURL: string): Promise<void> {
  const res = await fetch(new URL("/api/demo/stamp", baseURL)).catch(() => null);
  const stamp = res?.ok ? ((await res.json()) as DemoStamp) : null;
  const why = refusalFor(stamp, { fingerprint: workingTreeFingerprint(), pinnedNow: DEMO_NOW });
  if (why) throw new Error(`Refusing to compare pixels: ${why}`);
}
