/** DEMO ONLY. The Source Citation Index and seeding playbooks. */
import type { Playbook, SourceDomain, SourceIndex } from "@/lib/api/contract";
import { DAY, hash, isoDay, rng } from "./random";
import type { DemoProject } from "./state";

const BASE: Omit<SourceDomain, "brand_present" | "verified_at" | "competitors_present" | "top_urls" | "gap_severity">[] = [
  { domain: "reddit.com", influence: 0.382, citations: 184, prompts: 27, source_class: "community_forum", seedable: true },
  { domain: "g2.com", influence: 0.241, citations: 116, prompts: 22, source_class: "review_marketplace", seedable: true },
  { domain: "techcrunch.com", influence: 0.124, citations: 58, prompts: 14, source_class: "news_media", seedable: true },
  { domain: "capterra.com", influence: 0.088, citations: 41, prompts: 11, source_class: "review_marketplace", seedable: true },
  { domain: "COMPETITOR", influence: 0.051, citations: 24, prompts: 9, source_class: "vendor_owned", seedable: false },
  { domain: "github.com", influence: 0.034, citations: 17, prompts: 6, source_class: "developer_platform", seedable: true },
  { domain: "wikipedia.org", influence: 0.029, citations: 15, prompts: 8, source_class: "encyclopedic", seedable: true },
  { domain: "forbes.com", influence: 0.021, citations: 11, prompts: 5, source_class: "news_media", seedable: true },
  { domain: "producthunt.com", influence: 0.012, citations: 7, prompts: 4, source_class: "community_forum", seedable: true },
  { domain: "stackoverflow.com", influence: 0.009, citations: 5, prompts: 3, source_class: "community_forum", seedable: true },
  { domain: "trustradius.com", influence: 0.008, citations: 4, prompts: 3, source_class: "review_marketplace", seedable: true },
  { domain: "medium.com", influence: 0.007, citations: 4, prompts: 2, source_class: "blog", seedable: true },
];

/** Domains each project is absent from (everything else seedable is verified present). */
const ABSENT: Record<string, string[]> = {
  "hubspot-crm": ["reddit.com", "g2.com", "github.com", "wikipedia.org", "forbes.com", "producthunt.com", "trustradius.com"],
  "stripe-payments": ["reddit.com", "forbes.com"],
  "zendesk-service-hub": ["reddit.com", "capterra.com", "wikipedia.org", "trustradius.com"],
};

/** scoring-models §5 gap severity. */
function gapOf(influence: number, present: boolean | null, seedable: boolean): SourceDomain["gap_severity"] {
  if (present !== false) return "none";
  if (influence >= 0.15 && seedable) return "critical";
  if (influence >= 0.08 && seedable) return "high";
  if (influence >= 0.03) return "medium";
  return influence > 0 ? "low" : "none";
}

export function sourceIndex(p: DemoProject, timeframe: string): SourceIndex {
  const now = p.lastRunAt ?? Date.now();
  const days = timeframe === "7d" ? 7 : timeframe === "90d" ? 90 : 30;
  const scale = days / 30;
  if (!p.profile) return { window: { from: isoDay(now - (days - 1) * DAY), to: isoDay(now) }, source_coverage: null, domains: [] };
  const comps = p.competitors.map((c) => c.name);
  const compDomain = comps[0] ? `${comps[0].toLowerCase().replace(/\s+/g, "")}.com` : "competitor.com";
  const domains: SourceDomain[] = BASE.map((b) => {
    const domain = b.domain === "COMPETITOR" ? compDomain : b.domain;
    const r = rng(hash(`${p.id}|${domain}`));
    const seen = new Date(now - Math.floor(r() * 5) * DAY).toISOString();
    const present = b.source_class === "vendor_owned" ? null : !(ABSENT[p.slug] ?? ABSENT["hubspot-crm"]!).includes(domain);
    return {
      ...b,
      gap_severity: gapOf(b.influence, present, b.seedable),
      domain,
      citations: Math.max(1, Math.round(b.citations * scale)),
      brand_present: present,
      verified_at: present === null ? null : new Date(now - Math.floor(r() * 20) * DAY).toISOString(),
      competitors_present: comps.filter(() => r() > 0.35),
      top_urls:
        domain === "reddit.com"
          ? [
              { url: "reddit.com/r/sales/comments/1abcd", citations: Math.round(41 * scale), last_seen: seen },
              { url: "reddit.com/r/CRM/comments/9xyz", citations: Math.round(33 * scale), last_seen: seen },
            ]
          : [{ url: `${domain}/${b.source_class === "review_marketplace" ? "categories/crm" : "best-crm-2026"}`, citations: Math.max(1, Math.round(b.citations * 0.4 * scale)), last_seen: seen }],
    };
  });
  const gapWeight = domains.filter((d) => (d.gap_severity === "critical" || d.gap_severity === "high") && d.seedable).reduce((a, d) => a + d.influence, 0);
  return { window: { from: isoDay(now - (days - 1) * DAY), to: isoDay(now) }, source_coverage: Math.round(1000 * (1 - gapWeight)) / 10, domains };
}

const RULES: Record<string, { quote: string; url: string }[]> = {
  "reddit.com": [
    { quote: "Remember the human. Behave like you would in real life.", url: "https://www.redditinc.com/policies/content-policy" },
    { quote: "Self-promotion is allowed only when you are an active member and your contributions are not mainly promotional.", url: "https://support.reddithelp.com/hc/en-us/articles/360043504051" },
  ],
  "g2.com": [{ quote: "Vendors may not offer incentives conditioned on the sentiment of a review.", url: "https://legal.g2.com/community-guidelines" }],
};

export function playbookFor(p: DemoProject, domain: string): Playbook {
  const url = domain === "reddit.com" ? "reddit.com/r/sales/comments/1abcd" : `${domain}/categories/crm`;
  return {
    domain,
    target_url: url,
    why: `${domain} carries the largest share of influence for this category's answers and you are not present on it. Engines cite it across many of your tracked prompts.`,
    rules: RULES[domain] ?? [{ quote: "Contributions must follow the platform's own guidelines for vendors and affiliated accounts.", url: `https://${domain}` }],
    outline:
      domain === "reddit.com"
        ? ["Answer the open question in the cited thread with the concrete criteria buyers ask about.", "Name your affiliation in the first sentence.", "Link documentation only where it answers the question directly."]
        : [`Claim and complete your ${p.name} profile on ${domain}.`, "Add pricing, the integrations you support and current screenshots.", "Invite real customers to review, following the platform's policy."],
    disclosure: `State that you work for ${p.name} in every contribution.`,
    do_not: ["No undisclosed affiliation or sock-puppet accounts.", "No incentives conditioned on positive reviews.", "No mass posting or copy-pasted answers.", "No posting on behalf of anyone else."],
    rules_unavailable_reason: RULES[domain] ? null : "Platform rules for this domain were not retrieved; the generic guidance below applies.",
    template_slug: "seeding-playbook",
    template_version: 1,
    verification: "Complete the task with the URL of your contribution. Nominara fetches it, confirms the brand mention and records a milestone.",
  };
}
