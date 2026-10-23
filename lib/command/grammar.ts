/**
 * Local-first command grammar (FR-CMD-02): resolves navigation and common actions on the client
 * with zero network cost. Only unresolved input is offered to the server parse, whose price
 * (COMMAND_PARSE_CREDITS, 0 today) is shown before it is sent.
 */
export interface CommandContext {
  projects: { id: string; slug: string; name: string }[];
  zeroProjectTier: boolean;
  canCreateProject: { ok: boolean; reason?: string };
  deepScanPrice: number | null;
}

export interface CommandAction {
  id: string;
  group: "Actions" | "Navigate";
  label: string;
  href?: string;
  /** A mutating action needs a second explicit confirmation (FR-CMD-04). */
  mutating?: { kind: "deep_scan"; projectId: string; projectName: string; projectSlug: string; credits: number | null };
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

function trigrams(s: string): Set<string> {
  const t = `  ${s.toLowerCase()} `;
  const out = new Set<string>();
  for (let i = 0; i < t.length - 2; i++) out.add(t.slice(i, i + 3));
  return out;
}

/** Trigram similarity in [0,1] — the prefetched entity index of FR-CMD-02, in miniature. */
export function similarity(a: string, b: string): number {
  const A = trigrams(a);
  const B = trigrams(b);
  let hit = 0;
  for (const x of A) if (B.has(x)) hit++;
  return hit / Math.max(A.size, 1);
}

export function resolveLocal(input: string, ctx: CommandContext): { resolved: boolean; actions: CommandAction[] } {
  const q = input.trim().toLowerCase();
  const actions: CommandAction[] = [];
  if (!q) return { resolved: true, actions };

  const projectHits = ctx.projects
    .map((p) => ({ p, s: Math.max(similarity(q, p.name), q.includes(p.name.toLowerCase()) ? 1 : 0, q.includes(p.slug.split("-")[0]!) ? 0.8 : 0) }))
    .filter((x) => x.s >= 0.35)
    .sort((a, b) => b.s - a.s);
  const engine = Object.entries(ENGINE_WORDS).find(([w]) => q.includes(w))?.[1];

  if (/\b(deep )?scan\b|\brefresh\b|\brun\b/.test(q) && !ctx.zeroProjectTier) {
    for (const { p } of projectHits.slice(0, 3))
      actions.push({
        id: `scan-${p.id}`,
        group: "Actions",
        label: `Run deep scan now — ${p.name}`,
        mutating: { kind: "deep_scan", projectId: p.id, projectName: p.name, projectSlug: p.slug, credits: ctx.deepScanPrice },
      });
  }
  if (/\b(new|create|add)\b.*\bproject\b/.test(q)) {
    actions.push({ id: "new-project", group: "Actions", label: "Create project", href: "/onboarding/project", disabledReason: ctx.canCreateProject.ok ? undefined : ctx.canCreateProject.reason });
  }
  for (const { p } of projectHits.slice(0, 4)) {
    const section = SECTIONS.find((s) => q.includes(s.label.toLowerCase()) || q.includes(s.key));
    const qs = engine ? `?engines=${engine}` : "";
    actions.push({ id: `nav-${p.id}-${section?.key ?? "overview"}`, group: "Navigate", label: `${p.name} › ${section?.label ?? "Overview"}${engine ? ` · ${engine}` : ""}`, href: `/p/${p.slug}/${section?.key ?? "overview"}${qs}` });
  }
  for (const t of TOOLS) if (similarity(q, t.label) >= 0.4 || q.includes(t.label.toLowerCase())) actions.push({ id: `tool-${t.slug}`, group: "Navigate", label: `Tools › ${t.label}`, href: `/tools/${t.slug}` });
  if (/action items?|tasks?/.test(q) && !ctx.zeroProjectTier) actions.push({ id: "nav-ai", group: "Navigate", label: "Action Items", href: "/action-items" });
  if (/command center|home|dashboard/.test(q)) actions.push({ id: "nav-home", group: "Navigate", label: "Command Center", href: "/" });
  if (/settings|billing|wallet|credits/.test(q)) actions.push({ id: "nav-billing", group: "Navigate", label: "Settings › Billing", href: "/settings/billing" });

  return { resolved: actions.length > 0, actions };
}
