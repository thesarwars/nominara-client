/**
 * Workspace addresses the API refuses with `409 slug_reserved` (STORY-195 AC2, owner decision 96(c)): the product's own names, plus the first
 * path segments the web app and the API already route. A derived slug skips them server-side; a supplied one is refused.
 *
 * Hand-copied from nominara-api `contracts/workspaces/reserved-slugs.ts`: the generated @nominara/client carries types only (no runtime list), exactly as
 * with lib/api/discovery-fields.ts. tests/reserved-slugs-pin.test.ts compares this copy with the API's file, so a changed list fails here
 * rather than showing a person a green form the API then refuses. The warning is a courtesy; the API stays the authority (409 is handled too).
 */
export const RESERVED_WORKSPACE_SLUGS: readonly string[] = [
  "admin",
  "api",
  "www",
  "app",
  "support",
  "help",
  "billing",
  "status",
  "auth",
  "sso",
  "sign-in",
  "sign-up",
  "onboarding",
  "settings",
  "portal",
  "agency",
  "v1",
  "health",
  "workspaces",
  "projects",
  "tools",
  "p",
];

export function isReservedWorkspaceSlug(slug: string): boolean {
  return RESERVED_WORKSPACE_SLUGS.includes(slug.toLowerCase());
}
