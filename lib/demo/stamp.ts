/**
 * DEMO ONLY. What the running demo server was started from, so a pixel run can refuse a server built from other code (STORY-196 AC3).
 *
 * COVERS `next dev` ONLY. It reads lib/demo SOURCE files from the working directory, which exist in a dev checkout and not in a production or
 * standalone build; there the stamp is unavailable (null, route answers 503) and the demo itself is unaffected. The pixel spec runs against `next dev`.
 *
 * The fingerprint is a hash of every source file under lib/demo, read when the in-memory demo state is first built and kept on globalThis
 * like the state itself: the state is seeded once per server process and survives hot reloads, so "the code the state was built from" is
 * exactly what a stale server holds. The spec computes the same hash from the working tree and compares.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export interface DemoStamp {
  fingerprint: string;
  /** NOMINARA_DEMO_NOW as this server was started with it; null when the server's clock is the real one. */
  pinned_now: string | null;
  /** Identifies this server process (pid and its real start time: NOMINARA_DEMO_NOW pins Date, so a Date-based value would repeat across restarts). A second e2e run against the same process sees the same value, which is how it is recognised as a used server. */
  instance?: string;
}

function sources(dir: string, base = dir): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? sources(path.join(dir, e.name), base) : e.name.endsWith(".ts") ? [path.relative(base, path.join(dir, e.name))] : []))
    .sort();
}

/** Hash of every `.ts` file under `<root>/lib/demo`, by relative path and content. */
export function workingTreeFingerprint(root = process.cwd()): string {
  const dir = path.join(root, "lib", "demo");
  const h = createHash("sha256");
  for (const rel of sources(dir)) h.update(`${rel}\0${readFileSync(path.join(dir, rel))}\0`);
  return h.digest("hex");
}

const KEY = Symbol.for("nominara.demo.stamp");

/** The stamp of THIS process: taken once, the first time it is asked (the demo state asks when it is seeded). Null when lib/demo cannot be read: never a throw, because the demo state calls this. */
export function loadedStamp(): DemoStamp | null {
  const g = globalThis as unknown as Record<symbol, DemoStamp | null | undefined>;
  if (g[KEY] === undefined) {
    try {
      g[KEY] = { fingerprint: workingTreeFingerprint(), pinned_now: process.env.NOMINARA_DEMO_NOW ?? null, instance: `${process.pid}-${performance.timeOrigin}` };
    } catch {
      g[KEY] = null;
    }
  }
  return g[KEY];
}
