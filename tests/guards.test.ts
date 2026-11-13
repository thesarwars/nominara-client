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

  it("app/api holds only the auth proxy, the tool SSE relay (streams cannot use server actions), the report download door (a browser navigation, STORY-180), the retention export download door (the same, STORY-185) and the demo event stream", () => {
    const routes = files("app/api").map((f) => f.split("/").slice(2).join("/"));
    expect(routes.every((r) => r.startsWith("auth/") || r.startsWith("demo/") || r === "stream/tools/[tool]/route.ts" || r === "exports/[id]/download/route.ts" || r === "retention-export/[id]/download/route.ts")).toBe(true);
  });

  it("the portal build target compiles only the portal: its root layout, /r/{token}, the session mint, the telemetry beat and robots.txt", () => {
    const portalFiles = files("app").filter((f) => /\.portal\.tsx?$/.test(f)).sort();
    expect(portalFiles).toEqual(["app/(portal)/r/[token]/page.portal.tsx", "app/api/auth/portal-session/route.portal.ts", "app/api/auth/portal-telemetry/route.portal.ts", "app/layout.portal.tsx", "app/robots.txt/route.portal.ts"]);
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

/**
 * Per-store allow-list of DATA fields (not actions). The heuristic above only recognises shapes it already knows, so this makes the
 * default "report": a new field in any store fails here until it is reviewed against "server data never enters a client store".
 *
 * Why the two useLiveStore fields count as client UI state and are allowed:
 *  - `notices`: the notification centre's own entries, composed client-side from copy constants when an event arrives (title/body/href/read).
 *    They are a UI log of "what the operator was told", not a cached copy of a server resource; no screen reads them as data.
 *  - `degradedEngines`: the engine pip's engine-key -> { since, observedAt }, written by RealtimeBridge from engine.degraded: the PUSH only.
 *    The server's per-engine status (GET /v1/engines/status, STORY-031) lives in the query cache under qk.engineStatus and is never
 *    copied into this store; useDegradedEngines merges the two at render. It is ephemeral, never rendered as a metric.
 *  Both are cleared by `reset()` on a workspace switch, so nothing survives into another tenant.
 */
const STORE_DATA_FIELDS: Record<string, string[]> = {
  "lib/stores/useCommandBar.ts": ["open"],
  "lib/stores/useFilterStore.ts": ["byProject"],
  "lib/stores/useLiveStore.ts": ["connection", "degradedEngines", "notices"],
  "lib/stores/useWorkspaceStore.ts": ["activeWorkspaceId", "dashboard", "density", "projectSort", "sidebarCollapsed", "theme"],
};
/** Non-function members of a store's `interface *State { ... }`. */
function storeDataFields(src: string): string[] {
  const body = /interface\s+\w*State\s*\{([\s\S]*?)\n\}/.exec(src)?.[1] ?? "";
  return [...body.matchAll(/^\s{2}(\w+)\??:\s*(.+)$/gm)].filter((m) => !m[2]!.includes("=>")).map((m) => m[1]!).sort();
}
describe("STORY-086 State AC5 (scenario 10): every store data field is on a reviewed allow-list", () => {
  it("STORY-086 scenario 10: each store's data fields equal its allow-list (an unlisted field is reported, never assumed fine)", () => {
    for (const [f, fields] of Object.entries(STORE_DATA_FIELDS)) {
      const src = read(f);
      const found = f.endsWith("useCommandBar.ts") ? [...src.matchAll(/^\s{2}(\w+):\s*(?:false|true|null|\[\]|\{\}|["'\d])/gm)].map((m) => m[1]!).sort() : storeDataFields(src);
      expect({ f, found }).toEqual({ f, found: fields });
    }
  });
  it("STORY-086 scenario 10 (control): an added data field is reported, an added action is not", () => {
    expect(storeDataFields("interface XState {\n  a: string;\n  runs2: Foo[];\n  go: () => void;\n}\n")).toEqual(["a", "runs2"]);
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

// STORY-087 Honesty AC3 (ui-ux §4): the blend is never rendered alone, anywhere. Only the metrics primitives may read the blended score
// for display; there is no allow-list, so a new screen that prints it directly fails here.
// Any property access to a `blended` field is a read, however it is then printed ({r.blended}, .toFixed, a template string). Type
// positions (`blended:` in an object type, `["blended"]`) are not property accesses and pass. The default is to report: only the
// named non-score sub-objects (metrics, confidence, ...) pass, so a new score field on `blended` is reported without anyone touching this list.
// A line that hands the value straight to a Blended* primitive is the sanctioned path.
const BLEND_READS = [/visibility_blended/, /blended\??\.visibility_score/, /fmtScore\([^)]*blend/i, /\w\??\.blended\b(?!\??\.(?:metrics|metrics_delta|confidence|measured_cells|attributes)\b)/];
export function blendReads(src: string): string[] {
  const lines = src.split("\n").filter((l) => !/<Blended\w*[\s/>]/.test(l)).join("\n");
  return BLEND_READS.filter((re) => re.test(lines)).map(String);
}

describe("STORY-087 scenario 9 / Honesty AC3: the blend renders only through the per-engine primitives", () => {
  it("STORY-087 scenario 9: no component or route outside components/metrics/index.tsx reads a blended score for display", () => {
    const offenders = [...files("components"), ...files("app")]
      .filter((f) => f !== join("components", "metrics", "index.tsx"))
      .flatMap((f) => blendReads(read(f)).map((r) => `${f}: ${r}`));
    expect(offenders).toEqual([]);
  });
  it("STORY-087 scenario 9 (control): the detector reports each way a screen could print a bare blend", () => {
    expect(blendReads("fmtScore(r.visibility_blended)")).not.toEqual([]);
    expect(blendReads("fmtScore(sc.blended.visibility_score)")).not.toEqual([]);
    expect(blendReads("fmtScore(r.blended)")).not.toEqual([]);
    expect(blendReads("<td>{r.blended}</td>")).not.toEqual([]);
    expect(blendReads("{s.blended.toFixed(1)}")).not.toEqual([]);
    expect(blendReads("`${sc?.blended}`")).not.toEqual([]);
    expect(blendReads("const n = sc.blended.metrics.cells_total")).toEqual([]);
    expect(blendReads("{sc.blended.some_new_score}")).not.toEqual([]);
    expect(blendReads("<BlendedInline score={r.blended} engines={set} />")).toEqual([]);
    expect(blendReads("type X = { blended: number | null }")).toEqual([]);
    expect(blendReads("<BlendedInline score={x} engines={e} />")).toEqual([]);
  });
});
