import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DivergencePanel, EntityPanel, SentimentPanel, StructurePanel, TopicsPanel } from "@/components/geo/Analyses";
import { GeoSection } from "@/components/geo/GeoSection";
import { parseGeoDetail } from "@/lib/api/geo-detail";
import type { GeoDetail } from "@/lib/api/pending";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

/**
 * The GEO panels render each detail EXACTLY as nominara-api builds it (api/src/lib/geo/{entity,structure,divergence,topics,sentiment}.ts,
 * contracts/analytics/geo-insights.schema.ts). The fixtures below are written from those builders, not from the panels: they include
 * the unchecked / null / insufficient cases, because those are where a client written against a demo shape reads a missing field.
 * The bug this guards: `d.same_as.present` on an entity detail that has no `same_as` threw and took the whole page down.
 */

let served: unknown = null;
let analysis = "entity";
const summary = (slug: string) => ({ slug, code: "A2", title: "Entity readiness", status: "ready", headline: "h", score: 61, verdict: "action", lever_rank: 1, minimum: "A brand name engines can tell apart.", evidence: { passages: 25, cells: 100, window_days: 90 } });
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(`analysis=${analysis}`) }));
vi.mock("@/components/project/useProject", () => ({ useProject: () => ({ slug: "acme", project: { id: "p1", slug: "acme", name: "Acme", root_domain: "acme.com" }, ws: "w1" }) }));
vi.mock("@/lib/api/analytics", () => ({ getGeoDigest: async () => ({ ok: true, data: { analyses: [summary(analysis)], evidence: { passages: 25, cells: 100 }, needs: "" }, wallet: null }) }));
// Only the wire is stubbed: the real getGeoAnalysis (and so the real parse of `detail`) runs.
vi.mock("@/lib/api/transport", () => ({
  client: async () => ({ GET: async () => ({ summary: summary(analysis), detail: served, actions: [] }) }),
  params: (p: unknown) => p,
  settle: async (call: Promise<unknown>) => ({ ok: true, data: await call, wallet: null }),
  idempotencyKey: () => "k",
}));
vi.mock("@/lib/api/errors", () => ({ isDemoData: () => false, unwrap: (r: { ok: boolean; data?: unknown; error?: { message: string } }) => { if (!r.ok) throw new Error(r.error!.message); return r.data; } }));
vi.mock("@/components/shell/useShell", () => ({ useShell: () => ({ ents: { data: { entitlements: {} } } }) }));
vi.mock("@/components/geo/GeoActions", () => ({ GeoActions: () => null }));
afterEach(cleanup);
beforeEach(() => {
  served = null;
  analysis = "entity";
});

// ── details as the builders return them ───────────────────────────────────────────────────────────
const NODES = ["wikidata", "wikipedia", "g2_or_capterra", "crunchbase", "linkedin", "github", "category_directory"] as const;
const node = (n: (typeof NODES)[number], o: Record<string, unknown> = {}) => ({ node: n, weight: 0.1, status: "complete", presence: 1, url: `https://${n}.example/acme`, missing_fields: [], in_brand_sameas: true, link_gap: false, fix_path: null, ...o });

/** buildEntity on a fresh project: the probe has checked nothing, no name match has been judged, no co-occurrence passage exists. */
const ENTITY_UNMEASURED = {
  slug: "entity",
  nodes: NODES.map((n) => node(n, { status: "unchecked", presence: 0, url: null, in_brand_sameas: false, fix_path: null })),
  sameas_coverage: null,
  authority: { score: null, suppressed: true, reason: "Disambiguation risk cannot be measured yet (4 judged brand-name matches of the 30 it needs), so the Entity Authority score cannot be shown to be free of false positives and is withheld." },
  disambiguation: { risk: null, level: "unmeasured", name_matches: 4, not_about_brand: 0, unjudged: 1, minimum_matches: 30 },
  cooccurrence: { sufficient: false, reason: "Needs 8 cited passages that contain a category term; the corpus has 3.", terms: ["crm"], category_passages: 3, entities: [{ name: "Acme", is_brand: true, passages: 1, rate: null }] },
};
/** A measured project: one absent node, one thin node, one link gap, a published score. */
const ENTITY_MEASURED = {
  slug: "entity",
  nodes: [
    node("wikidata", { status: "absent", presence: 0, url: null, in_brand_sameas: false, fix_path: "Create a Wikidata entry with sourced statements." }),
    node("wikipedia", { status: "thin", presence: 0.6, missing_fields: ["logo"], fix_path: "Add the missing core fields: logo." }),
    node("linkedin", { link_gap: true, in_brand_sameas: false, fix_path: "Add the LinkedIn profile to your sameAs list." }),
    node("github"),
  ],
  sameas_coverage: 0.3333,
  authority: { score: 72.5, suppressed: false, reason: null },
  disambiguation: { risk: 0.05, level: "low", name_matches: 80, not_about_brand: 4, unjudged: 0, minimum_matches: 30 },
  cooccurrence: { sufficient: true, reason: null, terms: ["crm"], category_passages: 20, entities: [{ name: "Acme", is_brand: true, passages: 15, rate: 0.75 }, { name: "Rival", is_brand: false, passages: 10, rate: 0.5 }] },
};
const STRUCTURE_UNCRAWLED = {
  slug: "structure",
  forms: [{ form: "ranked_list", count: 0 }, { form: "comparison_table", count: 0 }, { form: "single_recommendation", count: 0 }, { form: "neutral_enumeration", count: 0 }, { form: "narrative", count: 0 }],
  total: 0, dominant_form: null, engines: [], page_forms: [], brand_answers: 0, prior_brand_answers: 0,
  position: [],
  template: null,
  rationale: "Your own page has not been crawled, so the structure-match gap is not measured.",
};
const STRUCTURE_NO_BASELINE = { ...STRUCTURE_UNCRAWLED, total: 40, forms: [{ form: "ranked_list", count: 10 }, { form: "comparison_table", count: 30 }], brand_answers: 12, prior_brand_answers: 0, position: [{ cls: "recommendation", share: 0.5, prior: null }] };
const DIVERGENCE_NONE = { slug: "divergence", data_source: null, project_divergence: null, qualifying_prompts: 0, excluded: { fewer_than_two_live_engines: 5, no_stability: 0, unscored_results: 0, demo_results: 0 }, alert: { threshold: 0.5, min_prompts: 10, crossed: false }, prompts: [], targets: [], affinity: [], surface_comparison: null };
const DIVERGENCE_MEASURED = {
  ...DIVERGENCE_NONE,
  project_divergence: 0.31,
  qualifying_prompts: 14,
  prompts: [
    { prompt_id: "pr-1", divergence: 0.7, stability_score: 0.9, winning_engine: "chatgpt", losing_engine: "gemini", missing_domains: [{ domain: "g2.com", context_weight: 0.8 }] },
    { prompt_id: "pr-2", divergence: 0.6, stability_score: 0.8, winning_engine: "gemini", losing_engine: "chatgpt", missing_domains: [] },
  ],
  affinity: [{ engine: "gemini", answers: 12, domains: [], source_classes: [{ source_class: "news", share: 0.6 }, { source_class: "forum", share: 0.4 }] }],
};
const author = (type: "brand" | "competitor", label: string, a: number) => ({ entity_type: type, entity_label: label, sov: a, presence_rate: a, authority: a });
const TOPICS = {
  slug: "topics", data_source: null, answers: 60, min_achievability: 0.5,
  topics: [
    { cluster_id: "c1", label: "Pricing", answers: 30, commercial_intent: 1, owner: author("competitor", "Rival", 0.6), brand_authority: 0.3, authorities: [author("brand", "Acme", 0.3), author("competitor", "Rival", 0.6)], current_alignment: null, target_alignment: null, achievability: null, gap_priority: null, recommended: false, not_recommended_reason: "No alignment was measured for this topic, so it is not recommended." },
    { cluster_id: "c2", label: "Security", answers: 30, commercial_intent: 0.7, owner: author("brand", "Acme", 0.8), brand_authority: 0.8, authorities: [author("brand", "Acme", 0.8), author("competitor", "Rival", 0.5)], current_alignment: 0.5, target_alignment: 0.7, achievability: 0.9, gap_priority: 0, recommended: true, not_recommended_reason: null },
  ],
  gaps: [{ cluster_id: "c1", label: "Pricing", required_concepts: [], structure: null }],
};
const SENTIMENT_NO_RATE = {
  slug: "sentiment", data_source: null, brand_mentions: 0, non_positive_mentions: 1, unattributed_mentions: 1, reason_classes: [], factual_error_reason: "A factual error needs the brand's verified facts.",
  mentions: [{ result_id: "r1", engine: "gemini", captured_at: "2026-10-27T12:00:00.000Z", label: "negative", evidence_start: 0, evidence_end: 9, evidence_text: null, cues: [], reason: null, factual_error: false, factual_error_reason: "x", citation: null }],
  clusters: [],
  threshold: { cells: 0, negative_cells: 0, negative_cell_rate: null, prior_negative_cell_rate: null, prior_cells: 0, rate_threshold: 0.05, rise_threshold: 0.02, min_cells: 30, rose: false, crossed: false },
};
const SENTIMENT_PRE_TREND = (() => {
  const { threshold: _t, ...rest } = SENTIMENT_NO_RATE;
  return rest;
})();

const parsed = <T extends GeoDetail["slug"]>(raw: unknown, _slug: T) => {
  const d = parseGeoDetail(raw);
  expect(d, "a detail exactly as the builder returns it must be accepted").not.toBeNull();
  return d as Extract<GeoDetail, { slug: T }>;
};
const text = () => document.body.textContent ?? "";

describe("GEO detail contract: entity (A2)", () => {
  it("GEO-CONTRACT-1: an unmeasured entity detail (unchecked nodes, null coverage, null risk, withheld score) renders as not measured, with the API's reasons and no zero", () => {
    render(<EntityPanel d={parsed(ENTITY_UNMEASURED, "entity")} />);
    expect(screen.getAllByText(/not checked yet/i)).toHaveLength(7);
    expect(text()).toContain("Score withheld.");
    expect(text()).toContain("Disambiguation risk cannot be measured yet (4 judged brand-name matches of the 30 it needs)");
    expect(text()).toMatch(/sameAs coverage\s*Not measured yet/);
    expect(text()).toContain("4 of the 30 name matches it needs have been seen.");
    expect(text()).toContain("Needs 8 cited passages that contain a category term; the corpus has 3.");
    expect(text()).not.toMatch(/\b0\s*\/\s*100|0%|0\.00/);
  });
  it("GEO-CONTRACT-2: a measured entity detail renders node status, the link gap, coverage, the score and the co-occurrence rates", () => {
    render(<EntityPanel d={parsed(ENTITY_MEASURED, "entity")} />);
    const rows = screen.getAllByRole("row");
    expect(within(rows.find((r) => r.textContent?.includes("Wikidata"))!).getByText("absent")).toBeInTheDocument();
    expect(within(rows.find((r) => r.textContent?.includes("Wikipedia"))!).getByText("thin")).toBeInTheDocument();
    expect(text()).toContain("Not linked: LinkedIn");
    expect(text()).toContain("33%");
    expect(text()).toContain("73");
    expect(text()).toContain("0.75");
    expect(text()).not.toContain("Score withheld.");
  });
  it("GEO-CONTRACT-3: a suppressed authority never shows its score, even when the payload carries one", () => {
    const d = parsed({ ...ENTITY_MEASURED, authority: { score: 88, suppressed: true, reason: "Owner decision 17: withheld." } }, "entity");
    render(<EntityPanel d={d} />);
    expect(text()).toContain("Owner decision 17: withheld.");
    expect(text()).not.toContain("88");
  });
  it("GEO-CONTRACT-4: a null co-occurrence rate is not drawn as 0.00", () => {
    const d = parsed({ ...ENTITY_MEASURED, cooccurrence: { ...ENTITY_MEASURED.cooccurrence, entities: [{ name: "Acme", is_brand: true, passages: 2, rate: null }] } }, "entity");
    render(<EntityPanel d={d} />);
    expect(text()).not.toContain("0.00");
  });
});

describe("GEO detail contract: structure (A3)", () => {
  it("GEO-CONTRACT-5: an uncrawled page and an empty position render as not measured with the API's rationale, never as zero shares", () => {
    render(<StructurePanel d={parsed(STRUCTURE_UNCRAWLED, "structure")} />);
    expect(text()).toMatch(/Your page:\s*Not measured yet/);
    expect(text()).toContain("Your own page has not been crawled");
    expect(text()).toContain("your brand was in no answer in this window");
    expect(screen.queryByText("Prior window")).toBeNull();
  });
  it("GEO-CONTRACT-6: a null prior renders a dash and no movement", () => {
    render(<StructurePanel d={parsed(STRUCTURE_NO_BASELINE, "structure")} />);
    const row = screen.getAllByRole("row").find((r) => r.textContent?.includes("Recommendation clause"))!;
    expect(row.textContent).toContain("—");
    expect(row.textContent).not.toMatch(/▲|▼|▬/);
  });
});

describe("GEO detail contract: divergence (A4)", () => {
  it("GEO-CONTRACT-7: a null project divergence is not measured (not 0.00 agreement) and an empty affinity says so", () => {
    render(<DivergencePanel d={parsed(DIVERGENCE_NONE, "divergence")} base="/p/acme" />);
    expect(text()).toContain("Not measured yet");
    expect(text()).not.toContain("0.00");
    expect(text()).toMatch(/no engine has live answers/i);
  });
  it("GEO-CONTRACT-8: divergent prompts render from winning/losing engine and missing_domains; an empty missing set is stated, not blank", () => {
    render(<DivergencePanel d={parsed(DIVERGENCE_MEASURED, "divergence")} base="/p/acme" />);
    expect(text()).toContain("0.31");
    expect(screen.getByRole("link", { name: "g2.com" })).toHaveAttribute("href", "/p/acme/sources?playbook=g2.com");
    expect(text()).toMatch(/cited every domain/);
    expect(screen.getAllByRole("link").some((l) => l.getAttribute("href") === "/p/acme/prompts?prompt=pr-1&engine=gemini")).toBe(true);
  });
});

describe("GEO detail contract: topics (A5)", () => {
  it("GEO-CONTRACT-9: a null achievability and gap priority are not measured, and a not-recommended topic states the API's reason", () => {
    render(<TopicsPanel d={parsed(TOPICS, "topics")} />);
    expect(text()).toContain("priority not measured yet");
    expect(text()).toContain("achievability not measured yet");
    expect(text()).toContain("No alignment was measured for this topic, so it is not recommended.");
    expect(text()).not.toContain("priority 0.00");
  });
  it("GEO-CONTRACT-10: ownership comes from owner.entity_type, with the margin over the next entity", () => {
    render(<TopicsPanel d={parsed(TOPICS, "topics")} />);
    const sec = screen.getAllByRole("row").find((r) => r.textContent?.includes("Security"))!;
    expect(sec.textContent).toContain("You");
    expect(sec.textContent).toContain("by 30 pts");
    const pr = screen.getAllByRole("row").find((r) => r.textContent?.startsWith("Pricing"))!;
    expect(pr.textContent).toContain("Rival");
    expect(pr.textContent).toContain("by 30 pts");
  });
});

describe("GEO detail contract: sentiment (A6)", () => {
  it("GEO-CONTRACT-11: a mention with no held sentence, no reason and no citation, and a null rate, render without throwing and without a zero rate", () => {
    render(<SentimentPanel d={parsed(SENTIMENT_NO_RATE, "sentiment")} />);
    expect(text()).toContain("no longer held");
    expect(text()).toContain("unclassified");
    expect(text()).toMatch(/Negative cell rate not measured yet/);
    expect(text()).not.toContain("0.0%");
    expect(text()).toContain("1 mentions have no source that could be located");
  });
  it("GEO-CONTRACT-12: a detail persisted before the trend (no threshold) is accepted and shows no invented threshold", () => {
    render(<SentimentPanel d={parsed(SENTIMENT_PRE_TREND, "sentiment")} />);
    expect(text()).toMatch(/Negative cell rate not measured yet\./);
    expect(text()).not.toMatch(/alert fires/);
  });
});

describe("GEO detail contract: a detail that is not the expected shape never throws", () => {
  const ENTITY_AS_THE_DEMO_ONCE_WROTE_IT = { slug: "entity", score: 70, nodes: [{ key: "wikidata", label: "Wikidata", weight: 0.2, status: "absent", url: null, fix: "x" }], same_as: { present: 1, total: 2, missing: [], finding_href: null }, disambiguation: { risk: "low", ratio: 0.02 }, cooccurrence: [{ label: "Acme", value: 0.7, is_brand: true }] };
  const BAD: [string, unknown][] = [
    ["the pre-fix entity shape (the one that crashed on d.same_as.present)", ENTITY_AS_THE_DEMO_ONCE_WROTE_IT],
    ["an entity missing authority", { ...ENTITY_MEASURED, authority: undefined }],
    ["an entity whose nodes is an object", { ...ENTITY_MEASURED, nodes: {} }],
    ["an entity node with an unknown status", { ...ENTITY_MEASURED, nodes: [node("github", { status: "incomplete" })] }],
    ["a structure whose position is null", { ...STRUCTURE_UNCRAWLED, position: null }],
    ["a divergence in the pre-fix shape (winner/loser strings, no winning_engine)", { slug: "divergence", project_divergence: 0.4, qualifying_prompts: 12, prompts: [{ prompt_id: "p", text: "t", divergence: 0.6, outcomes: [], winner: "a", loser: "b", winner_domains: [], loser_domains: [] }], affinity: [{ engine: "a", classes: [] }] }],
    ["a topics detail in the pre-fix shape (rows, no topics)", { slug: "topics", engines: [], rows: [], gaps: [], withheld: 0 }],
    ["a sentiment in the pre-fix shape (span, no evidence_text)", { slug: "sentiment", negative_cell_rate: 0.2, mentions: [{ mention_id: "m", engine: "e", prompt_text: "p", label: "negative", span: "s", cues: [], reason: "r", citation: null, factual_error: false }], clusters: [] }],
    ["a number where a string belongs", { ...TOPICS, topics: [{ ...TOPICS.topics[0], label: 4 }] }],
    ["NaN where a number belongs", { ...DIVERGENCE_MEASURED, project_divergence: Number.NaN }],
    ["an unknown slug", { slug: "nope" }],
    ["a bare slug", { slug: "entity" }],
    ["an array", []],
    ["a string", "entity"],
    ["null", null],
    ["undefined", undefined],
  ];
  it.each(BAD)("GEO-CONTRACT-13: %s parses to null instead of reaching a panel", (_n, raw) => {
    expect(() => parseGeoDetail(raw)).not.toThrow();
    expect(parseGeoDetail(raw)).toBeNull();
  });

  it("GEO-CONTRACT-14: freshness carries no detail and is accepted as the slug alone", () => {
    expect(parseGeoDetail({ slug: "freshness", extra: 1 })).toEqual({ slug: "freshness" });
  });

  const page = () =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <GeoSection />
      </QueryClientProvider>,
    );
  it("GEO-CONTRACT-15: the page renders the entity detail served in the API's shape", async () => {
    served = ENTITY_MEASURED;
    page();
    expect(await screen.findByText("Authoritative nodes")).toBeInTheDocument();
  });
  it("GEO-CONTRACT-16: the page given the pre-fix entity shape keeps the summary and says the detail could not be shown, instead of crashing", async () => {
    served = ENTITY_AS_THE_DEMO_ONCE_WROTE_IT;
    page();
    expect(await screen.findByText(/was not served in a form this page can show/i)).toBeInTheDocument();
    expect(screen.queryByText(/not enough evidence to report/i)).toBeNull();
    expect(screen.getByText("h")).toBeInTheDocument();
  });
});

describe("GEO detail contract: the demo serves the same shapes", () => {
  it("GEO-CONTRACT-17: every demo analysis detail passes the API-shape check, and its panel renders", async () => {
    const call = (path: string, cookie?: string, body?: unknown) => demoFetch(new Request(`http://demo.nominara.internal${path}`, { method: body ? "POST" : "GET", headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
    const login = await call("/v1/auth/otp/verify", undefined, { email: DEMO_EMAIL, code: "12345678" });
    const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
    const projects = ((await (await call("/v1/projects", cookie)).json()) as { data: { id: string; slug: string }[] }).data;
    const seen: string[] = [];
    for (const p of projects) {
      for (const slug of ["entity", "structure", "divergence", "topics", "sentiment"] as const) {
        const a = ((await (await call(`/v1/projects/${p.id}/geo-insights/${slug}`, cookie)).json()) as { data: { detail: unknown } }).data;
        if (a.detail === null) continue;
        const d = parsed(a.detail, slug);
        seen.push(`${p.slug}/${slug}`);
        const ui =
          d.slug === "entity" ? <EntityPanel d={d} /> : d.slug === "structure" ? <StructurePanel d={d} /> : d.slug === "divergence" ? <DivergencePanel d={d} base="/p/x" /> : d.slug === "topics" ? <TopicsPanel d={d} /> : d.slug === "sentiment" ? <SentimentPanel d={d} /> : null;
        expect(() => render(ui)).not.toThrow();
        cleanup();
      }
    }
    expect(seen.length).toBeGreaterThanOrEqual(8);
    expect(new Set(seen.map((s) => s.split("/")[1]))).toEqual(new Set(["entity", "structure", "divergence", "topics", "sentiment"]));
  });
});
