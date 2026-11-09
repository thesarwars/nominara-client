/**
 * Local-first command grammar (FR-NL-01, FR-CMD-02): resolves the common cases on the client at zero cost, from the typed text and the
 * prefetched entity index. Only input this cannot resolve is offered to the server parse, whose price (COMMAND_PARSE_CREDITS, 0 today)
 * is shown before it is sent.
 *
 * The grammar is derived from the one intent list (`./intents`): `LOCAL_RULES` and `ACTIONS` are `Record<CommandIntent, …>`, so an intent
 * with no rule or no action is a compile error. The rules mirror the server grammar's (nominara-api src/modules/command/command-grammar.ts),
 * so what the bar resolves here is what the server parse would resolve; the served parse stays the authority at execute.
 *
 * There is no open-ended agent: input matching no intent (and no entity) is unresolved, never a guessed action. Two intents tying at the
 * top confidence is ambiguity, which is also left to the server to answer with candidates.
 */
import { METRIC_COPY } from "@/lib/copy/metrics";
import { searchIndex, similarity, type EntityIndex } from "./entity-search";
import { COMMAND_INTENTS, type CommandIntent } from "./intents";

export { similarity };

export interface CommandContext {
  projects: { id: string; slug: string; name: string }[];
  /** The prefetched index of competitors, prompts and tool runs. Absent until it has loaded (or if it failed): resolution then rests on the grammar and projects. */
  index?: EntityIndex;
  zeroProjectTier: boolean;
  canCreateProject: { ok: boolean; reason?: string };
  deepScanPrice: number | null;
}

export interface CommandAction {
  id: string;
  group: "Actions" | "Navigate";
  label: string;
  intent: CommandIntent;
  href?: string;
  /** Run by the server's execute endpoint after a confirmation (deep scan, create task). Never executed from the typed text alone. */
  mutating?: { kind: CommandIntent; projectId: string; projectName: string; projectSlug: string; credits: number | null; query: string };
  /** Finished on its own screen: the bar parses, executes (nothing written or spent) and opens the screen with the prefill the server returns. */
  screen?: { query: string; projectId: string | null; projectSlug: string | null };
  /** A metric definition answered in the browser from the copy constants. */
  explain?: { label: string; definition: string };
  disabledReason?: string;
}

export const SECTIONS = [
  { key: "overview", label: "Overview" },
  { key: "prompts", label: "Prompts" },
  { key: "competitors", label: "Competitors" },
  { key: "sources", label: "Sources" },
  { key: "geo", label: "GEO Insights" },
  { key: "aux", label: "AUX" },
  { key: "plan", label: "Action Plan" },
  { key: "attribution", label: "Attribution" },
  { key: "reports", label: "Reports" },
] as const;

const TOOLS = [
  { slug: "visibility-scan", label: "Visibility Scan" },
  { slug: "prompt-research", label: "Prompt Research" },
  { slug: "competitor-finder", label: "Competitor Finder" },
  { slug: "aux-audit", label: "AUX Audit" },
  { slug: "schema-builder", label: "Schema Builder" },
  { slug: "compare-runs", label: "Compare Runs" },
];

const ENGINE_WORDS: Record<string, string> = {
  perplexity: "perplexity",
  chatgpt: "chatgpt",
  gpt: "chatgpt",
  gemini: "gemini",
  claude: "claude",
  "ai overviews": "google_aio",
  aio: "google_aio",
  "ai mode": "google_ai_mode",
};

// ---- the rules, one set per intent ----------------------------------------------------------------------------------------------

interface Rule {
  readonly pattern: RegExp;
  readonly confidence: number;
  readonly slots: readonly string[];
}
export interface Match {
  readonly intent: CommandIntent;
  readonly confidence: number;
  readonly slots: Record<string, string>;
}

const OPTIONAL_TARGET = String.raw`(?: (?:on|for|in) (.+))?`;
const ROLES = "owner|admin|manager|analyst|viewer";
/** The metrics a bare "what is …" may name: the ones the copy constants define, so an answer always exists. */
const METRICS = Object.values(METRIC_COPY)
  .flatMap((m) => (typeof m === "object" && "label" in m ? [m.label.toLowerCase()] : []))
  .join("|");

export const LOCAL_RULES: Readonly<Record<CommandIntent, readonly Rule[]>> = {
  filter_find: [{ pattern: /^(?:filter|search(?: for)?|look up|find) (.+)$/i, confidence: 0.7, slots: ["query"] }],
  compare: [{ pattern: /^compare (.+?) (?:with|and|to|versus|vs) (.+)$/i, confidence: 0.95, slots: ["left", "right"] }],
  navigate: [{ pattern: /^(?:go to|open|navigate to|take me to|switch to) (?:the )?(.+)$/i, confidence: 0.9, slots: ["target"] }],
  run_visibility_scan: [
    { pattern: new RegExp(String.raw`^(?:run|start) (?:a |the )?(?:visibility )?scan${OPTIONAL_TARGET}$`, "i"), confidence: 0.95, slots: ["project"] },
    { pattern: /^scan (.+)$/i, confidence: 0.8, slots: ["project"] },
  ],
  run_prompt_research: [
    { pattern: new RegExp(String.raw`^(?:run|start) (?:a |the )?prompt research${OPTIONAL_TARGET}$`, "i"), confidence: 0.95, slots: ["project"] },
    { pattern: /^research prompts(?: (?:for|on) (.+))?$/i, confidence: 0.95, slots: ["project"] },
  ],
  run_competitor_finder: [
    { pattern: new RegExp(String.raw`^(?:run|start) (?:a |the )?competitor (?:finder|discovery)${OPTIONAL_TARGET}$`, "i"), confidence: 0.95, slots: ["project"] },
    { pattern: /^find competitors(?: (?:for|on) (.+))?$/i, confidence: 0.95, slots: ["project"] },
  ],
  run_aux_audit: [
    { pattern: new RegExp(String.raw`^(?:run|start) (?:an? |the )?aux audit${OPTIONAL_TARGET}$`, "i"), confidence: 0.95, slots: ["project"] },
    { pattern: /^audit (.+)$/i, confidence: 0.8, slots: ["project"] },
  ],
  run_deep_scan: [{ pattern: new RegExp(String.raw`^(?:run|start) (?:a |the )?deep scan${OPTIONAL_TARGET}$`, "i"), confidence: 0.95, slots: ["project"] }],
  create_project: [
    { pattern: /^(?:create|add|start|new) (?:a |the )?(?:new )?project(?: (?:called|named) (.+))?$/i, confidence: 0.95, slots: ["name"] },
    // A bare "create" names no object, so it is equally a project and a task.
    { pattern: /^(?:create|add|new)(?: new)?$/i, confidence: 0.5, slots: [] },
  ],
  create_task: [
    { pattern: /^(?:create|add|new) (?:a |the )?(?:new )?task(?: (?:called|named|to|for) (.+))?$/i, confidence: 0.95, slots: ["title"] },
    { pattern: /^(?:create|add|new)(?: new)?$/i, confidence: 0.5, slots: [] },
  ],
  show_tasks: [{ pattern: /^(?:show|list|view|find|what are) (?:me )?(?:my |all |the |open )*tasks(?: (?:for|in|on) (.+))?$/i, confidence: 0.95, slots: ["project"] }],
  build_report: [{ pattern: /^(?:build|generate|create|make) (?:a |the )?report(?: (?:for|on) (.+))?$/i, confidence: 0.95, slots: ["project"] }],
  explain_metric: [
    { pattern: /^explain (?:the |my )?(.+?)(?: mean)?$/i, confidence: 0.9, slots: ["metric"] },
    { pattern: new RegExp(String.raw`^(?:what is|what's|what does) (?:the |my )?(${METRICS})(?: mean)?$`, "i"), confidence: 0.9, slots: ["metric"] },
  ],
  invite_member: [
    { pattern: new RegExp(String.raw`^invite (\S+@\S+\.\S+)(?: as (?:an? )?(${ROLES}))?$`, "i"), confidence: 0.95, slots: ["email", "role"] },
    { pattern: /^invite (?:a |an )?(?:new )?(?:member|teammate|colleague|user|someone)$/i, confidence: 0.8, slots: [] },
  ],
};

/** Collapses whitespace and drops edge punctuation, the same clean-up the server grammar applies before matching. */
export function cleanInput(input: string): string {
  return input.replace(/\s+/g, " ").replace(/^[\s?!.,;:]+|[\s?!.,;:]+$/g, "");
}

/** Every intent the input matches, best rule per intent, highest confidence first. */
export function matchIntents(typed: string): Match[] {
  const out: Match[] = [];
  for (const intent of COMMAND_INTENTS) {
    let best: Match | null = null;
    for (const rule of LOCAL_RULES[intent]) {
      const found = rule.pattern.exec(typed);
      if (found === null || (best !== null && rule.confidence <= best.confidence)) continue;
      const slots: Record<string, string> = {};
      rule.slots.forEach((name, i) => {
        const v = found[i + 1]?.trim();
        if (v) slots[name] = v;
      });
      best = { intent, confidence: rule.confidence, slots };
    }
    if (best !== null) out.push(best);
  }
  return out.sort((a, b) => b.confidence - a.confidence);
}

// ---- what each intent does, one entry per intent -------------------------------------------------------------------------------

type Handling = "execute" | "open_screen" | "client";
interface ActionDef {
  readonly handling: Handling;
  /** The phrase the server parse is sent for a project-bound action: the server binds the project from its exact name. */
  readonly phrase?: (projectName: string) => string;
}
/** How each intent is carried out. The served parse reports the same `handling` and is what execute follows; this only decides the control. */
const ACTIONS: Readonly<Record<CommandIntent, ActionDef>> = {
  filter_find: { handling: "client" },
  compare: { handling: "client" },
  navigate: { handling: "client" },
  run_visibility_scan: { handling: "open_screen", phrase: (n) => `run a visibility scan on ${n}` },
  run_prompt_research: { handling: "open_screen", phrase: (n) => `run prompt research for ${n}` },
  run_competitor_finder: { handling: "open_screen", phrase: (n) => `run the competitor finder on ${n}` },
  run_aux_audit: { handling: "open_screen", phrase: (n) => `run an aux audit on ${n}` },
  run_deep_scan: { handling: "execute", phrase: (n) => `run deep scan on ${n}` },
  create_project: { handling: "open_screen" },
  create_task: { handling: "execute" },
  show_tasks: { handling: "client" },
  build_report: { handling: "open_screen", phrase: (n) => `build a report for ${n}` },
  explain_metric: { handling: "client" },
  invite_member: { handling: "open_screen" },
};

const SCREEN_LABEL: Partial<Record<CommandIntent, string>> = {
  run_visibility_scan: "Run a visibility scan",
  run_prompt_research: "Run prompt research",
  run_competitor_finder: "Run the competitor finder",
  run_aux_audit: "Run an AUX audit",
  build_report: "Build a report",
};

/** How many projects the bar offers a task on. */
const TASK_PROJECTS = 4;

/** A sentence is a question for the server; a name, a section or a short phrase is something the bar can find. Bounds the fuzzy matching. */
const MAX_FUZZY_WORDS = 6;
const wordCount = (s: string) => s.split(" ").filter(Boolean).length;

function projectHits(text: string, ctx: CommandContext) {
  const q = text.toLowerCase();
  if (!q) return [];
  return ctx.projects
    .map((p) => ({ p, s: Math.max(similarity(q, p.name), q.includes(p.name.toLowerCase()) ? 1 : 0, q.includes(p.slug.split("-")[0]!) ? 0.8 : 0) }))
    .filter((x) => x.s >= 0.35)
    .sort((a, b) => b.s - a.s)
    .map((x) => x.p);
}

/** The projects an intent runs on: the one named, or (named nothing) each project for the person to pick. Named but unknown: none. */
function targets(slot: string | undefined, ctx: CommandContext) {
  return slot === undefined ? ctx.projects.slice(0, 4) : projectHits(slot, ctx).slice(0, 3);
}

function fromIntent(m: Match, typed: string, ctx: CommandContext): CommandAction[] {
  const intent = m.intent;
  const def = ACTIONS[intent];
  const out: CommandAction[] = [];

  if (intent === "run_deep_scan") {
    if (ctx.zeroProjectTier) return out;
    for (const p of targets(m.slots["project"], ctx))
      out.push({
        id: `scan-${p.id}`,
        group: "Actions",
        intent,
        label: `Run deep scan now — ${p.name}`,
        mutating: { kind: intent, projectId: p.id, projectName: p.name, projectSlug: p.slug, credits: ctx.deepScanPrice, query: def.phrase!(p.name) },
      });
    return out;
  }
  if (intent === "create_task") {
    const title = m.slots["title"];
    if (title === undefined) return out;
    for (const p of ctx.projects.slice(0, TASK_PROJECTS))
      out.push({
        id: `task-${p.id}`,
        group: "Actions",
        intent,
        label: `Create task — ${p.name}: ${title}`,
        mutating: { kind: intent, projectId: p.id, projectName: p.name, projectSlug: p.slug, credits: 0, query: `create a task to ${title}` },
      });
    // The grammar has no project slot, so only the first few are offered. Say so, rather than leave the rest silently unreachable.
    if (ctx.projects.length > TASK_PROJECTS)
      out.push({
        id: "task-more",
        group: "Actions",
        intent,
        label: `Create task — ${ctx.projects.length - TASK_PROJECTS} more projects are not listed`,
        disabledReason: "Open that project's Action Plan and add the task there.",
      });
    return out;
  }
  if (intent === "create_project") {
    out.push({
      id: "new-project",
      group: "Actions",
      intent,
      label: m.slots["name"] ? `Create project — ${m.slots["name"]}` : "Create project",
      screen: { query: typed, projectId: null, projectSlug: null },
      disabledReason: ctx.canCreateProject.ok ? undefined : ctx.canCreateProject.reason,
    });
    return out;
  }
  if (intent === "invite_member") {
    const who = m.slots["email"];
    out.push({ id: `invite-${who ?? "member"}`, group: "Actions", intent, label: who ? `Invite ${who}${m.slots["role"] ? ` as ${m.slots["role"]}` : ""}` : "Invite a member", screen: { query: typed, projectId: null, projectSlug: null } });
    return out;
  }
  if (def.handling === "open_screen") {
    const needsProject = intent === "build_report";
    if (m.slots["project"] === undefined && !needsProject) {
      out.push({ id: `screen-${intent}`, group: "Actions", intent, label: SCREEN_LABEL[intent]!, screen: { query: typed, projectId: null, projectSlug: null } });
      return out;
    }
    for (const p of targets(m.slots["project"], ctx))
      out.push({ id: `screen-${intent}-${p.id}`, group: "Actions", intent, label: `${SCREEN_LABEL[intent]} — ${p.name}`, screen: { query: def.phrase!(p.name), projectId: p.id, projectSlug: p.slug } });
    return out;
  }

  // Answered or navigated in the browser, at no cost and with no request.
  if (intent === "show_tasks") {
    const named = m.slots["project"] === undefined ? [] : projectHits(m.slots["project"], ctx).slice(0, 3);
    if (named.length > 0) for (const p of named) out.push({ id: `tasks-${p.id}`, group: "Navigate", intent, label: `${p.name} › Action Plan`, href: `/p/${p.slug}/plan` });
    else if (m.slots["project"] === undefined && !ctx.zeroProjectTier) out.push({ id: "nav-ai", group: "Navigate", intent, label: "Action Items", href: "/action-items" });
    return out;
  }
  if (intent === "compare") {
    out.push({ id: "compare", group: "Navigate", intent, label: `Compare — ${m.slots["left"]} with ${m.slots["right"]}`, href: "/tools/compare-runs" });
    return out;
  }
  if (intent === "explain_metric") {
    const wanted = (m.slots["metric"] ?? "").toLowerCase();
    const found = Object.values(METRIC_COPY).find((v) => typeof v === "object" && "definition" in v && (v.label.toLowerCase() === wanted || similarity(wanted, v.label) >= 0.75 && wanted.length >= 4));
    if (found && typeof found === "object" && "definition" in found) out.push({ id: `explain-${found.label}`, group: "Actions", intent, label: `Explain — ${found.label}`, explain: { label: found.label, definition: found.definition } });
    return out;
  }
  return out;
}

/** Verbless navigation and name lookup: a project (and section, and engine), a tool, a page, or a competitor, prompt or tool run from the index. */
function navigation(text: string, intent: CommandIntent, ctx: CommandContext): CommandAction[] {
  const q = text.toLowerCase();
  const out: CommandAction[] = [];
  if (!q || wordCount(q) > MAX_FUZZY_WORDS) return out;
  const engine = Object.entries(ENGINE_WORDS).find(([w]) => q.includes(w))?.[1];

  for (const p of projectHits(q, ctx).slice(0, 4)) {
    const section = SECTIONS.find((s) => q.includes(s.label.toLowerCase()) || q.includes(s.key));
    const qs = engine ? `?engines=${engine}` : "";
    out.push({ id: `nav-${p.id}-${section?.key ?? "overview"}`, group: "Navigate", intent, label: `${p.name} › ${section?.label ?? "Overview"}${engine ? ` · ${engine}` : ""}`, href: `/p/${p.slug}/${section?.key ?? "overview"}${qs}` });
  }
  for (const t of TOOLS) if (similarity(q, t.label) >= 0.4 || q.includes(t.label.toLowerCase())) out.push({ id: `tool-${t.slug}`, group: "Navigate", intent, label: `Tools › ${t.label}`, href: `/tools/${t.slug}` });
  if (/^tools?$/.test(q)) out.push({ id: "nav-tools", group: "Navigate", intent, label: "Tools", href: "/tools" });
  if (/\b(?:action items?|tasks?)\b/.test(q) && !ctx.zeroProjectTier) out.push({ id: "nav-ai", group: "Navigate", intent: "show_tasks", label: "Action Items", href: "/action-items" });
  if (/\b(?:command center|home|dashboard)\b/.test(q)) out.push({ id: "nav-home", group: "Navigate", intent, label: "Command Center", href: "/" });
  if (/\b(?:settings|billing|wallet|credits)\b/.test(q)) out.push({ id: "nav-billing", group: "Navigate", intent, label: "Settings › Billing", href: "/settings/billing" });

  // The index: competitors, prompts and tool runs (projects come from the project list, which is authoritative).
  if (ctx.index) {
    const slugOf = (projectId: string | null) => ctx.projects.find((p) => p.id === projectId);
    for (const e of searchIndex(ctx.index, q, 8)) {
      if (e.kind === "competitor" || e.kind === "prompt") {
        const p = slugOf(e.project_id);
        if (!p) continue;
        const area = e.kind === "competitor" ? "competitors" : "prompts";
        out.push({ id: `idx-${e.id}`, group: "Navigate", intent: "filter_find", label: `${p.name} › ${e.kind === "competitor" ? "Competitor" : "Prompt"} · ${e.name}`, href: `/p/${p.slug}/${area}` });
      } else if (e.kind === "tool_run") out.push({ id: `idx-${e.id}`, group: "Navigate", intent: "filter_find", label: `Tool run · ${e.name}`, href: `/tools/runs/${e.id}` });
    }
  }
  return out;
}

export function resolveLocal(input: string, ctx: CommandContext): { resolved: boolean; actions: CommandAction[] } {
  const typed = cleanInput(input);
  const actions: CommandAction[] = [];
  if (!typed) return { resolved: true, actions };

  const matches = matchIntents(typed);
  const top = matches[0];
  // Two intents tying at the top is ambiguity: the server answers with candidates; the bar does not pick one.
  const ambiguous = top !== undefined && matches.filter((m) => m.confidence === top.confidence).length > 1;
  const verb = top !== undefined && !ambiguous ? top : null;

  if (verb) actions.push(...fromIntent(verb, typed, ctx));
  const lookup = verb === null ? typed : verb.intent === "navigate" ? verb.slots["target"] : verb.intent === "filter_find" ? verb.slots["query"] : undefined;
  if (!ambiguous && lookup !== undefined) actions.push(...navigation(lookup, verb?.intent ?? "navigate", ctx));

  return { resolved: actions.length > 0, actions };
}

/** What each intent is called when the server offers the person a choice between them. Keyed by the one list, so none is missed. */
export const INTENT_LABEL: Readonly<Record<CommandIntent, string>> = {
  filter_find: "Filter and find",
  compare: "Compare",
  navigate: "Go to",
  run_visibility_scan: "Run a visibility scan",
  run_prompt_research: "Run prompt research",
  run_competitor_finder: "Run the competitor finder",
  run_aux_audit: "Run an AUX audit",
  run_deep_scan: "Run a deep scan",
  create_project: "Create a project",
  create_task: "Create a task",
  show_tasks: "Show tasks",
  build_report: "Build a report",
  explain_metric: "Explain a metric",
  invite_member: "Invite a member",
};

/** Example phrases for input nothing matched: phrases a person can type, never actions the bar takes. */
export const SUGGESTIONS = ["show tasks", "run deep scan on <project>", "create a task to <what to do>", "create a project called <name>", "explain visibility score", "invite jo@example.com as viewer"] as const;
