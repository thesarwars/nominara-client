import type { IconName } from "@/components/ui/Icon";

/** Settings sections (page-inventory §15) — a plain module so server pages can read it. */
export const SETTINGS: { key: string; label: string; icon: IconName; blurb: string }[] = [
  { key: "workspace", label: "Workspace", icon: "settings", blurb: "Name, timezone, region, retention, deletion" },
  { key: "team", label: "Team & Access", icon: "key", blurb: "Members, roles, invitations, API keys, ownership" },
  { key: "security", label: "Your sign-in", icon: "shield", blurb: "Passkeys and linked accounts" },
  { key: "preferences", label: "Preferences", icon: "star", blurb: "The defaults your onboarding answers set" },
  { key: "trust", label: "Trust & Access", icon: "shield", blurb: "Support access, audit log, security events" },
  { key: "billing", label: "Billing & Usage", icon: "chart", blurb: "Wallet, credit ledger, packs, invoices" },
  { key: "plan", label: "Plan & Add-ons", icon: "layers", blurb: "Your limits and every tier side by side" },
  { key: "integrations", label: "Integrations", icon: "link", blurb: "Search Console, attribution" },
  { key: "whitelabel", label: "White-label", icon: "globe", blurb: "Theme, share links, scheduled reports" },
];
