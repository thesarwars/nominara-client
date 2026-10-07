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
