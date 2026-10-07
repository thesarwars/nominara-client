// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * NEW-A-1: lib/api/contract.ts derives every Track A type, and nothing in lib/api calls `pending()`
 * for an endpoint the generated client already serves.
 */
const clientTypes = readFileSync(join(process.cwd(), "node_modules/@nominara/client/dist/types.d.ts"), "utf8");

/** `"/v1/x": { ... get: operations[..]; put?: never; ... }` -> { "/v1/x": Set("GET") } */
function servedOperations(): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const blocks = clientTypes.split(/\n {4}"(\/v1\/[^"]+)": \{\n/).slice(1);
  for (let i = 0; i < blocks.length; i += 2) {
    const methods = new Set<string>();
    for (const m of blocks[i + 1]!.split("\n    };")[0]!.matchAll(/^ {8}(get|put|post|delete|patch): operations\[/gm)) methods.add(m[1]!.toUpperCase());
    out.set(blocks[i]!.replace(/\{[^}]+\}/g, "{}"), methods);
  }
  return out;
}

function pendingCalls(): { file: string; method: string; path: string }[] {
  const dir = join(process.cwd(), "lib/api");
  const calls: { file: string; method: string; path: string }[] = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".ts") && f !== "transport.ts")) {
    const src = readFileSync(join(dir, file), "utf8");
    for (const m of src.matchAll(/pending(?:<[^>]*>)?\(\s*"(GET|POST|PATCH|PUT|DELETE)",\s*[`"]([^`"?]*)/g)) {
      calls.push({ file, method: m[1]!, path: `/v1${m[2]!.replace(/\$\{[^}]+\}/g, "{}")}` });
    }
  }
  return calls;
}

/**
 * Plan/tasks: the UI's `Task` (pending.ts) carries source label, measured impact, patch and playbook
 * domain that the served task row does not have, so moving it is a Plan-screen change, not a
 * wrapper swap. Each entry must STILL be a duplicate (the list can only shrink), and any other
 * duplicate fails the test.
 */
const UNMIGRATED = new Set(["GET /v1/projects/{}/tasks", "PATCH /v1/tasks/{}"]);

describe("NEW-A-1: the typed client is used wherever it serves the endpoint", () => {
  it("served operations are parsed from the built client", () => {
    const served = servedOperations();
    expect(served.size).toBeGreaterThan(40);
    expect(served.get("/v1/me")).toEqual(new Set(["GET", "PATCH"]));
  });

  it("no pending() call targets a method+path the client already serves", () => {
    const served = servedOperations();
    const duplicates = pendingCalls().filter((c) => served.get(c.path)?.has(c.method));
    expect(duplicates.filter((c) => !UNMIGRATED.has(`${c.method} ${c.path}`))).toEqual([]);
  });

  it("the unmigrated list only shrinks: every entry is still a duplicate", () => {
    const served = servedOperations();
    const still = new Set(pendingCalls().filter((c) => served.get(c.path)?.has(c.method)).map((c) => `${c.method} ${c.path}`));
    expect([...UNMIGRATED].filter((e) => !still.has(e))).toEqual([]);
  });

  it("pending.ts declares no shape for an endpoint the client serves", () => {
    const header = readFileSync(join(process.cwd(), "lib/api/pending.ts"), "utf8").split("*/")[0]!;
    const served = servedOperations();
    const listed = [...header.matchAll(/^ \*\s+(GET|POST|PATCH|PUT|DELETE)\s+(\/\S+)/gm)].map((m) => ({ method: m[1]!, path: `/v1${m[2]!.replace(/\{[^}]+\}/g, "{}")}` }));
    expect(listed.length).toBeGreaterThan(0);
    expect(listed.filter((l) => served.get(l.path)?.has(l.method))).toEqual([]);
  });
});
