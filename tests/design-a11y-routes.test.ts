// @vitest-environment node
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AUTHED_ROUTES, EXEMPT, PORTAL_ROUTES, PUBLIC_ROUTES } from "../e2e/a11y-routes";

const ROOT = join(__dirname, "..");
function pages(dir: string): string[] {
  return readdirSync(join(ROOT, dir)).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(join(ROOT, p)).isDirectory()) return pages(p);
    return name === "page.tsx" ? [p] : [];
  });
}
/** app/(group)/p/[project]/overview/page.tsx -> /p/[project]/overview */
const routeOf = (file: string) => "/" + file.replace(/^app\//, "").replace(/\/?page\.tsx$/, "").split("/").filter((s) => !/^\(.*\)$/.test(s)).join("/");
const matches = (pattern: string, concrete: string) => new RegExp("^" + pattern.replace(/\[[^\]]+\]/g, "[^/?]+").replace(/\/$/, "") + "/?(\\?.*)?$").test(concrete) || (pattern === "/" && concrete === "/");

describe("STORY-087 scenario 20: the accessibility pass walks every route", () => {
  const visited = [...PUBLIC_ROUTES, ...AUTHED_ROUTES, ...PORTAL_ROUTES];

  it("STORY-087 scenario 20: every app page is either visited by the axe pass or exempt with a stated reason", () => {
    const uncovered = pages("app").filter((f) => !(f in EXEMPT) && !visited.some((r) => matches(routeOf(f), r)));
    expect(uncovered).toEqual([]);
  });

  it("STORY-087 scenario 20 (control): a page nobody listed is reported", () => {
    expect(matches("/p/[project]/overview", "/p/stripe-payments/overview")).toBe(true);
    expect(matches("/p/[project]/brand-new", "/p/stripe-payments/overview")).toBe(false);
    expect(visited.some((r) => matches("/brand-new-route", r))).toBe(false);
  });

  it("STORY-087 scenario 20: every exemption names a page that still exists and gives a reason", () => {
    const all = new Set(pages("app"));
    for (const [f, why] of Object.entries(EXEMPT)) {
      expect(all.has(f)).toBe(true);
      expect(why.length).toBeGreaterThan(10);
    }
  });
});
