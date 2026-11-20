import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DemoStamp } from "../lib/demo/stamp";
import { usedServerRefusal } from "./server-freshness";

/** Where a run leaves the identity of the server it exercised, so the next run can tell it is looking at a used one. */
export const MARKER = path.join(tmpdir(), "nominara-e2e-server-used.json");
/** Set for the workers when this run is against a server an earlier run already used; the pixel spec refuses on it. */
export const USED_ENV = "NOMINARA_E2E_SERVER_USED";

/** A run that only executes the pixel project leaves the demo state as it found it, so it must not mark the server used. */
const pixelsOnly = (argv: string[]) => argv.some((a, i) => (a === "--project=pixels" || (a === "--project" && argv[i + 1] === "pixels")) || a.includes("design-literal-sweep-visual"));

export default async function globalSetup() {
  const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
  const res = await fetch(new URL("/api/demo/stamp", baseURL)).catch(() => null);
  const stamp = res?.ok ? ((await res.json()) as DemoStamp) : null;
  const last = existsSync(MARKER) ? (JSON.parse(readFileSync(MARKER, "utf8")) as { baseURL: string; started_at: string }) : null;
  const why = usedServerRefusal(stamp, last, baseURL);
  if (why) process.env[USED_ENV] = why;
  else delete process.env[USED_ENV];
  if (stamp?.started_at && !pixelsOnly(process.argv)) writeFileSync(MARKER, JSON.stringify({ baseURL, started_at: stamp.started_at }));
}
