// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { RESERVED_WORKSPACE_SLUGS, isReservedWorkspaceSlug } from "@/lib/api/reserved-slugs";

/**
 * STORY-195 AC2, owner decision 96(c): the workspace addresses the API refuses (`409 slug_reserved`). The generated client carries types only, so
 * the list is hand-copied (as lib/api/discovery-fields.ts is) and THIS test pins the copy to the API's own file, where it is exported "so the client can
 * warn before it asks". The API checkout is found beside this one: the worktree the client was installed from, or `nominara-api`.
 */
const CONTRACT = "contracts/workspaces/reserved-slugs.ts";
const candidates = [process.env.NOMINARA_API_DIR, "../api-wt-b8o", "../nominara-api"].filter((d): d is string => !!d).map((d) => resolve(process.cwd(), d, CONTRACT));
const found = candidates.find((f) => existsSync(f));

describe("STORY-195 AC2: the client's reserved-slug list", () => {
  it.skipIf(!found)("STORY-195 AC2: is exactly the API's RESERVED_WORKSPACE_SLUGS (same names, same order)", () => {
    const src = readFileSync(found!, "utf8");
    const body = /RESERVED_WORKSPACE_SLUGS: readonly string\[\] = \[([\s\S]*?)\];/.exec(src)?.[1] ?? "";
    const theirs = [...body.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    expect(theirs.length).toBeGreaterThan(8);
    expect([...RESERVED_WORKSPACE_SLUGS]).toEqual(theirs);
  });

  it("STORY-195 AC2: the product's own names are refused whatever their case, and an ordinary name is not", () => {
    for (const s of ["admin", "api", "www", "app", "support", "help", "billing", "status", "ADMIN", "Api"]) expect(isReservedWorkspaceSlug(s)).toBe(true);
    for (const s of ["acme", "admin-co", "apex-marketing"]) expect(isReservedWorkspaceSlug(s)).toBe(false);
  });
});
