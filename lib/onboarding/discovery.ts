import type { Discovery } from "@/lib/api/contract";

/** While discovery runs the API writes each field as it is found (STORY-195 AC6), so the screen reads again at this cadence until the pass settles. A builder's choice. */
export const DISCOVERY_POLL_MS = 3_000;

export const discoveryUnsettled = (status: Discovery["discovery_status"] | undefined): boolean => status === undefined || status === "pending" || status === "running";

/** The one line that says where discovery is. `null` once it has completed. Discovery charges nothing (`credits_charged` is the constant 0). */
export function discoveryLine(status: Discovery["discovery_status"], found: number): string | null {
  switch (status) {
    case "pending":
    case "running":
      return found === 0 ? "Still reading your site: no fields yet. They appear here as they are found." : `Still reading your site: ${found} field${found === 1 ? "" : "s"} found so far. More appear as they are found.`;
    case "partial":
      return "We could only read part of your site. These are the fields we found; nothing was charged. You can fill in the rest in project settings.";
    case "failed":
      return "We couldn’t read your site, so nothing was discovered; nothing was charged. The project works without it, and you can fill the details in yourself.";
    case "completed":
      return null;
  }
}
