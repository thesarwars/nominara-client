/**
 * STORY-085 AC4 / FR-NL-01: the seeded 200-query corpus the local resolution rate is measured on. Deterministic (no randomness): every
 * entry is derived from the fixed entity set below and the fixed phrasings, so the figure does not move between runs. Each entry says what a
 * person using the bar would expect: resolved on the client at no cost ("local"), or escalated to the free server parse ("server").
 */
import type { EntityIndexEntry } from "@/lib/command/entity-index";

export const CORPUS_PROJECTS = [
  { id: "00000000-0000-4000-8000-000000000001", slug: "hubspot-crm", name: "HubSpot CRM" },
  { id: "00000000-0000-4000-8000-000000000002", slug: "acme-analytics", name: "Acme Analytics" },
  { id: "00000000-0000-4000-8000-000000000003", slug: "globex-search", name: "Globex Search" },
  { id: "00000000-0000-4000-8000-000000000004", slug: "initech-cloud", name: "Initech Cloud" },
  { id: "00000000-0000-4000-8000-000000000005", slug: "umbrella-health", name: "Umbrella Health" },
] as const;

const COMPETITORS = ["Salesforce", "Pipedrive", "Zoho CRM", "Freshsales"];
const PROMPTS = ["best crm for small teams", "crm with email automation", "alternatives to salesforce pricing"];
const TOOL_RUNS = ["Visibility scan hubspot-crm.com", "Competitor finder acme.io", "AUX audit globex.dev"];

const u = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const CORPUS_ENTITIES: EntityIndexEntry[] = [
  ...CORPUS_PROJECTS.map((p) => ({ kind: "project" as const, id: p.id, name: p.name, project_id: null })),
  ...COMPETITORS.map((name, i) => ({ kind: "competitor" as const, id: u(100 + i), name, project_id: CORPUS_PROJECTS[0].id })),
  ...PROMPTS.map((name, i) => ({ kind: "prompt" as const, id: u(200 + i), name, project_id: CORPUS_PROJECTS[0].id })),
  ...TOOL_RUNS.map((name, i) => ({ kind: "tool_run" as const, id: u(300 + i), name, project_id: null })),
];

export type CorpusEntry = { q: string; expect: "local" | "server"; intent?: string };

const names = CORPUS_PROJECTS.map((p) => p.name);
const entries: CorpusEntry[] = [];
const add = (intent: string, ...qs: string[]) => qs.forEach((q) => entries.push({ q, expect: "local", intent }));

for (const n of names) {
  add("run_deep_scan", `run deep scan on ${n}`, `start a deep scan for ${n}`);
  add("run_visibility_scan", `run a visibility scan on ${n}`, `scan ${n}`);
  add("run_prompt_research", `run prompt research for ${n}`, `research prompts for ${n}`);
  add("run_competitor_finder", `find competitors for ${n}`, `run the competitor finder on ${n}`);
  add("run_aux_audit", `run an aux audit on ${n}`, `audit ${n}`);
  add("build_report", `build a report for ${n}`);
  add("show_tasks", `show tasks for ${n}`);
  add("navigate", `${n} overview`, `${n} competitors`, `go to ${n} sources`, `${n} prompts`, `open ${n}`);
  add("show_tasks", `view tasks for ${n}`);
}
for (const t of ["fix the pricing schema", "add faq markup", "write the comparison page", "refresh the about page", "claim the g2 profile", "audit robots.txt"]) add("create_task", `create a task to ${t}`);
for (const n of ["Wayne Analytics", "Stark Search", "Hooli Cloud", "Pied Piper"]) add("create_project", `create a project called ${n}`);
for (const e of ["jo@example.com as viewer", "sam@acme.io as analyst", "lee@globex.dev as manager", "pat@initech.com"]) add("invite_member", `invite ${e}`);
add("show_tasks", "show tasks", "list my tasks", "show all open tasks", "what are my tasks");
for (const m of ["visibility score", "share of voice", "sentiment", "aux score", "category share", "source coverage"]) add("explain_metric", `explain ${m}`, `what is ${m}`);
add("compare", ...[0, 1, 2, 3].map((i) => `compare ${names[i]} with ${names[i + 1]}`));
for (const c of COMPETITORS) add("filter_find", c, `find ${c.toLowerCase()}`);
for (const p of PROMPTS) add("filter_find", `find ${p}`);
add("show_tasks", "action items");
add("navigate", "settings", "billing", "go to settings", "open tools", "command center", "wallet", "go to billing", "credits");
add("run_deep_scan", ...["RUN DEEP SCAN ON HUBSPOT CRM", "run deep scan on hubspot crm.", "  run   deep scan on  Acme Analytics "]);
add("create_task", "Create a task to review the schema");
add("filter_find", "search for salesforce", "look up pipedrive");
add("invite_member", "invite a new teammate");
add("explain_metric", "explain the visibility score", "what's the sentiment");
add("create_project", "new project", "add a project");
add("run_deep_scan", "run deep scan");
add("run_visibility_scan", "run a visibility scan");
add("run_prompt_research", "run prompt research");
add("run_competitor_finder", "run the competitor finder");
add("run_aux_audit", "run an aux audit");
add("build_report", "build a report", "generate a report");
add("invite_member", "invite a member");
for (const p of PROMPTS) add("filter_find", `search for ${p}`);
for (const t of TOOL_RUNS) add("filter_find", `find ${t.toLowerCase()}`);
add("explain_metric", "explain presence", "explain citations", "explain rendering quality", "explain confidence");
add("navigate", "hubspot", "acme overview", "globex");

const SERVER = [
  "which brands are losing share of voice in perplexity this week",
  "why did my visibility drop after the last deploy",
  "summarise what changed for acme since monday",
  "who is winning the crm category in chatgpt",
  "draft an email to the team about this month's results",
  "which competitor gained the most citations lately",
  "how do I get cited more often by gemini",
  "what should I fix first to improve my numbers",
  "is my sentiment better than last quarter",
  "show me everything that went wrong yesterday",
  "pull the three prompts where we lost position",
  "what does the board need to see about ai search",
  "translate this report into german",
  "tell me about the weather in berlin",
  "make my brand rank number one",
  "forecast next month's visibility",
  "rewrite our homepage for answer engines",
  "who are the people on my team doing nothing",
  "cancel my subscription and delete everything",
  "what is the meaning of life",
  "compare this quarter against the quarter before",
  "which of my pages are the weakest for answer engines",
  "remind me to look at the numbers on friday",
  "give me a one line status for the exec meeting",
];
for (const q of SERVER) entries.push({ q, expect: "server" });

export const CORPUS: readonly CorpusEntry[] = entries;
