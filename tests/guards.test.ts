// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..");
function files(dir: string, exts = [".ts", ".tsx"]): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, dir))) {
    const p = join(dir, name);
    if (statSync(join(ROOT, p)).isDirectory()) out.push(...files(p, exts));
    else if (exts.some((e) => p.endsWith(e))) out.push(p);
  }
  return out;
}
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

describe("repository guards (ui-ux §5–§7, project-structure §3)", () => {
  it("no hex colour literal in components or routes — semantic tokens only", () => {
    const offenders = [...files("components"), ...files("app")].filter((f) => /#[0-9a-fA-F]{3,8}\b/.test(read(f).replace(/&#\d+;/g, "")));
    expect(offenders).toEqual([]);
  });

  it("NFR-ANL-05: the copy constants never assert causation", () => {
    expect(read("lib/copy/metrics.ts")).not.toMatch(/\bcaused\b|because of/i);
  });

  it("components never call a chart library directly — only the wrappers", () => {
    const direct = [...files("components"), ...files("app")].filter((f) => f !== join("components", "metrics", "Sparkline.tsx") && /from "(uplot|recharts)"/.test(read(f)));
    expect(direct).toEqual([]);
  });

  it("app/api holds only the auth proxy, the tool SSE relay (streams cannot use server actions) and the demo event stream", () => {
    const routes = files("app/api").map((f) => f.split("/").slice(2).join("/"));
    expect(routes.every((r) => r.startsWith("auth/") || r.startsWith("demo/") || r === "stream/tools/[tool]/route.ts")).toBe(true);
  });

  it("the portal build target compiles only the portal: its root layout, /r/{token} and the session mint", () => {
    const portalFiles = files("app").filter((f) => /\.portal\.tsx?$/.test(f)).sort();
    expect(portalFiles).toEqual(["app/(portal)/r/[token]/page.portal.tsx", "app/api/auth/portal-session/route.portal.ts", "app/layout.portal.tsx"]);
    const cfg = read("next.config.ts");
    expect(cfg).toMatch(/pageExtensions: portal \? \["portal\.tsx", "portal\.ts"\]/);
    expect(cfg).toMatch(/distDir: portal \? "\.next-portal"/);
  });

  it("the browser never talks to the API origin: no client component reads NOMINARA_API_URL", () => {
    const leaking = [...files("components"), ...files("app")].filter((f) => read(f).includes("NOMINARA_API_URL"));
    expect(leaking).toEqual([]);
  });
});

// STORY-086 State AC5 / Query AC2: appended blocks (tests/guards.test.ts is shared with STORY-087; append, never restructure).

/** Server-shaped data in a store module: an import of the API contract/client/wrappers, or a field keyed by a server id. */
function serverDataInStore(src: string): string[] {
  const hits: string[] = [];
  if (/from\s+["'](@nominara\/client|@\/lib\/api\/[^"']*)["']/.test(src)) hits.push("imports the API contract, client or a resource wrapper");
  if (/\b(?:run_id|project_id|workspace_id|task_id|result_id)\s*[?]?:/.test(src)) hits.push("declares a server-id field (a payload copied from a response or event)");
  if (/\bruns\s*:\s*Record</.test(src)) hits.push("holds run progress copied from realtime events");
  return hits;
}

describe("STORY-086 State AC5 (scenario 10): server data never enters a client store", () => {
  const stores = () => files("lib/stores").filter((f) => !f.endsWith(".test.ts"));

  it("STORY-086 scenario 10: no module under lib/stores/ imports the API contract or holds a server payload", () => {
    const offenders = stores().flatMap((f) => serverDataInStore(read(f)).map((why) => `${f}: ${why}`));
    expect(offenders).toEqual([]);
  });

  it("STORY-086 scenario 10 (control): the detector flags a store that copies a response, so the test above can fail", () => {
    expect(serverDataInStore(`import type { Project } from "@/lib/api/contract";\nexport const s = create(() => ({ projects: [] as Project[] }));`)).not.toEqual([]);
    expect(serverDataInStore(`interface S { runs: Record<string, R>; }`)).not.toEqual([]);
    expect(serverDataInStore(`interface R { run_id: string; }`)).not.toEqual([]);
    expect(serverDataInStore(`interface S { sidebarCollapsed: boolean; projectSort: "name" }`)).toEqual([]);
  });

  it("STORY-086 scenario 10: the store directory is exactly the known set (a new store is reviewed against this rule)", () => {
    expect(stores().sort()).toEqual(["lib/stores/persist.ts", "lib/stores/useCommandBar.ts", "lib/stores/useFilterStore.ts", "lib/stores/useLiveStore.ts", "lib/stores/useWorkspaceStore.ts"]);
  });
});

describe("STORY-086 Query AC2 (scenario 11): no blanket invalidation anywhere in the app", () => {
  const blanket = /\b(?:invalidateQueries|refetchQueries|resetQueries)\(\s*(?:\)|\{\s*\}\s*\))/;
  it("STORY-086 scenario 11: no source file calls invalidateQueries/refetchQueries/resetQueries without a key or predicate", () => {
    const offenders = [...files("app"), ...files("components"), ...files("lib")].filter((f) => blanket.test(read(f)));
    expect(offenders).toEqual([]);
  });
  it("STORY-086 scenario 11 (control): the pattern catches the blanket forms", () => {
    expect(blanket.test("qc.invalidateQueries()")).toBe(true);
    expect(blanket.test("qc.invalidateQueries({})")).toBe(true);
    expect(blanket.test("qc.refetchQueries( )")).toBe(true);
    expect(blanket.test("qc.invalidateQueries({ queryKey: qk.tasks(ws, p) })")).toBe(false);
  });
});
