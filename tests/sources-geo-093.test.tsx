import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GeoSection } from "@/components/geo/GeoSection";
import { renderableRecommendations } from "@/components/geo/recommendations";
import { AlignmentWorkbench } from "@/components/geo/AlignmentWorkbench";
import { SourcesSection } from "@/components/sources/SourcesSection";
import { calendarDaysAgo, fmtVerifiedAge } from "@/lib/format";
import { METRIC_COPY } from "@/lib/copy/metrics";

/** STORY-093: Sources index + GEO Insights, rendered over the real wrappers' return shapes. */
const state = vi.hoisted(() => ({
  idx: null as unknown,
  playbook: null as unknown,
  digest: null as unknown,
  tf: "30d",
  pb: null as string | null,
  mode: "ok" as "ok" | "error" | "hang",
  indexCalls: [] as string[],
  alignment: null as unknown,
  opened: null as unknown,
  patch: null as unknown,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/p/acme/sources",
  useSearchParams: () => new URLSearchParams(`tf=${state.tf}${state.pb ? `&playbook=${state.pb}` : ""}`),
  useParams: () => ({ project: "acme" }),
}));
vi.mock("@/components/project/useProject", () => ({
  useProject: () => ({ slug: "acme", project: { id: "p1", slug: "acme", name: "Acme" }, ws: "w1", ents: { data: { entitlements: { "exports.csv": true } } } }),
  useProjectFilters: () => ({ filters: { timeframe: state.tf, engines: [], topics: [] }, set: vi.fn(), key: "k" }),
}));
vi.mock("@/lib/session", () => ({ ent: (d: { entitlements: Record<string, unknown> }, k: string) => d.entitlements[k], useWorkspaceTimezone: () => "UTC" }));
const gate = () => (state.mode === "hang" ? new Promise<never>(() => undefined) : null);
vi.mock("@/lib/api/sources", () => ({
  getSourceIndex: async (_p: string, tf: string) => {
    state.indexCalls.push(tf);
    await gate();
    return state.mode === "error" ? { ok: false, error: { message: "boom", code: "x", status: 503 } } : { ok: true, data: state.idx };
  },
  getPlaybook: async () => ({ ok: true, data: state.playbook }),
}));
vi.mock("@/lib/api/analytics", () => ({
  getGeoDigest: async () => {
    await gate();
    return state.mode === "error" ? { ok: false, error: { message: "boom", code: "x", status: 503 } } : { ok: true, data: state.digest };
  },
}));
vi.mock("@/lib/api/geo", () => ({
  listAlignmentTargets: async () => ({ ok: true, data: { project_id: "p1", clusters: [{ cluster_id: "c", label: "Cluster", prompt_count: 3 }], pages: [{ target_url: "https://acme.com/p", sources: ["project_root"] }], sessions: [], corpus: { passages: 20, domains: ["a.com"] }, credits_charged: 0 }, wallet: null }),
  getGeoAnalysis: async () => ({ ok: false, error: { message: "n/a", code: "x", status: 404 } }),
  openAlignment: async () => ({ ok: true, data: state.opened }),
  getAlignment: async () => ({ ok: true, data: state.alignment }),
  recomputeAlignment: async () => ({ ok: true, data: state.alignment }),
  createAlignmentPatch: async () => ({ ok: true, data: state.patch }),
}));
vi.mock("@/lib/api/errors", () => ({
  isDemoData: () => false,
  unwrap: (r: { ok: boolean; data?: unknown; error?: { message: string } }) => {
    if (!r.ok) throw new Error(r.error!.message);
    return r.data;
  },
}));

const dom = (o: Record<string, unknown>) => ({
  domain: "x.com", influence: 0.1, citations: 5, prompts: 2, source_class: "blog", brand_present: false, verified_at: "2026-10-20T10:00:00Z",
  gap_severity: "low", seedable: true, top_urls: [{ url: "x.com/a", citations: 3, last_seen: "2026-10-20" }], competitors_present: [], ...o,
});
const index = (domains: unknown[]) => ({ window: { from: "2026-10-01", to: "2026-10-30" }, source_coverage: 40, domains });

const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

beforeEach(() => {
  state.mode = "ok";
  state.tf = "30d";
  state.pb = null;
  state.indexCalls = [];
  state.idx = index([
    dom({ domain: "reddit.com", gap_severity: "critical", influence: 0.4, competitors_present: ["Rival"] }),
    dom({ domain: "lowgap.com", gap_severity: "low", influence: 0.3 }),
    dom({ domain: "rival.com", source_class: "vendor_owned", seedable: false, gap_severity: "none", influence: 0.2, competitors_present: ["Rival"] }),
    dom({ domain: "unverified.com", brand_present: null, verified_at: null, gap_severity: null, influence: 0.1 }),
  ]);
});
afterEach(cleanup);

describe("Sources", () => {
  it("STORY-093-S1 FR-SR-01a: renders every documented column and expandable top URLs", async () => {
    wrap(<SourcesSection />);
    const table = await screen.findByRole("table", { name: /source and citation index/i });
    for (const h of ["Domain", "Influence", "Cites", "Prompts", "Class", "You?", "Gap"]) expect(within(table).getByText(h)).toBeTruthy();
    const btn = within(table).getByRole("button", { name: /lowgap\.com/ });
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(btn);
    expect(btn.getAttribute("aria-expanded")).toBe("true");
  });

  it("STORY-093-S2 FR-SR-02a: brand presence shows as verified WITH its age as visible text; unverified is never 'no'", async () => {
    wrap(<SourcesSection />);
    const table = await screen.findByRole("table", { name: /source and citation index/i });
    const row = within(table).getByText("reddit.com").closest("tr")!;
    expect(row.textContent).toMatch(/verified.*Oct 20, \d{4} · (\d+d ago|today)/i);
    const un = within(table).getByText("unverified.com").closest("tr")!;
    expect(un.textContent).toMatch(/not verified yet/i);
    expect(un.textContent).not.toMatch(/\bno\b/i);
  });

  it("STORY-093-S2 FR-SR-02a: a boolean presence with no verified_at is unverified, never labelled 'verified'", async () => {
    state.idx = index([dom({ domain: "assumed.com", brand_present: true, verified_at: null })]);
    wrap(<SourcesSection />);
    const row = (await screen.findByText("assumed.com")).closest("tr")!;
    expect(row.textContent).toMatch(/not verified yet/i);
    expect(row.textContent).not.toMatch(/verified (?!yet)/i);
    expect(row.textContent).not.toMatch(/\b(yes|no)\b/i);
  });

  it("STORY-093-S2 FR-SR-02a: the verified age counts calendar days in the workspace timezone, matching the date shown", () => {
    const iso = "2026-10-20T23:30:00Z";
    const now = Date.parse("2026-10-21T00:10:00Z");
    expect(calendarDaysAgo(iso, "UTC", now)).toBe(1);
    expect(calendarDaysAgo(iso, "Asia/Kolkata", now)).toBe(0);
    expect(calendarDaysAgo(iso, "UTC", Date.parse("2026-10-20T23:59:00Z"))).toBe(0);
  });

  it("STORY-093-S3 FR-SR-03a: a low-severity gap on a seedable domain exposes no playbook", async () => {
    wrap(<SourcesSection />);
    const table = await screen.findByRole("table", { name: /source and citation index/i });
    expect(within(within(table).getByText("lowgap.com").closest("tr")!).queryByRole("button", { name: /playbook/i })).toBeNull();
    expect(within(within(table).getByText("reddit.com").closest("tr")!).getByRole("button", { name: /playbook/i })).toBeTruthy();
  });

  it("STORY-093-S4 FR-SR-03a: a competitor-owned domain is marked not seedable, not omitted", async () => {
    wrap(<SourcesSection />);
    const row = (await screen.findByText("rival.com")).closest("tr")!;
    expect(row.textContent).toMatch(/not seedable/i);
    expect(within(row).queryByRole("button", { name: /playbook/i })).toBeNull();
  });

  it("STORY-093-S5 FR-SR-04a: a playbook with no verified rules says 'rules unavailable' with the reason, quotes nothing, states Nominara never posts", async () => {
    state.pb = "reddit.com";
    state.playbook = { domain: "reddit.com", target_url: "reddit.com/r/x", why: "Cited a lot", rules: [], rules_unavailable_reason: "No verified platform rules text is held yet.", outline: ["Answer the question"], disclosure: "Say who you are", do_not: ["Do not astroturf"], verification: "We re-fetch", template_slug: "t", template_version: 1 };
    wrap(<SourcesSection />);
    const dlg = await screen.findByRole("dialog");
    await waitFor(() => expect(dlg.textContent).toMatch(/rules unavailable/i));
    expect(dlg.textContent).toContain("No verified platform rules text is held yet.");
    expect(dlg.querySelector("q")).toBeNull();
    expect(dlg.textContent).toMatch(/never posts on your behalf/i);
    expect(dlg.textContent).toMatch(/Disclosure/);
    expect(dlg.textContent).toMatch(/Do not astroturf/);
  });

  it("STORY-093-S6 FR-SR-01a: export and compare follow the active filters", async () => {
    state.tf = "90d";
    wrap(<SourcesSection />);
    await screen.findByRole("table", { name: /source and citation index/i });
    expect(state.indexCalls.every((t) => t === "90d")).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: /compare to competitors/i }));
    expect(screen.getAllByText("Rival").length).toBeGreaterThan(0);
    const blobs: Blob[] = [];
    URL.createObjectURL = (b: Blob | MediaSource) => (blobs.push(b as Blob), "blob:x");
    URL.revokeObjectURL = () => {};
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await userEvent.click(screen.getByRole("button", { name: /export/i }));
    expect(blobs).toHaveLength(1);
    const csv = await blobs[0]!.text();
    expect(csv).toContain("reddit.com");
    expect(csv).toContain("verified_at");
    expect(csv).toContain("# Window,2026-10-01 to 2026-10-30");
    expect(csv).toMatch(/unverified\.com.*,not_verified,,/);
  });

  it("STORY-093-S16 NFR-UI-05: Sources has loading, empty, error-with-retry and partial states", async () => {
    state.mode = "hang";
    wrap(<SourcesSection />);
    expect(document.querySelector("[aria-busy], .animate-pulse, [data-skeleton]")).toBeTruthy();
    cleanup();
    state.mode = "ok";
    state.idx = index([]);
    wrap(<SourcesSection />);
    expect(await screen.findByText(/no citations yet/i)).toBeTruthy();
    cleanup();
    state.mode = "error";
    wrap(<SourcesSection />);
    expect(await screen.findByRole("button", { name: /retry/i })).toBeTruthy();
    cleanup();
    state.mode = "ok";
    state.idx = index([dom({ domain: "a.com", brand_present: null, verified_at: null, gap_severity: null })]);
    wrap(<SourcesSection />);
    expect(await screen.findByText(/not verified yet/i)).toBeTruthy();
  });
});

const ev = { passages: 40, cells: 120, window_days: 30 };
const summary = (o: Record<string, unknown>) => ({ slug: "alignment", code: "A1", title: "Alignment", status: "ready", score: 0.7, headline: "Headline", verdict: "action", lever_rank: null, minimum: "At least 30 passages.", evidence: ev, ...o });

const card = (t: string) => screen.getAllByText(t).map((e) => e.closest("a")!).find((a) => a.textContent?.includes("Evidence:"))!;

describe("GEO Insights", () => {
  beforeEach(() => {
    state.digest = {
      evidence: { passages: 40, cells: 120 }, needs: null, levers: [],
      analyses: [
        summary({ slug: "alignment", code: "A1", lever_rank: 2 }),
        summary({ slug: "entity", code: "A2", title: "Entity", lever_rank: 1, headline: "Top lever headline" }),
        summary({ slug: "divergence", code: "A4", title: "Divergence", status: "insufficient", score: null, lever_rank: 1, evidence: { passages: null, cells: 3, window_days: 30 } }),
        summary({ slug: "freshness", code: "A7", title: "Freshness", status: "post_launch", score: null, lever_rank: null, evidence: { passages: null, cells: 0, window_days: 30 } }),
      ],
    };
  });

  it("STORY-093-S7 FR-GEO-UI-01: the highest-lever ready analysis is promoted; an insufficient one never is", async () => {
    wrap(<GeoSection />);
    await screen.findByText("Top lever headline");
    const promoted = screen.getByText("highest lever").closest("a")!;
    expect(promoted.textContent).toContain("Entity");
    expect(promoted.textContent).not.toContain("Divergence");
  });

  it("STORY-093-S8 FR-GEO-UI-02: every analysis card states its evidence base (passages, answers, window)", async () => {
    wrap(<GeoSection />);
    await screen.findByText("Top lever headline");
    const cards = screen.getAllByText(/^Evidence:/);
    expect(cards).toHaveLength(4);
    expect(cards[0]!.textContent).toMatch(/cited passages.*answers.*days/);
  });

  it("STORY-093-S9 FR-GEO-UI-02: below the minimum the card states what it needs and shows no score", async () => {
    wrap(<GeoSection />);
    await screen.findByText("Top lever headline");
    const c = card("Divergence");
    expect(c.textContent).toMatch(/needs at least 30 passages/i);
    expect(c.querySelector(".text-2xl")).toBeNull();
  });

  it("STORY-093-S15 FR-GEO-UI-06: a post-launch analysis is absent-with-a-reason, not an empty panel", async () => {
    wrap(<GeoSection />);
    await screen.findByText("Top lever headline");
    const c = card("Freshness");
    expect(c.textContent).toMatch(/after launch/i);
    expect(c.textContent).toMatch(/needs/i);
  });

  it("STORY-093-S16 NFR-UI-05: GEO digest has loading, empty, error-with-retry states", async () => {
    state.mode = "hang";
    wrap(<GeoSection />);
    expect(document.querySelector(".animate-pulse")).toBeTruthy();
    cleanup();
    state.mode = "ok";
    state.digest = { evidence: null, needs: "Needs 30 answers.", levers: [], analyses: [] };
    wrap(<GeoSection />);
    expect(await screen.findByText(/needs 30 answers/i)).toBeTruthy();
    cleanup();
    state.mode = "error";
    wrap(<GeoSection />);
    expect(await screen.findByRole("button", { name: /retry/i })).toBeTruthy();
  });
});

describe("recommendations", () => {
  const rec = (o: Record<string, unknown>) => ({ id: "r", kind: "semantic_node", node_type: "capability", phrase: "SOC 2", severity: null, corpus_doc_ratio: 0.6, present_in_content: false, projected_gain: 0.02, priority_rank: 1, guardrail: "phrase_only", requires_human_review: false, warning: null, evidence: [{ domain: "a.com", url: "https://a.com/x", snippet: "We are SOC 2." }], ...o });
  const alignment = (recs: unknown[]) => ({
    alignment_id: "al1", target_url: "https://acme.com/p", prompt_cluster: { cluster_id: "c", label: "Cluster", prompt_count: 3, engines: [] },
    centroid: { source_passage_count: 20, source_domains: ["a.com"], built_at: "2026-10-01T00:00:00Z" },
    alignment: { baseline: 0.5, current: 0.55, target_band: [0.6, 0.8], percentile_vs_cited_docs: 40 }, coverage: { required_nodes: 5, present_nodes: 2, coverage_ratio: 0.4 },
    content: { chunks: [] }, low_confidence: false, recommendations: recs,
    projection: { naive_sum: 0.05, diminished_sum: 0.04, diminishing_returns_factor: 0.85, method: "additive_blend_estimate", confidence: "modeled", caveat: "c" },
    anti_filler_policy: { generation: "disabled", explanation: "No filler." }, status: "ready", status_reason: null, draft_status: "ready",
  });
  const patch = { patch_id: "pt", kind: "markdown", target_url: "https://acme.com/p", content_after: "## SOC 2", content_before_hash: "sha256:a", preconditions: [{ kind: "page_hash", value: "abc" }], requires_human_review: true, review_reason: "Contains compliance claims." };
  const openSession = async () => {
    Element.prototype.scrollIntoView = () => {};
    state.opened = { session_id: "al1", status: "pending", poll_url: "/v1/geo/alignment/al1", credits_charged: 0 };
    wrap(<AlignmentWorkbench projectId="p1" ws="w1" />);
    await userEvent.click(await screen.findByRole("button", { name: /open/i }));
    await screen.findByRole("region", { name: /alignment for/i });
  };

  it("STORY-093-S10 FR-GEO-UI-03: a recommendation stripped of its evidence does not render", () => {
    const kept = renderableRecommendations([rec({ id: "ok" }), rec({ id: "no-snip", evidence: [] }), rec({ id: "no-ev", evidence: undefined }), rec({ id: "no-ratio", corpus_doc_ratio: undefined }), rec({ id: "null-ratio", corpus_doc_ratio: null })] as never);
    expect(kept.map((r) => r.id)).toEqual(["ok"]);
  });

  for (const kind of ["semantic_node", "structure", "jsonld", "faq_schema"]) {
    it(`STORY-093-S10 FR-GEO-UI-03 / decision 36: a ${kind} recommendation without evidence is not rendered`, async () => {
      const bare = { phrase: "Bare phrase" };
      state.alignment = alignment([rec({ id: "ok", phrase: "Kept phrase" }), rec({ id: "bare", kind, ...bare, evidence: [] }), rec({ id: "bare2", kind, ...bare, evidence: undefined })]);
      await openSession();
      expect(screen.getByText("Kept phrase")).toBeTruthy();
      expect(screen.queryByText("Bare phrase")).toBeNull();
      expect(screen.getAllByRole("listitem").filter((li) => li.textContent?.includes("≈ +"))).toHaveLength(1);
    });
    it(`STORY-093-S10 FR-GEO-UI-03 / decision 36: a ${kind} recommendation with evidence is rendered`, () => {
      expect(renderableRecommendations([rec({ id: "ok", kind })] as never).map((r) => r.id)).toEqual(["ok"]);
    });
  }

  it("STORY-093-S10 FR-GEO-UI-03: through the workbench, a concept recommendation without evidence is absent from the DOM", async () => {
    state.alignment = alignment([rec({ id: "ok", phrase: "Kept phrase" }), rec({ id: "bare", phrase: "Bare phrase", evidence: [] })]);
    await openSession();
    expect(screen.getByText("Kept phrase")).toBeTruthy();
    expect(screen.queryByText("Bare phrase")).toBeNull();
    expect(document.body.textContent).not.toContain("Bare phrase");
  });

  it("STORY-093-S11 FR-GEO-UI-04: a verifiable-claim recommendation shows its accuracy warning, and Copy patch stays disabled until the operator acknowledges", async () => {
    state.alignment = alignment([rec({ node_type: "compliance", requires_human_review: true, warning: "Only add this if true." })]);
    state.patch = patch;
    await openSession();
    expect(screen.getByText("Only add this if true.")).toBeTruthy();
    // A stored draft is not on screen until the operator edits: type, wait for the recompute, then build.
    await userEvent.type(screen.getByRole("textbox", { name: /test a change/i }), "x");
    await waitFor(() => expect(screen.getByRole("button", { name: /build copy-ready patch/i })).toBeEnabled(), { timeout: 3000 });
    await userEvent.click(screen.getByRole("button", { name: /build copy-ready patch/i }));
    const copyBtn = (await screen.findByRole("button", { name: /copy patch/i })) as HTMLButtonElement;
    expect(screen.getByText("Contains compliance claims.")).toBeTruthy();
    expect(copyBtn.disabled).toBe(true);
    await userEvent.click(screen.getByRole("checkbox", { name: /checked these claims/i }));
    expect(copyBtn.disabled).toBe(false);
  });

  it("STORY-093-S14 FR-GEO-UI-05: projected gain renders only through the modelled-estimate constant, never a literal", () => {
    const src = readFileSync("components/geo/AlignmentWorkbench.tsx", "utf8");
    expect(src).toContain("METRIC_COPY.projected_gain_caveat");
    expect(src).not.toMatch(/ranking guarantee/i);
    expect(METRIC_COPY.projected_gain_caveat).toMatch(/modeled estimate.*not a ranking guarantee/i);
    for (const f of ["components/geo/AlignmentWorkbench.tsx", "components/geo/GeoSection.tsx", "components/geo/Analyses.tsx"]) expect(readFileSync(f, "utf8")).not.toMatch(/ranking guarantee/i);
  });

  it("Owner decision 37 (2026-10-30) STORY-093-S14 FR-GEO-UI-05: the visible projected-gain label equals METRIC_COPY.projected_gain_caveat", async () => {
    state.alignment = alignment([rec({ id: "ok" })]);
    await openSession();
    const label = screen.getByText(METRIC_COPY.projected_gain_caveat);
    expect(label.textContent).toBe(METRIC_COPY.projected_gain_caveat);
    expect(label.textContent).toMatch(/modeled estimate.*not a ranking guarantee/i);
    expect(screen.getByText(/≈ \+0\.020/).getAttribute("title")).toBe(METRIC_COPY.projected_gain_caveat);
  });

  it("STORY-093 review: fmtVerifiedAge gives 'MMM DD, YYYY · Nd ago' in the workspace timezone", () => {
    const now = Date.parse("2026-10-21T12:00:00Z");
    expect(fmtVerifiedAge("2026-10-20T20:00:00Z", "UTC", now)).toBe("Oct 20, 2026 · 1d ago");
    expect(fmtVerifiedAge("2026-10-20T20:00:00Z", "Asia/Kolkata", now)).toBe("Oct 21, 2026 · today");
    expect(fmtVerifiedAge(null, "UTC", now)).toBe("");
  });

  it("STORY-093-S13 FR-GEO-UI-05: no page editor on the surface; the output is a copy-ready patch", () => {
    const src = readFileSync("components/geo/AlignmentWorkbench.tsx", "utf8");
    expect(src).toMatch(/not a page editor/i);
    expect(src).not.toMatch(/contentEditable|<Editor|monaco|codemirror|tiptap/i);
    expect(src).toMatch(/copy-ready patch/i);
  });
});
