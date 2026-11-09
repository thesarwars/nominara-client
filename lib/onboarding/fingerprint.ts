import type { Fingerprint } from "@/lib/api/contract";

/** The platforms the fingerprint can name (contracts/projects/fingerprint.schema.ts), as a person writes them. */
export const PLATFORM_LABEL: Record<NonNullable<Fingerprint["platform"]>["value"], string> = {
  wordpress: "WordPress",
  shopify: "Shopify",
  wix: "Wix",
  squarespace: "Squarespace",
  webflow: "Webflow",
  framer: "Framer",
  ghost: "Ghost",
  drupal: "Drupal",
  joomla: "Joomla",
  hubspot: "HubSpot",
};

/** Why the site could not be read, in plain words. A short code from the API, never an underlying error message. */
export const UNAVAILABLE_REASON: Record<NonNullable<Fingerprint["reason"]>, string> = {
  budget_exceeded: "the site took too long to answer",
  unreachable: "the site could not be reached",
  http_error: "the site answered with an error",
  not_html: "the address did not return a web page",
};

export const FINGERPRINT_COPY = {
  heading: "Suggestions from your site",
  note: "These are readings of the page, not decisions. Nothing is applied unless you accept it.",
  running: "Looking at the site… you can continue without waiting.",
  failed: "Suggestions are not available right now. You can create the project anyway; discovery fills these in afterwards.",
  nothing: "We found nothing sure enough to suggest. You can create the project anyway; discovery fills these in afterwards.",
  categoryNotDerived: "We could not suggest a category this time.",
  platformLater: "connect later from Settings › Integrations",
} as const;

/** "We couldn't read the site just now (…)" — unavailable is an answer, and creation is not blocked by it. */
export const unavailableCopy = (reason: Fingerprint["reason"]): string =>
  `We couldn’t read the site just now${reason ? `: ${UNAVAILABLE_REASON[reason]}` : ""}. You can create the project anyway; discovery fills in the rest afterwards.`;

export const humanSlug = (slug: string): string => slug.replace(/_/g, " ");
