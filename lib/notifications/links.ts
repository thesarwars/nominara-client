import type { NotificationDeepLink } from "@/lib/api/contract";

/**
 * STORY-068 AC13 — an alert's link to the surface that diagnoses it, filters applied (`/p/{project}/prompts?engines=gemini&tf=7d`).
 * The section reads those parameters from its own URL (useProjectFilters, PromptsSection, AuxSection, CompetitorsSection,
 * SourcesSection, GeoSection). Only an in-app path is ever linked: anything else (an absolute or protocol-relative URL) is null.
 */
export function notificationHref(link: NotificationDeepLink | null): string | null {
  if (link === null || !/^\/(?!\/)[A-Za-z0-9/_-]*$/.test(link.path)) return null;
  const query = new URLSearchParams(Object.entries(link.query).sort(([a], [b]) => a.localeCompare(b))).toString();
  return query === "" ? link.path : `${link.path}?${query}`;
}
