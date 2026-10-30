import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * STORY-094 AUX Health: the Test scenarios table, one test per row where the served shape allows it.
 * Everything drawn here comes from the served wire shapes (aux-audits, aux-findings, rendering-quality);
 * a member the API does not serve (impact_score, manual price) is supplied only where a scenario is
 * about it, and then only to prove the screen renders what it is given.
 */
const env = vi.hoisted(() => ({ IS_DEMO: false }));
vi.mock("@/lib/env", () => ({
  DATA_SOURCE: "api",
  get IS_DEMO() {
    return env.IS_DEMO;
  },
}));
const project = { id: "p1", slug: "acme", name: "Acme", prompts_active: 5, status: "active" };
const q = (data: unknown) => ({ data, isLoading: false, isError: false });
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({ me: q({ active_workspace_id: "w1", timezone: "UTC" }), ws: "w1", ents: q({ plan_key: "business", entitlements: {} }), wallet: q({ available: 100 }), projects: q([project]), zeroProjectTier: false, projectsMax: 10 }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/p/acme/aux",
  useSearchParams: () => new URLSearchParams(""),
  useParams: () => ({ project: "acme" }),
}));

type Row = Record<string, unknown>;
const state = vi.hoisted(() => ({ audit: {} as Record<string, unknown>, findings: [] as Record<string, unknown>[], rendering: null as unknown }));
vi.mock("@/lib/api/aux", async (orig) => ({
  ...(await orig<object>()),
  getLatestAudit: async () => ({ ok: true, data: [state.audit], wallet: null }),
  listFindings: async () => ({ ok: true, data: state.findings, wallet: null }),
}));
vi.mock("@/lib/api/projects", async (orig) => ({
  ...(await orig<object>()),
  getRenderingQuality: async () => ({ ok: true, data: state.rendering, wallet: null }),
}));

import { AuxSection } from "@/components/aux/AuxSection";
import { PatchBlock } from "@/components/patch/PatchBlock";
import { MetricCards } from "@/components/overview/MetricCards";

const baseAudit = {
  audit_id: "a1", project_id: "p1", trigger: "scheduled", scope: "domain_root", status: "completed", started_at: null, completed_at: "2026-10-01T10:00:00Z", created_at: "2026-10-01T10:00:00Z",
  pages_crawled: 12, pages_failed: 0, aux_score: 64, capped: false, delta: 3.2, rule_version: "aux-rules@1", excluded_rules: [], findings: { critical: 0, high: 1, medium: 0, low: 0 }, llms_txt_present: null, sitemap_url_count: null,
  categories: [
    { category: "crawler_access", weight: 0.28, subscore: 60 },
    { category: "structured_data", weight: 0.22, subscore: 70 },
    { category: "context_fitness", weight: 0.2, subscore: 80 },
    { category: "render_mode", weight: 0.15, subscore: 90 },
    { category: "freshness", weight: 0.1, subscore: 50 },
    { category: "entity_clarity", weight: 0.05, subscore: 50 },
  ],
};
const finding = (over: Row = {}): Row => ({
  finding_id: "f1", audit_id: "a1", project_id: "p1", rule_code: "AUX-R-020", title: "Main-content ratio low", category: "context_fitness", severity: "high", status: "open",
  consequence: null, url: "https://acme.test/pricing", affected_pages: 3, measured_value: 0.2, threshold_value: 0.4,
  evidence: { selector: "main", snippet: "<main>…</main>", measured: 0.2, expected: 0.4 }, auto_fixable: false, requires_human_review: false, wont_fix: null,
  first_detected_at: "2026-09-20T00:00:00Z", last_detected_at: "2026-10-01T00:00:00Z", resolved_at: null, regressed_at: null, occurrence_count: 1, rule_version: "aux-rules@1", task_id: null, ...over,
});
const wrap = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AuxSection /></QueryClientProvider>);

beforeEach(() => {
  env.IS_DEMO = false;
  state.audit = { ...baseAudit };
  state.findings = [finding()];
  state.rendering = null;
});
afterEach(cleanup);

describe("STORY-094 AUX Health", () => {
  it("STORY-094-S1 FR-AX-UI-01: the score panel shows five subscores, the delta, the page count and the verification state", async () => {
    wrap();
    await screen.findByText(/since last audit/);
    for (const label of ["Crawler access", "Structured data", "Context fitness", "Render mode", "Freshness + entity"]) expect(screen.getByText(label)).toBeTruthy();
    expect(screen.getByText(/▲ \+3\.2 since last audit/)).toBeTruthy();
    expect(screen.getByText(/12 pages/)).toBeTruthy();
    expect(screen.getByText(/domain verified/)).toBeTruthy();
  });

  it("STORY-094-S2 FR-AX-UI-02: an open critical crawler-access failure renders the cap banner and explains the cap in the product", async () => {
    state.audit = { ...baseAudit, capped: true, uncapped_score: 88, aux_score: 72 };
    wrap();
    const banner = await screen.findByRole("status");
    expect(banner.textContent).toMatch(/Capped at 72/);
    expect(banner.textContent).toMatch(/critical crawler-access failure/i);
    expect(banner.textContent).toMatch(/fix access first/i);
  });

  it("STORY-094-S3 FR-AX-UI-02: findings are ordered by impact when the API serves one, and the heading says what the order is", async () => {
    state.findings = [
      finding({ finding_id: "lo", title: "Low-impact critical", severity: "critical", impact_score: 10 }),
      finding({ finding_id: "hi", title: "High-impact medium", severity: "medium", impact_score: 90 }),
    ];
    wrap();
    await screen.findByText("High-impact medium");
    const titles = screen.getAllByRole("listitem").map((li) => li.textContent ?? "").filter((t) => /(Low-impact critical|High-impact medium)/.test(t));
    expect(titles[0]).toMatch(/High-impact medium/);
    expect(titles[1]).toMatch(/Low-impact critical/);
    expect(screen.getByRole("heading", { name: /ordered by impact/i })).toBeTruthy();
    const row = screen.getByText("High-impact medium").closest("li")!;
    for (const k of ["Measured", "Threshold", "Evidence"]) expect(within(row).getByText(k)).toBeTruthy();
  });

  it("STORY-094-S3b: with no impact served the order is severity and the heading never claims impact", async () => {
    state.findings = [finding({ finding_id: "a", title: "Medium one", severity: "medium" }), finding({ finding_id: "b", title: "Critical one", severity: "critical" })];
    wrap();
    await screen.findByText("Critical one");
    expect(screen.getByRole("heading", { name: /ordered by severity/i })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /ordered by impact/i })).toBeNull();
  });

  it("STORY-094-S3c FR-AX-UI-02: the concrete fix is read from the served guidance when the finding carries it", async () => {
    state.findings = [finding({ guidance: { summary: "Move the answer above the fold.", steps: ["Wrap the answer in main", "Re-run the audit"], alignment_link: null } })];
    wrap();
    const row = (await screen.findByText("Main-content ratio low")).closest("li")!;
    expect(within(row).getByText("Fix")).toBeTruthy();
    expect(within(row).getByText(/Move the answer above the fold/)).toBeTruthy();
    expect(within(row).getByText(/Wrap the answer in main/)).toBeTruthy();
  });

  it("STORY-094-S4/S5 FR-AX-UI-04: a copied patch carries its precondition hash, and a changed page is detectable", () => {
    const patch = { patch_id: "pt", kind: "robots" as const, target: "https://acme.test/robots.txt", content: "User-agent: GPTBot\nAllow: /", content_before_hash: "sha256:abc123", page_matches: true, requires_human_review: false, review_reason: null, explanation: "" };
    const { rerender } = render(<PatchBlock patch={patch} />);
    expect(screen.getByText("sha256:abc123")).toBeTruthy();
    expect(screen.getByText(/your page still matches/)).toBeTruthy();
    rerender(<PatchBlock patch={{ ...patch, page_matches: false }} />);
    expect(screen.getByText(/your page has changed since/)).toBeTruthy();
    expect(screen.queryByText(/still matches/)).toBeNull();
    rerender(<PatchBlock patch={{ ...patch, page_matches: null }} />);
    expect(screen.queryByText(/changed since/)).toBeNull();
    expect(screen.queryByText(/still matches/)).toBeNull();
  });

  it("STORY-094-S6 FR-AX-UI-03: a rendering finding links back to the attribute it suppresses, and that attribute links forward to the finding", async () => {
    const cause = { finding_id: "f1", rule_code: "AUX-R-020", severity: "high", title: "Main-content ratio low" };
    state.rendering = { blended: { score: 40, mentions_counted: 10, data_source: "live", attributes: [{ attribute: "price", weight: 0.4, coverage: 0, surface_unavailable: false, cause }] }, engines: [], rich_rendering_engines: ["gemini"] };
    wrap();
    const row = (await screen.findByText("Main-content ratio low")).closest("li")!;
    const back = await within(row).findByRole("link", { name: /price/i });
    expect(back.getAttribute("href")).toBe("/p/acme/overview#rendering");
    expect(row.id).toBe("finding-AUX-R-020");
    cleanup();
    render(<MetricCards sc={{ blended: { metrics: { presence_rate: null, share_of_voice: null, sentiment_score: null, rendering_quality: 40, cells_total: 0, cells_present: 0, citations_total: 0, citations_owned: 0, citation_share: null }, metrics_delta: {}, confidence: "high" } } as never} trackedEntities={1} rendering={state.rendering as never} base="/p/acme" />);
    expect(screen.getByRole("link", { name: /price.*AUX-R-020/ }).getAttribute("href")).toBe("/p/acme/aux?finding=AUX-R-020");
  });

  it("STORY-094-S7 FR-AX-UI-04: no control on a finding can mark it resolved", async () => {
    wrap();
    const row = (await screen.findByText("Main-content ratio low")).closest("li")!;
    expect(within(row).queryByRole("button", { name: /resolve|mark.*(fixed|done)|\bfixed\b/i })).toBeNull();
    await userEvent.click(within(row).getByRole("button", { name: /actions for/i }));
    const items = await screen.findAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual(["Acknowledge", "Won't fix…"]);
    fireEvent.keyDown(document.body, { key: "Escape" });
  });

  it("STORY-094-S8 FR-AX-UI-04: a finding the API marks resolved shows as resolved by the audit that did not reproduce it, not as open", async () => {
    state.findings = [finding({ finding_id: "r", title: "Was broken", status: "resolved", resolved_at: "2026-10-02T00:00:00Z" })];
    wrap();
    await screen.findByText(/No open findings/);
    expect(screen.getByText(/not reproduced by the audit of/)).toBeTruthy();
  });

  it("STORY-094-S9 FR-AX-UI-05: an unverified domain restricts scope, names every excluded rule, offers verification and shows no raw refusal", async () => {
    state.audit = { ...baseAudit, scope: "public_surface", excluded_rules: [{ rule_code: "AUX-R-030", title: "Rendered DOM parity" }, { rule_code: "AUX-R-031", title: "Server log crawlers" }] };
    wrap();
    await screen.findByText(/Public surface only/);
    expect(screen.getByText(/AUX-R-030 Rendered DOM parity/)).toBeTruthy();
    expect(screen.getByText(/AUX-R-031 Server log crawlers/)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: /verify domain|domain not verified/i }).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/domain_not_verified|precondition_unmet|forbidden|403/i);
  });

  it("STORY-094-S11 FR-AX-UI-06: scheduled, onboarding and post-fix audits are labelled free", async () => {
    for (const trigger of ["scheduled", "onboarding", "post_fix"]) {
      state.audit = { ...baseAudit, trigger };
      wrap();
      await screen.findByText(/Last audit/);
      expect(screen.getByText(/Last audit/).textContent).toMatch(/audit · free/);
      cleanup();
    }
  });
});
