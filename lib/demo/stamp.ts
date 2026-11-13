/**
 * DEMO ONLY. What the running demo server was started from, so a pixel run can refuse a server built from other code (STORY-196 AC3).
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

/** The stamp of THIS process: taken once, the first time it is asked (the demo state asks when it is seeded). */
export function loadedStamp(): DemoStamp {
  const g = globalThis as unknown as Record<symbol, DemoStamp | undefined>;
  return (g[KEY] ??= { fingerprint: workingTreeFingerprint(), pinned_now: process.env.NOMINARA_DEMO_NOW ?? null });
}
