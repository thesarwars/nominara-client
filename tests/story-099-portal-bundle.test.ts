// @vitest-environment node
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { scanPortalBundle, scanPortalSources } from "@/lib/build/check-portal-bundle";

/**
 * STORY-099 scenarios 1, 2 and 18 (AC "Application"): the portal build compiles no mutating route, and a BUILD-TIME check (not a test)
 * asserts the portal bundle holds no non-read client method and that no product route, store or mutation helper is reachable from it.
 * These specs drive the checker over synthetic trees (so the failure messages are proven) and over the real repository.
 */
const REPO = join(import.meta.dirname, "..");
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "portal-check-"));
  dirs.push(root);
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  }
  return root;
}
const PAGE = `import { read } from "@/lib/api/portal";\nexport default function P() { return read(); }\n`;
const CLEAN = {
  "app/(portal)/r/[token]/page.portal.tsx": PAGE,
  "lib/api/portal.ts": `export async function read() { return (await c()).GET("/v1/portal/overview", {}); }\n`,
};

describe("STORY-099 scenario 1: a mutating client call in the portal source fails the check, naming it", () => {
  it("STORY-099 scenario 1: a clean portal tree passes", () => {
    expect(scanPortalSources(tree(CLEAN)).problems).toEqual([]);
  });
  it.each(["POST", "PUT", "PATCH", "DELETE"])("STORY-099 scenario 1: a %s call to the client names the file, the method and the path", (verb) => {
    const root = tree({ ...CLEAN, "lib/api/portal.ts": `export async function read() { return (await c()).${verb}("/v1/projects", {}); }\n` });
    const { problems } = scanPortalSources(root);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("lib/api/portal.ts");
    expect(problems[0]).toContain(verb);
    expect(problems[0]).toContain("/v1/projects");
  });
  it("STORY-099 scenario 1: a mutation sent through the pending() helper counts too", () => {
    const root = tree({ ...CLEAN, "lib/api/portal.ts": `export const x = () => pending<void>("POST", "/projects", {});\n` });
    expect(scanPortalSources(root).problems.join("\n")).toMatch(/pending.*POST/s);
  });
  it("STORY-099 scenario 1: the check script exits non-zero with that message, which is what fails the build", () => {
    const root = tree({ ...CLEAN, "lib/api/portal.ts": `export async function read() { return (await c()).DELETE("/v1/projects/x", {}); }\n` });
    const r = spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", join(REPO, "scripts/check-portal-bundle.mjs"), "--root", root, "--sources-only"], { encoding: "utf8" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("lib/api/portal.ts");
    expect(r.stderr).toContain("DELETE");
  });
  it("STORY-099 scenario 1: a scan that finds no portal entry is a failure, not a pass", () => {
    expect(scanPortalSources(tree({ "lib/x.ts": "export {};\n" })).problems.join("\n")).toMatch(/no portal entry/i);
  });
});

describe("STORY-099 scenario 2: the shipped bundle holds no non-read client method", () => {
  it("STORY-099 scenario 2: a clean bundle passes; a mutating call site in any chunk fails and names the chunk", () => {
    const clean = tree({ "server/chunks/a.js": `a.GET("/v1/portal/overview",{})`, "server/app-paths-manifest.json": JSON.stringify({ "/r/[token]/page": "app/r/[token]/page.js" }) });
    expect(scanPortalBundle(clean).problems).toEqual([]);
    const dirty = tree({ "server/chunks/a.js": `(await c()).POST("/v1/projects",{})`, "static/chunks/b.js": `x.PATCH)("/v1/x",{})`, "server/app-paths-manifest.json": JSON.stringify({}) });
    const { problems } = scanPortalBundle(dirty);
    expect(problems.join("\n")).toContain("server/chunks/a.js");
    expect(problems.join("\n")).toContain("POST");
    expect(problems.join("\n")).toContain("static/chunks/b.js");
  });
  it("STORY-099 scenario 2: the openapi-fetch library's own method table is not a call site", () => {
    const lib = tree({ "server/chunks/lib.js": `return{GET(a,b){},PUT(a,b){},POST(a,b){},DELETE(a,b){}}`, "server/app-paths-manifest.json": "{}" });
    expect(scanPortalBundle(lib).problems).toEqual([]);
  });
  it("STORY-099 scenario 18: a product route in the build manifest fails; the portal's own routes pass", () => {
    const ok = tree({ "server/app-paths-manifest.json": JSON.stringify({ "/r/[token]/page": "x", "/api/auth/portal-session/route": "x", "/api/auth/portal-telemetry/route": "x", "/robots.txt/route": "x", "/_not-found/page": "x" }) });
    expect(scanPortalBundle(ok).problems).toEqual([]);
    const bad = tree({ "server/app-paths-manifest.json": JSON.stringify({ "/r/[token]/page": "x", "/(dashboard)/p/[slug]/page": "x" }) });
    expect(scanPortalBundle(bad).problems.join("\n")).toContain("/(dashboard)/p/[slug]/page");
    // Only the exact robots route is admitted: a sibling under it, or a mutating look-alike, is still a leaked route.
    const near = tree({ "server/app-paths-manifest.json": JSON.stringify({ "/r/[token]/page": "x", "/robots.txt/other/route": "x" }) });
    expect(scanPortalBundle(near).problems.join("\n")).toContain("/robots.txt/other/route");
  });
  it("STORY-099 scenario 2: an empty bundle directory is a failure (a check that scans nothing reports success forever)", () => {
    expect(scanPortalBundle(tree({ "x.txt": "" })).problems.join("\n")).toMatch(/no portal bundle|nothing to scan/i);
  });
});

describe("STORY-099 scenario 18: no product route, store or mutation helper is reachable from the portal", () => {
  it.each([
    ["a product store", "lib/stores/useWorkspaceStore.ts"],
    ["the realtime client", "lib/realtime/socket.ts"],
    ["a product route component", "app/(dashboard)/page.tsx"],
    ["a mutation helper module", "lib/api/projects.ts"],
  ])("STORY-099 scenario 18: importing %s from the portal fails, naming the import chain", (_what, target) => {
    const spec = "@/" + target.replace(/\.tsx?$/, "");
    const root = tree({ ...CLEAN, "app/(portal)/r/[token]/page.portal.tsx": `import "${spec}";\n${PAGE}`, [target]: "export const x = 1;\n" });
    const { problems } = scanPortalSources(root);
    expect(problems.join("\n")).toContain(target);
    expect(problems.join("\n")).toContain("page.portal.tsx");
  });
  it("STORY-099 scenario 18: reachability is transitive (portal -> component -> store)", () => {
    const root = tree({ ...CLEAN, "components/portal/X.tsx": `import "@/lib/stores/useFilterStore";\n`, "lib/stores/useFilterStore.ts": "export {};\n", "app/(portal)/r/[token]/page.portal.tsx": `import "@/components/portal/X";\n${PAGE}` });
    expect(scanPortalSources(root).problems.join("\n")).toContain("lib/stores/useFilterStore.ts");
  });
});

describe("STORY-099: the real repository", () => {
  it("STORY-099 scenarios 1, 18: the portal sources reach nothing mutating, no store and no product route", () => {
    const { files, problems } = scanPortalSources(REPO);
    expect(problems).toEqual([]);
    expect(files.length).toBeGreaterThan(5);
  });
  it("STORY-099 scenario 1: build:portal runs the check after the build (so it fails the build, not a test)", async () => {
    const pkg = (await import("../package.json")).default as { scripts: Record<string, string> };
    expect(pkg.scripts["build:portal"]).toMatch(/next build.*&&.*check-portal-bundle/);
  });
});
