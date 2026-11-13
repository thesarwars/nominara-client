/**
 * DEMO ONLY. The seeded tenant: the numbers are the ones in page-inventory.md's wireframes
 * (Apex Marketing Group, Business plan, HubSpot CRM / Stripe Payments / Zendesk Service Hub).
 */
import type { DemoProject, DemoState, Profile } from "./state";
import { DAY, hash } from "./random";

export const DEMO_EMAIL = "demo@nominara.test";
export const DEMO_WORKSPACE_ID = "0c9a6f1e-2b7d-4c1a-9e55-3f1d2a7b8c01";
/** STORY-096 AC3 / STORY-185: a second tenant (its own owner) that moved from Business to Starter and has a retention purge pending. */
export const PURGE_EMAIL = "northwind@nominara.test";
export const PURGE_WORKSPACE_ID = "5d2b7e90-3c4a-4f18-b6a1-9e0c7d1a2b02";

function cycleEnd(now: number): string {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
}

const NO_TASKS = { critical: 0, high: 0, medium: 0, low: 0 };

function project(p: Partial<DemoProject> & Pick<DemoProject, "id" | "slug" | "name" | "rootDomain" | "profile">, now: number): DemoProject {
  return {
    workspaceId: DEMO_WORKSPACE_ID,
    rootUrl: `https://${p.rootDomain}`,
    status: "active",
    discoveryStatus: "completed",
    discoveryDoneAt: now - 200 * DAY,
    promptsActive: 50,
    promptsCap: 50,
    promptsGenerated: 60,
    createdAt: now - 200 * DAY,
    competitors: [],
    topics: [],
    lastRunAt: now - 5 * 3_600_000,
    seed: hash(p.id),
    ...p,
  } as DemoProject;
}

const hubspot: Profile = {
  n: 1180,
  blendedDelta: 4.2,
  engines: {
    perplexity: { score: 81.2, delta: 3.1 },
    google_aio: { score: 77.4, delta: 1.8 },
    chatgpt: { score: 68.0, delta: -2.4 },
    google_ai_mode: { score: 71.6, delta: 0 },
    gemini: { score: 71.6, delta: 0 },
    claude: { score: 66.3, delta: -1.1 },
  },
  presence: 0.81,
  presenceDelta: 0.05,
  sov: 0.342,
  sovDelta: 0.021,
  sentiment: 78,
  sentimentDelta: 2,
  citations: 262,
  owned: 41,
  citationShare: 0.214,
  citationShareDelta: 0.018,
  rendering: 46,
  renderingDelta: -3,
  startScore: 61.4,
  levers: [
    {
      rank: 1,
      headline: "You're absent from reddit.com — 38% influence weight in this category, and seedable",
      analysis: "Source gaps",
      analysis_href: "sources?playbook=reddit.com",
      task: { task_id: "tsk-hub-1", label: "Plan", href: "plan?task=tsk-hub-1" },
    },
    {
      rank: 2,
      headline: "ChatGPT omits you where Perplexity recommends you; ChatGPT leans on G2, you have no profile",
      analysis: "Cross-engine divergence",
      analysis_href: "geo?analysis=divergence",
      task: null,
    },
    {
      rank: 3,
      headline: "Your pages show no price or rating — 6 of 9 competitor mentions do",
      analysis: "Structure",
      analysis_href: "geo?analysis=structure",
      task: { task_id: "tsk-hub-3", label: "Fix schema", href: "plan?task=tsk-hub-3" },
    },
  ],
  tasks: { critical: 1, high: 1, medium: 1, low: 0 },
  attributes: { price: false, rating: false, image: true, description: true, link: true },
};

const stripe: Profile = {
  n: 1240,
  blendedDelta: -1.8,
  engines: {
    perplexity: { score: 89.6, delta: -0.4 },
    google_aio: { score: 87.1, delta: -2.2 },
    chatgpt: { score: 92.0, delta: 0.6 },
    google_ai_mode: { score: 88.4, delta: -1.9 },
    gemini: { score: 86.2, delta: -3.0 },
    claude: { score: 74.9, delta: -4.1 },
  },
  presence: 0.93,
  presenceDelta: -0.01,
  sov: 0.468,
  sovDelta: -0.012,
  sentiment: 71,
  sentimentDelta: 1,
  citations: 410,
  owned: 132,
  citationShare: 0.338,
  citationShareDelta: -0.006,
  rendering: 71,
  renderingDelta: 0,
  startScore: 90.4,
  levers: [],
  tasks: { critical: 0, high: 2, medium: 3, low: 2 },
  attributes: { price: true, rating: true, image: true, description: true, link: true },
};

const zendesk: Profile = {
  n: 96,
  blendedDelta: 0,
  engines: {
    perplexity: { score: 63.0, delta: 0.4 },
    google_aio: { score: 60.2, delta: -0.6 },
    chatgpt: { score: 51.8, delta: -2.9 },
    google_ai_mode: { score: 58.4, delta: 0.2 },
    gemini: { score: 66.4, delta: 1.1 },
    claude: { score: 61.9, delta: 0 },
  },
  presence: 0.64,
  presenceDelta: 0,
  sov: 0.211,
  sovDelta: -0.004,
  sentiment: 49,
  sentimentDelta: 0,
  citations: 88,
  owned: 9,
  citationShare: 0.097,
  citationShareDelta: -0.01,
  rendering: 38,
  renderingDelta: -6,
  startScore: 61.0,
  levers: [],
  tasks: { critical: 3, high: 4, medium: 3, low: 2 },
  attributes: { price: false, rating: true, image: false, description: true, link: true },
};

export function seed(s: DemoState) {
  const now = Date.now();
  s.users.set("u-demo", {
    id: "u-demo",
    email: DEMO_EMAIL,
    name: "Alex Rivera",
    persona: { org_type: "agency", volume: "2_5", focus: "mixed", skipped: false },
  });
  s.users.set("u-dana", { id: "u-dana", email: "dana@apexmarketing.test", name: "Dana Kim", persona: null });
  s.users.set("u-sam", { id: "u-sam", email: "sam@apexmarketing.test", name: "Sam Patel", persona: null });
  s.workspaces.set(DEMO_WORKSPACE_ID, {
    id: DEMO_WORKSPACE_ID,
    name: "Apex Marketing Group",
    slug: "apex-marketing",
    orgType: "agency",
    region: "us-east-1",
    timezone: "America/New_York",
    plan: "business",
    createdAt: now - 260 * DAY,
    members: [
      { userId: "u-demo", role: "owner" },
      { userId: "u-dana", role: "manager" },
      { userId: "u-sam", role: "analyst" },
    ],
    invitations: [],
  });
  s.users.set("u-nw", { id: "u-nw", email: PURGE_EMAIL, name: "Jo Lindqvist", persona: { org_type: "in_house", volume: "2_5", focus: "mixed", skipped: false } });
  s.workspaces.set(PURGE_WORKSPACE_ID, {
    id: PURGE_WORKSPACE_ID,
    name: "Northwind Labs",
    slug: "northwind-labs",
    orgType: "in_house",
    region: "us-east-1",
    timezone: "UTC",
    plan: "starter",
    createdAt: now - 500 * DAY,
    members: [{ userId: "u-nw", role: "owner" }],
    invitations: [],
    retentionDeferral: { notBefore: new Date(Math.ceil((now + 19 * DAY) / DAY) * DAY).toISOString(), fromPlan: "business" },
  });
  // STORY-096: a stable set of other devices per user, so the sessions list (and its screenshot) is the same however often anyone signs in.
  const device = (key: string, userId: string, days: [number, number], ua: string) =>
    s.sessions.set(`seed-${key}`, { id: `00000000-0000-4000-8000-${key.padStart(12, "0")}`, userId, workspaceId: null, seeded: true, createdAt: now - days[0] * DAY, lastActiveAt: now - days[1] * DAY, ua });
  device("1", "u-demo", [9, 3], "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:130.0) Gecko/20100101 Firefox/130.0");
  device("2", "u-demo", [3, 1], "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1");
  device("3", "u-nw", [20, 6], "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36");
  s.wallets.set(PURGE_WORKSPACE_ID, { included: 300, purchased: 0, reserved: 0, cycleEnd: cycleEnd(now) });
  s.wallets.set(DEMO_WORKSPACE_ID, { included: 380, purchased: 1082, reserved: 0, cycleEnd: cycleEnd(now) });

  const projects = [
    project(
      {
        id: "9f1c8d21-5a3e-4b7c-8d10-1a2b3c4d5e61",
        slug: "hubspot-crm",
        name: "HubSpot CRM",
        rootDomain: "hubspot.com",
        categorySlug: "crm",
        profile: hubspot,
        promptsActive: 47,
        competitors: [
          { name: "Salesforce", base: 77.8, drift: -0.02 },
          { name: "Pipedrive", base: 58.2, drift: 0.01 },
          { name: "Zoho CRM", base: 52.5, drift: 0.015 },
        ],
        topics: [
          { topic_id: "t-scale", label: "Enterprise scale & reliability", prompt_count: 11 },
          { topic_id: "t-pricing", label: "Pricing & value", prompt_count: 9 },
          { topic_id: "t-integrations", label: "Integrations", prompt_count: 8 },
          { topic_id: "t-migration", label: "Migration & switching", prompt_count: 10 },
          { topic_id: "t-support", label: "Support quality", prompt_count: 9 },
        ],
      },
      now,
    ),
    project(
      {
        id: "4b7e2a90-1c6d-4f3e-9a21-7d8e9f0a1b22",
        slug: "stripe-payments",
        name: "Stripe Payments",
        rootDomain: "stripe.com",
        categorySlug: "payments",
        profile: stripe,
        promptsActive: 50,
        competitors: [
          { name: "Adyen", base: 80.1, drift: 0.02 },
          { name: "PayPal", base: 76.4, drift: 0 },
        ],
        topics: [
          { topic_id: "t-dev", label: "Developer experience", prompt_count: 14 },
          { topic_id: "t-fees", label: "Fees & pricing", prompt_count: 12 },
          { topic_id: "t-global", label: "Global payments", prompt_count: 24 },
        ],
      },
      now,
    ),
    project(
      {
        id: "c3d4e5f6-7a8b-4c9d-8e0f-1a2b3c4d5e63",
        slug: "zendesk-service-hub",
        name: "Zendesk Service Hub",
        rootDomain: "zendesk.com",
        categorySlug: "help_desk",
        profile: zendesk,
        promptsActive: 40,
        promptsCap: 50,
        competitors: [
          { name: "Freshdesk", base: 64.0, drift: 0.03 },
          { name: "Intercom", base: 69.5, drift: 0.02 },
        ],
        topics: [
          { topic_id: "t-help", label: "Help desk basics", prompt_count: 18 },
          { topic_id: "t-ai", label: "AI agents", prompt_count: 22 },
        ],
      },
      now,
    ),
  ];
  for (const p of projects) s.projects.set(p.id, p);
  for (const p of [
    project({ id: "7a1e4c33-9b2d-4e5f-8a60-2c3d4e5f6a71", slug: "northwind-analytics", name: "Northwind Analytics", rootDomain: "northwind-analytics.example", categorySlug: "payments", profile: stripe, workspaceId: PURGE_WORKSPACE_ID, promptsActive: 30, promptsCap: 30, competitors: [{ name: "Adyen", base: 70, drift: 0 }] }, now),
    project({ id: "8b2f5d44-0c3e-4f60-9b71-3d4e5f6a7b82", slug: "northwind-docs", name: "Northwind Docs", rootDomain: "docs.northwind-labs.example", categorySlug: "help_desk", profile: zendesk, workspaceId: PURGE_WORKSPACE_ID, promptsActive: 20, promptsCap: 30, competitors: [{ name: "Freshdesk", base: 60, drift: 0 }] }, now),
    // A project nobody has re-run for 410 days: its newest capture is older than Business's 395-day raw window, so its answers show the STORY-077 R2 expired state.
    project({ id: "9c3a6e55-1d4f-4a71-8c82-4e5f6a7b8c93", slug: "northwind-archive", name: "Northwind Archive", rootDomain: "archive.northwind-labs.example", categorySlug: "help_desk", profile: zendesk, workspaceId: PURGE_WORKSPACE_ID, promptsActive: 10, promptsCap: 30, lastRunAt: now - 410 * DAY, competitors: [{ name: "Freshdesk", base: 55, drift: 0 }] }, now),
  ])
    s.projects.set(p.id, p);

  s.toolRuns.set(DEMO_WORKSPACE_ID, [
    { tool_run_id: "tr-1", tool_key: "visibility_scan", title: "Visibility Scan — Intercom · “best help desk for startups”", status: "completed", credits_charged: 10, created_at: new Date(now - 2 * DAY).toISOString(), pinned: true },
    { tool_run_id: "tr-2", tool_key: "schema_builder", title: "Schema Builder — Product schema for /products/crm", status: "completed", credits_charged: 0, created_at: new Date(now - 4 * DAY).toISOString(), pinned: false },
  ]);
}

export { NO_TASKS };
