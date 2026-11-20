import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DemoStamp } from "../lib/demo/stamp";
import { usedServerRefusal } from "./server-freshness";

/** Where a run leaves the identity of the server it exercised, so the next run can tell it is looking at a used one. */
export const MARKER = path.join(tmpdir(), "nominara-e2e-server-used.json");
/** Which projects and files this invocation runs, read from the command line (globalSetup is handed the whole config, not the filter). */
export function runShape(argv: string[]): { runsPixels: boolean; runsOthers: boolean } {
  const flag = (name: string) => argv.flatMap((a, i) => (a === `--${name}` ? [argv[i + 1] ?? ""] : a.startsWith(`--${name}=`) ? [a.slice(name.length + 3)] : []));
  const projects = flag("project");
  const files = argv.slice(2).filter((a, i, all) => !a.startsWith("-") && !/^--(project|reporter|grep|workers|retries|config|timeout)$/.test(all[i - 1] ?? "") && a !== "test");
  const pixelFile = (f: string) => f.includes("design-literal-sweep-visual");
  const runsPixels = (projects.length === 0 || projects.includes("pixels")) && (files.length === 0 || files.some(pixelFile));
  const runsOthers = (projects.length === 0 || projects.some((p) => p !== "pixels")) && (files.length === 0 || files.some((f) => !pixelFile(f)));
  return { runsPixels, runsOthers };
}

export default async function globalSetup() {
  const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
  const res = await fetch(new URL("/api/demo/stamp", baseURL)).catch(() => null);
  const stamp = res?.ok ? ((await res.json()) as DemoStamp) : null;
  const last = existsSync(MARKER) ? (JSON.parse(readFileSync(MARKER, "utf8")) as { baseURL: string; started_at: string }) : null;
  const why = usedServerRefusal(stamp, last, baseURL);
  const shape = runShape(process.argv);
  // One refusal, up front, for a run that includes the pixel project: its baselines are only valid on a server no earlier run has touched.
  if (why && shape.runsPixels) throw new Error(why);
  if (stamp?.started_at && shape.runsOthers) writeFileSync(MARKER, JSON.stringify({ baseURL, started_at: stamp.started_at }));
}
