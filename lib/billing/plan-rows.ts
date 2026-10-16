/** The rows a buyer compares. Deferred keys and the unpublished fair-use ceiling never render (FR-CRD-19/20). */
export const PLAN_ROWS: [string, string][] = [
  ["price.monthly_usd", "Price per month (USD)"],
  ["projects.max", "Tracked projects"],
  ["prompts.max_per_project", "Prompts per project"],
  ["prompts.max_total", "Prompts in total"],
  ["engines.enabled", "Engines tracked"],
  ["scan.runs_per_cycle", "Scheduled scans per cycle"],
  ["scan.cadence", "Scan cadence"],
  ["credits.included_per_cycle", "Credits included per cycle"],
  ["tools.engine_set", "Engines in Tools"],
  ["seats.max", "Seats"],
  ["competitors.max_per_project", "Competitors per project"],
  ["exports.pdf_per_cycle", "PDF exports per cycle"],
  ["exports.csv", "CSV export"],
  ["share_links.enabled", "Client share links"],
  ["whitelabel.remove_branding", "Remove Nominara branding"],
  ["integrations.gsc", "Google Search Console"],
  ["api.keys_max", "API keys"],
  ["audit_log.export", "Audit log export"],
  ["sso.oidc", "SSO (OIDC) and SCIM"],
  ["retention.raw_captures_days", "Raw answers kept (days)"],
  ["residency.region_choice", "Data region"],
  ["sla.uptime", "Uptime SLA (%)"],
  ["support.response_target_hours", "Support response"],
];

/** A label for an entitlement key named by a downgrade's excess list; a key not in the table is made readable, never shown raw. */
export function entitlementLabel(key: string): string {
  const row = PLAN_ROWS.find(([k]) => k === key);
  if (row) return row[1];
  return key.replace(/[._]/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}
