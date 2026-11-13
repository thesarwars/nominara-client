/**
 * Portal build only (the `.portal.ts` extension keeps it out of the app build): the portal host is never indexed (STORY-098,
 * FR-AGY-01q). `x-robots-tag: noindex` on every response (proxy.portal.ts) is the header half; this file is the other half, so a
 * crawler that honours only robots.txt is told too. No sitemap is advertised: a share link is a secret.
 *
 * A route handler rather than `robots.ts`: Next's metadata-route loader does not resolve a custom page extension (`robots.portal.ts`),
 * so the build failed with "Cannot find module for page: /robots.txt".
 */
export const ROBOTS_TXT = "User-Agent: *\nDisallow: /\n";

export function GET() {
  return new Response(ROBOTS_TXT, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
