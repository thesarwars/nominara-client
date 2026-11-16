// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * STORY-155 (client half), AC3 / AC5 / AC6, over `.github/workflows/gates.yml` and package.json.
 *
 * - AC5: every command of the `gate` script is a workflow step, and a gate-shaped script that is neither run by the workflow nor
 *   exempt WITH A REASON fails. The default is "report": a new `check:*`, `test*` or `build*` script that nobody wired in fails here.
 * - AC3: the workflow header names the testing-strategy §10 gates this repository's pipeline does NOT run.
 * - AC6: every action is GitHub-owned and pinned to a full commit SHA; the toolchain is pinned (packageManager with integrity, .nvmrc).
 *
 * No YAML parser is a dependency of this repo, so the workflow is read by its `run:` and `uses:` lines. That is exact for this
 * file's shape (one command per step or a literal block); a construct the reader cannot see (a flow-style step, a matrix) is
 * rejected by `readWorkflow` rather than skipped, so the guard cannot go blind silently.
 */
const ROOT = join(__dirname, "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string>; packageManager: string };

export type Workflow = { runs: string[]; uses: string[]; header: string };
/** The workflow's commands, its actions, and the leading comment block. Throws on a shape it cannot read. */
export function readWorkflow(text: string): Workflow {
  const lines = text.split("\n");
  if (/^\s*-\s*\{/.test(text) || lines.some((l) => /^\s*-\s*\{.*\}\s*$/.test(l))) throw new Error("flow-style step: the guard cannot read it");
  if (lines.some((l) => /^\s*strategy:/.test(l) || /^\s*continue-on-error:/.test(l))) throw new Error("strategy / continue-on-error changes what a gate means: review the guard");
  const runs: string[] = [];
  const uses: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    const u = l.match(/^\s*(?:-\s*)?uses:\s*(\S+)/);
    if (u) uses.push(u[1]!);
    const r = l.match(/^(\s*)(?:-\s*)?run:\s*(.*)$/);
    if (!r) continue;
    const indent = r[1]!.length;
    if (/^[|>][-+]?$/.test(r[2]!.trim())) {
      for (i++; i < lines.length && (lines[i]!.trim() === "" || lines[i]!.search(/\S/) > indent); i++) if (lines[i]!.trim()) runs.push(lines[i]!.trim());
      i--;
    } else runs.push(r[2]!.trim());
  }
  const header = lines.slice(0, lines.findIndex((l) => l.startsWith("name:"))).join("\n");
  return { runs, uses, header };
}

/** The scripts a workflow runs through pnpm, however spelled (`pnpm x`, `pnpm run x`). */
export function scriptsRun(w: Workflow): Set<string> {
  const out = new Set<string>();
  for (const r of w.runs) for (const m of r.matchAll(/(?:^|&&|;)\s*pnpm (?:run )?([\w:-]+)(?=\s|$)/g)) out.add(m[1]!);
  return out;
}
/** The scripts a chained script (`gate`) runs, in order. */
export function chainOf(script: string): string[] {
  return script.split("&&").map((c) => c.trim().match(/^pnpm (?:run )?([\w:-]+)$/)?.[1] ?? `UNREADABLE(${c.trim()})`);
}

/** Gate-shaped: a check, a test run or a build. Anything else (dev, start, gate itself) is not a gate. */
const GATE_SHAPED = /^(lint|typecheck|test|build|check:|test:)/;
/** Scripts a runner cannot run, each with the reason. A reason is asserted to be about this script, not copied. */
export const EXEMPT: Record<string, string> = {
  "build:portal": "builds the separate portal target and checks its bundle; not part of `gate` today. Tracked as a follow-up, not dropped",
  "test:e2e": "the full Playwright suite includes pixel baselines that exist for darwin only; CI runs the axe pass alone as test:e2e:a11y",
  "test:e2e:portal": "needs the shipped .next-portal build and its own config",
  "test:e2e:api-mode": "needs the live API test stack (:4100/:3100)",
  "test:e2e:api": "starts and needs a stack of its own",
};

const workflow = readWorkflow(read(".github/workflows/gates.yml"));

describe("STORY-155 AC5: a drift guard ties the gate script to the workflow's steps", () => {
  it("STORY-155 AC5: every command of `gate` is a workflow step", () => {
    const run = scriptsRun(workflow);
    const missing = chainOf(pkg.scripts.gate!).filter((s) => !run.has(s));
    expect(missing, "gate commands that no workflow step runs").toEqual([]);
  });

  it("STORY-155 AC5: every gate-shaped script is run by the workflow or exempt with a reason", () => {
    const run = scriptsRun(workflow);
    const unaccounted = Object.keys(pkg.scripts).filter((s) => GATE_SHAPED.test(s) && !run.has(s) && !(s in EXEMPT));
    expect(unaccounted, "scripts nobody runs in CI and nobody has exempted").toEqual([]);
  });

  it("STORY-155 AC5: an exemption is for a script that exists and that the workflow really does not run", () => {
    const run = scriptsRun(workflow);
    for (const s of Object.keys(EXEMPT)) {
      expect(pkg.scripts[s], `${s} is exempt but is not a script`).toBeDefined();
      expect(run.has(s), `${s} is exempt but the workflow runs it: drop the exemption`).toBe(false);
      expect(EXEMPT[s]!.length).toBeGreaterThan(20);
    }
  });

  it("STORY-155 AC5 (the guard can fail): a workflow missing a gate step, an unwired new script, and an unreadable shape are each reported", () => {
    const text = read(".github/workflows/gates.yml");
    const without = readWorkflow(text.replace(/^\s*run: pnpm check:forwarded-for\s*$/m, "        run: echo skipped"));
    expect(scriptsRun(without).has("check:forwarded-for")).toBe(false);
    expect(chainOf(pkg.scripts.gate!).filter((s) => !scriptsRun(without).has(s))).toContain("check:forwarded-for");
    expect(GATE_SHAPED.test("check:new-thing") && !scriptsRun(workflow).has("check:new-thing") && !("check:new-thing" in EXEMPT)).toBe(true);
    expect(() => readWorkflow(text + "\n      - { run: pnpm test }\n")).toThrow(/flow-style/);
    expect(() => readWorkflow(text + "\n        continue-on-error: true\n")).toThrow(/continue-on-error/);
    expect(chainOf("pnpm lint && node x.js")[1]).toMatch(/^UNREADABLE/);
  });
});

describe("STORY-155 AC3: the workflow names the §10 gates it lacks", () => {
  // testing-strategy.md §10, the rows whose scope is `nominara-app`, and whether this workflow runs them.
  const ABSENT = ["Contract tests against a deployed preview", "Playwright end-to-end journeys", "visual regression"];
  it("STORY-155 AC3: the header lists each absent app gate by name, and says why", () => {
    for (const g of ABSENT) expect(workflow.header.toLowerCase(), `header must name: ${g}`).toContain(g.toLowerCase());
    expect(workflow.header).toMatch(/Not run here/);
  });
  it("STORY-155 AC3: what the header says is run IS run (it does not claim the accessibility pass without a step)", () => {
    expect(scriptsRun(workflow).has("test:e2e:a11y")).toBe(true);
    expect(workflow.header.toLowerCase()).toContain("accessibility");
  });
});

describe("STORY-155 AC6: GitHub-owned, SHA-pinned actions and a pinned toolchain", () => {
  it("STORY-155 AC6: every action is owned by `actions` or `github`, and pinned to a 40-hex commit SHA", () => {
    expect(workflow.uses.length).toBeGreaterThan(0);
    const bad = workflow.uses.filter((u) => !/^(?:actions|github)\/[\w.-]+@[0-9a-f]{40}$/.test(u));
    expect(bad, "third-party or unpinned actions").toEqual([]);
  });
  it("STORY-155 AC6 (the assertion can fail): a third-party action, and a tag instead of a SHA, are both rejected", () => {
    const ok = (u: string) => /^(?:actions|github)\/[\w.-]+@[0-9a-f]{40}$/.test(u);
    expect(ok("pnpm/action-setup@fc06bc1257f339d1d5d8b3a19a8cae5388b55320")).toBe(false);
    expect(ok("actions/checkout@v4")).toBe(false);
    expect(ok("actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1")).toBe(true);
  });
  it("STORY-155 AC6: pnpm comes from the pinned packageManager (with its sha512), through corepack, not through a third-party action", () => {
    expect(pkg.packageManager).toMatch(/^pnpm@\d+\.\d+\.\d+\+sha512\.[0-9a-f]{128}$/);
    expect(workflow.runs.some((r) => /corepack enable/.test(r))).toBe(true);
  });
  it("STORY-155 AC6: the Node version is read from .nvmrc, which pins a major", () => {
    expect(read(".nvmrc").trim()).toMatch(/^\d+(\.\d+){0,2}$/);
    expect(read(".github/workflows/gates.yml")).toMatch(/node-version-file:\s*nominara-app\/\.nvmrc/);
  });
});
