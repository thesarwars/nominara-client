import type { Problem } from "@/lib/api/contract";

/** The API's bound (contracts/workspaces/create-workspace-request.schema.ts): lowercase letters, digits and single hyphens between words, at most 60. */
const MAX_SLUG = 60;

/**
 * What the slug box shows as someone types: lowercase, anything else becomes one hyphen. A hyphen at the end is KEPT, because the next
 * letter of "acme-eu" has not been typed yet (collapsing it made a hyphenated address impossible to type).
 */
export function slugTyped(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, MAX_SLUG);
}

/** What is sent: the same, with no hyphen left dangling (the API refuses one). */
export const slugToSend = (shown: string): string => slugTyped(shown).replace(/-+$/, "");

/** `POST /workspaces` 409s on the slug, in words. `null` for any other problem, which the caller words itself. */
export function slugRefusalMessage(error: Problem, slug: string): string | null {
  if (error.code !== "conflict") return null;
  const reason = (error.details as { reason?: unknown } | undefined)?.reason;
  if (reason === "slug_taken") return `The address “${slug}” is already taken. Choose another and try again.`;
  if (reason === "slug_reserved") return `The address “${slug}” is kept by Nominara and can’t be used. Choose another and try again.`;
  return null;
}
