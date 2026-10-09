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

/**
 * The path argument of a pending() call, read as a TEMPLATE LITERAL: `${...}` expressions (which may contain
 * their own `?`, quotes and nested template literals) become `{}` (or `?` when the expression yields a query string),
 * and the path ends at the first `?`.
 * Checkpoint 4: the earlier regex stopped at the `?` inside `${x ? ... : ""}` and never matched such a call.
 */
function pathArgument(src: string, from: number): string {
  const quote = src[from]!;
  let out = "";
  for (let i = from + 1; i < src.length; i++) {
    const c = src[i]!;
    if (c === quote) return out;
    if (c === "$" && src[i + 1] === "{") {
      let depth = 1;
      const start = (i += 2);
      while (i < src.length && depth > 0) {
        if (src[i] === "{") depth++;
        else if (src[i] === "}") depth--;
        i++;
      }
      // An expression that yields a literal "?..." is the query string; any other is a path parameter.
      out += /[`"']\?/.test(src.slice(start, i - 1)) ? "?" : "{}";
      i--;
      continue;
    }
    out += c;
  }
  return out;
}

function pendingCalls(): { file: string; method: string; path: string }[] {
  const dir = join(process.cwd(), "lib/api");
  const calls: { file: string; method: string; path: string }[] = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".ts") && f !== "transport.ts")) {
    const src = readFileSync(join(dir, file), "utf8");
    for (const m of src.matchAll(/pending(?:<[^>]*>)?\(\s*"(GET|POST|PATCH|PUT|DELETE)",\s*(?=[`"])/g)) {
      calls.push({ file, method: m[1]!, path: `/v1${pathArgument(src, m.index! + m[0].length).split("?")[0]}` });
    }
  }
  return calls;
}

it("NEW-A-1 (checkpoint-4): the guard reads a path whose template holds a ternary with a '?' and a nested template literal", () => {
  const src = 'pending("GET", `/audit-log${p.size ? `?${p}` : ""}`)';
  expect(pathArgument(src, src.indexOf("`")).split("?")[0]).toBe("/audit-log");
});

describe("NEW-A-1: the typed client is used wherever it serves the endpoint", () => {
  it("served operations are parsed from the built client", () => {
    const served = servedOperations();
    expect(served.size).toBeGreaterThan(40);
    expect(served.get("/v1/me")).toEqual(new Set(["GET", "PATCH"]));
  });

  it("no pending() call targets a method+path the client already serves", () => {
    const served = servedOperations();
    const duplicates = pendingCalls().filter((c) => served.get(c.path)?.has(c.method));
    expect(duplicates).toEqual([]);
  });

  it("pending.ts declares no shape for an endpoint the client serves", () => {
    const header = readFileSync(join(process.cwd(), "lib/api/pending.ts"), "utf8").split("*/")[0]!;
    const served = servedOperations();
    const listed = [...header.matchAll(/^ \*\s+(GET|POST|PATCH|PUT|DELETE)\s+(\/\S+)/gm)].map((m) => ({ method: m[1]!, path: `/v1${m[2]!.replace(/\{[^}]+\}/g, "{}")}` }));
    expect(listed.length).toBeGreaterThan(0);
    expect(listed.filter((l) => served.get(l.path)?.has(l.method))).toEqual([]);
  });
});
