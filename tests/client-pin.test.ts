// @vitest-environment node
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkClientPin, hashClientFiles } from "@/lib/build/check-client-pin";

/**
 * STORY-086 Query AC6 (scenario 15): the generated client is pinned exactly, and a drift fails the build.
 * `@nominara/client` is file-linked at 0.0.0 until STORY-023 AC6 publishes a semver, so the pin is a version PLUS a hash of the
 * built client the app actually executes (its dist): a changed contract with an unchanged version number is still drift.
 */
const files = { "index.js": "export const a = 1;", "types.d.ts": "export type A = 1;" };
const pkg = (over: Record<string, unknown> = {}, dep = "file:../nominara-api/client") => ({
  dependencies: { "@nominara/client": dep },
  nominara: { clientPin: "0.0.0", clientDistSha256: hashClientFiles(files), ...over },
});
const installed = (over: { version?: string; files?: Record<string, string> } = {}) => ({ version: "0.0.0", files, ...over });

describe("STORY-086 Query AC6: client pin check", () => {
  it("STORY-086 scenario 15: an installed client that matches the pin and the recorded hash passes", () => {
    expect(checkClientPin(pkg(), installed())).toEqual([]);
  });
  it("STORY-086 scenario 15: bumping the published client version fails until the pin is updated", () => {
    const problems = checkClientPin(pkg(), installed({ version: "0.0.1" }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/0\.0\.1.*0\.0\.0|pin/);
    expect(checkClientPin(pkg({ clientPin: "0.0.1" }), installed({ version: "0.0.1" }))).toEqual([]);
  });
  it("STORY-086 scenario 15: a regenerated client with the SAME version number is still drift (the hash catches it)", () => {
    const problems = checkClientPin(pkg(), installed({ files: { ...files, "types.d.ts": "export type A = 2;" } }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/hash|dist/i);
  });
  it("STORY-086 scenario 15: the hash is over names and contents, independent of file order", () => {
    expect(hashClientFiles({ b: "2", a: "1" })).toBe(hashClientFiles({ a: "1", b: "2" }));
    expect(hashClientFiles({ a: "1", b: "2" })).not.toBe(hashClientFiles({ a: "12" }));
    expect(hashClientFiles({ ab: "" })).not.toBe(hashClientFiles({ a: "b" }));
  });
  it("STORY-086 scenario 15: a published dependency must be an exact version, never a range", () => {
    for (const range of ["^0.0.0", "~0.0.0", ">=0.0.0", "latest", "0.x", "*"]) expect(checkClientPin(pkg({}, range), installed()).join(" ")).toMatch(/exact/);
    expect(checkClientPin(pkg({}, "0.0.0"), installed())).toEqual([]);
  });
  it("STORY-086 scenario 15: the pin and the hash must be recorded, and the client must be installed", () => {
    expect(checkClientPin(pkg({ clientPin: undefined }), installed())).not.toEqual([]);
    expect(checkClientPin(pkg({ clientDistSha256: undefined }), installed())).not.toEqual([]);
    expect(checkClientPin(pkg(), null)).not.toEqual([]);
    expect(checkClientPin({ dependencies: {}, nominara: {} }, installed())).not.toEqual([]);
  });
});

describe("STORY-086 Query AC6: the gate script itself", () => {
  it("runs under bare node with no warning on stderr, and the Node floor that type-stripping needs is declared", () => {
    const r = spawnSync("pnpm", ["--silent", "check:client-pin"], { encoding: "utf8" });
    expect(r.status).toBe(0);
    expect(r.stderr).not.toContain("MODULE_TYPELESS_PACKAGE_JSON");
    const engines = JSON.parse(readFileSync("package.json", "utf8")).engines?.node as string | undefined;
    expect(Number(engines?.match(/(\d+)/)?.[1])).toBeGreaterThanOrEqual(22);
  });
});
