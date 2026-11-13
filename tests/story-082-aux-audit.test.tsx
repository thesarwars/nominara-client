import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuxAuditTool } from "@/components/tools/AuxAuditTool";
import { RunResult } from "@/components/tools/RunResult";
import type { ApiToolRunDetail } from "@/lib/api/contract";
import { toolRunDetailView } from "@/lib/api/tool-runs";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { mount, ok, shell } from "./helpers/story-095";

// STORY-082, client side: the AUX Audit tool screen on the contract nominara-api serves (contracts/tools/aux-audit.schema.ts). Scenarios 2, 4, 12-15 are
// proved in the API repo (cache, both fetches, forgery guard, refund, fact tables); here the client side of 1-3, 5-11, 13-15 and the rate-limit state.
const useShell = vi.fn();
const t = { auditSite: vi.fn(), estimateAuxAudit: vi.fn(), getToolRun: vi.fn(), convertRun: vi.fn() };
vi.mock("@/components/shell/useShell", () => ({ useShell: () => useShell() }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), useWorkspaceTimezone: () => "UTC", useWalletSink: () => undefined }));
vi.mock("@/lib/api/tools", () => ({
  auditSite: (...a: unknown[]) => t.auditSite(...a),
  estimateAuxAudit: (...a: unknown[]) => t.estimateAuxAudit(...a),
  getToolRun: (...a: unknown[]) => t.getToolRun(...a),
  convertRun: (...a: unknown[]) => t.convertRun(...a),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/feedback/toast", () => ({ useToasts: (sel: (s: { push: () => void }) => unknown) => sel({ push: vi.fn() }) }));

const RUN_ID = "44444444-4444-4444-8444-444444444444";
const NOTE = "Not tracked — this result is not scored into any project.";
const DNC = "Site files and up to the requested pages only; nothing is scored into a project and no history is kept.";
const SUMMARY = "GPTBot is blocked from your whole site; ClaudeBot and PerplexityBot may read it.";

const estimate = (over: Record<string, unknown> = {}) => ({
  mode: "full",
  pages: 25,
  page_cap: 25,
  credits: 10,
  band: { label: "up to 25 pages", first_band_pages: 25, beyond_first_band: false, extra_pages: 0 },
  pricing: { pages_priced: 25, base_credits: 10, base_page_band: 25, extra_page_credits: 1 },
  site_files_included: true,
  patches_free: true,
  price_depends_on_verification: false,
  credits_charged: 0,
  ...over,
});

const siteFiles = () => ({
  summary: SUMMARY,
  agents: [
    { agent: "GPTBot", access: "blocked", meaning: "GPTBot cannot read any page, so ChatGPT cannot cite you." },
    { agent: "ClaudeBot", access: "allowed", meaning: "ClaudeBot may read every page." },
    { agent: "PerplexityBot", access: "unknown", meaning: "robots.txt could not be read, so this agent's access is not known." },
  ],
  files: [
    { file: "robots.txt", state: "present", meaning: "Tells AI crawlers which paths they may read." },
    { file: "llms.txt", state: "absent", meaning: "No llms.txt: engines fall back to your sitemap and links." },
    { file: "sitemap", state: "unreachable", meaning: "The sitemap could not be fetched." },
  ],
  checked_at: "2026-10-27T11:00:00.000Z",
});

const patch = (over: Record<string, unknown> = {}) => ({
  kind: "robots",
  target_url: "https://acme.test/robots.txt",
  content_after: "User-agent: GPTBot\nAllow: /",
  unified_diff: null,
  explanation: "Removes the Disallow that blocks GPTBot.",
  derivation: "Derived from your robots.txt",
  requires_human_review: false,
  review_reason: null,
  risk_flags: [],
  preconditions: [{ kind: "file_hash", value: `sha256:${"a".repeat(64)}` }],
  free: true,
  credits_charged: 0,
  ...over,
});
const finding = (over: Record<string, unknown> = {}) => ({
  consequence: "ChatGPT cannot read your site, so it cannot cite you.",
  title: "GPTBot blocked",
  rule_code: "AUX-R-001",
  category: "crawler_access",
  severity: "critical",
  url: "https://acme.test/robots.txt",
  affected_pages: 1,
  measured_value: 1,
  threshold_value: 0,
  evidence: { snippet: "Disallow: /" },
  auto_fixable: true,
  requires_human_review: false,
  patch: patch(),
  ...over,
});
const EXCLUDED = [
  { rule_code: "AUX-R-028", title: "Interaction-gated content", category: "context_fitness", weight_points: 4.5, reason: "Needs ownership of the domain to run." },
  { rule_code: "AUX-R-031", title: "Content stale versus the category", category: "freshness", weight_points: 3, reason: "Needs ownership of the domain to run." },
];
const audit = (over: Record<string, unknown> = {}) => ({
  score: { value: 61, partial: true, label: "Partial score — public surface only", excluded_weight_points: 7.5, unmeasured_categories: [], capped: false },
  excluded_rules: EXCLUDED,
  scope_note: "This domain is not verified, so only the URL you gave and the site files were audited.",
  findings: [finding(), finding({ rule_code: "AUX-R-002", title: "No llms.txt", consequence: "Engines have no curated entry point to your site.", patch: null, severity: "medium" })],
  findings_total: 2,
  findings_omitted: 0,
  patches_included: 1,
  pages: { requested: 1, raw_fetched: 1, rendered_fetched: 1, judged: 1, unreachable: [] },
  charge: { credits: 10, band_label: "up to 25 pages", site_files_included: true, patches_credits: 0 },
  ...over,
});
const result = (over: Record<string, unknown> = {}) => ({ schema_version: 1, mode: "full", url: "https://acme.test/", host: "acme.test", domain_verified: false, scope: "public_surface", site_files: siteFiles(), audit: audit(), ...over });

/** A stored AUX Audit run as GET /v1/tools/runs/{id} returns it, mapped to the view the screen renders. */
function stored(over: { status?: string; credits?: number; result?: unknown; converted?: string | null } = {}) {
  const res = over.result === undefined ? result() : over.result;
  return toolRunDetailView({
    id: RUN_ID,
    tool_key: "aux_audit",
    status: over.status ?? "completed",
    created_by: null,
    created_at: "2026-10-27T12:00:00.000Z",
    expires_at: "2026-11-26T12:00:00.000Z",
    pinned: false,
    inputs: { brand_name: "acme.test", brand_url: null, target_url: "https://acme.test/", query_text: null, prompt_texts: null, engine_keys: [], locale: "en-US" },
    headline: { sov_estimate: null, citation_count: null, sentiment_label: null, brand_present: null, aux_score: null, entities_found: null, pages_scanned: 1, items_kept: null },
    engines_succeeded: [],
    engines_failed: [],
    credits_charged: over.credits ?? 10,
    duration_ms: 9000,
    cache_layer: "live",
    error_code: null,
    diff_base_run_id: null,
    diff_compare_run_id: null,
    converted_project_id: over.converted ?? null,
    converted_at: null,
    presentation: { not_tracked: true, not_tracked_note: NOTE, did_not_check: DNC, estimated_fields: [] },
    expired: null,
    result: res,
    conversion: { state: "available", reason: null, credits: 0, prefill: { project_name: null, root_url: "https://acme.test/", prompts: [], competitors: [] } },
  } as unknown as ApiToolRunDetail);
}
const accepted = (over: Record<string, unknown> = {}) =>
  ok({ tool_run_id: RUN_ID, mode: "full", status: "running", cached: false, credits_charged: 10, pages_requested: 25, scope: "public_surface", domain_verified: false, poll: `/v1/tools/runs/${RUN_ID}`, ...over });
const refused = (status: number, code: string, message: string, details?: Record<string, unknown>) => ({ ok: false, status, error: { code, message, details, request_id: "r" }, wallet: null });

beforeEach(() => {
  useShell.mockReturnValue(shell());
  t.estimateAuxAudit.mockResolvedValue(ok(estimate()));
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const setUrl = (v = "https://acme.test") => fireEvent.change(screen.getByLabelText("URL"), { target: { value: v } });

describe("STORY-082 client: the controls", () => {
  it("STORY-082 scenario 1 (FR-TL-03a, FR-TL-03g): site files is a control that states 'free', sends the URL with a confirmed figure of 0, and is enabled when the full audit is gated off the plan", async () => {
    t.estimateAuxAudit.mockResolvedValue(refused(403, "feature_not_in_plan", "AUX audits are not included in this plan", { key: "aux.scheduled_audits", min_plan: "starter" }));
    t.auditSite.mockResolvedValue(accepted({ mode: "site_files", credits_charged: 0, pages_requested: null }));
    t.getToolRun.mockResolvedValue(ok(stored({ credits: 0, result: result({ mode: "site_files", audit: null }) })));
    mount(<AuxAuditTool pollMs={5} />);
    setUrl();
    const free = screen.getByRole("button", { name: /Site files only — free/ });
    expect(free).toBeEnabled();
    fireEvent.click(free);
    await waitFor(() => expect(t.auditSite).toHaveBeenCalledTimes(1));
    expect(t.auditSite.mock.calls[0]!.slice(0, 3)).toEqual(["site_files", "https://acme.test", 0]);
  });

  it("STORY-082 AC (entitlement gate): a plan without the full audit gets a DISABLED full-audit control that names the reason and the plan that unlocks it - not hidden, not a generic error after the click", async () => {
    t.estimateAuxAudit.mockResolvedValue(refused(403, "feature_not_in_plan", "AUX audits are not included in this plan", { key: "aux.scheduled_audits", min_plan: "starter" }));
    mount(<AuxAuditTool pollMs={5} />);
    setUrl();
    const full = await screen.findByRole("button", { name: /Full audit/ });
    await waitFor(() => expect(full).toBeDisabled());
    const why = screen.getByText(/needs the Starter plan or above/i);
    expect(full.getAttribute("aria-describedby")).toBe(why.id);
    expect(screen.getByText(/site files stay free on every plan/i)).toBeTruthy();
    expect(t.auditSite).not.toHaveBeenCalled();
  });

  it("STORY-082 scenario 5 (FR-TL-03c): the full-audit control carries the estimate's figure and names the band, with site files stated as included and patches as free", async () => {
    mount(<AuxAuditTool pollMs={5} />);
    setUrl();
    const full = await screen.findByRole("button", { name: /Full audit — 10 credits/ });
    expect(full.textContent).toContain("up to 25 pages");
    expect(screen.getByText(METRIC_COPY.aux_tool_site_files_included)).toBeTruthy();
    expect(screen.getByText(METRIC_COPY.aux_tool_patches_free)).toBeTruthy();
    expect(t.estimateAuxAudit).toHaveBeenCalledWith(null);
  });

  it("STORY-082 scenario 7 (FR-TL-03d): changing the requested page count re-asks the estimate and the control shows the recomputed band and price; the run sends exactly that figure and page count", async () => {
    t.estimateAuxAudit.mockImplementation(async (pages: number | null) =>
      ok(pages === 30 ? estimate({ pages: 30, page_cap: 50, credits: 15, band: { label: "30 pages (25 included, +1 credit per extra page)", first_band_pages: 25, beyond_first_band: true, extra_pages: 5 } }) : estimate({ page_cap: 50 })),
    );
    t.auditSite.mockResolvedValue(accepted({ credits_charged: 15, pages_requested: 30 }));
    t.getToolRun.mockResolvedValue(ok(stored({ status: "running", result: null })));
    mount(<AuxAuditTool pollMs={5} />);
    setUrl();
    await screen.findByRole("button", { name: /Full audit — 10 credits/ });
    fireEvent.change(screen.getByLabelText(/Pages to audit/), { target: { value: "30" } });
    const full = await screen.findByRole("button", { name: /Full audit — 15 credits/ });
    expect(full.textContent).toContain("30 pages (25 included, +1 credit per extra page)");
    expect(t.estimateAuxAudit).toHaveBeenLastCalledWith(30);
    fireEvent.click(full);
    await waitFor(() => expect(t.auditSite).toHaveBeenCalledTimes(1));
    expect(t.auditSite.mock.calls[0]!.slice(0, 4)).toEqual(["full", "https://acme.test", 15, 30]);
  });

  it("STORY-082 scenario 9 (FR-TL-03h): the screen states that verification changes scope and never price, before any run", async () => {
    mount(<AuxAuditTool pollMs={5} />);
    expect(screen.getByText(METRIC_COPY.aux_tool_verification_scope)).toBeTruthy();
  });

  it("STORY-082 (NFR-API-02): a retry of the same submit reuses its Idempotency-Key", async () => {
    t.auditSite.mockResolvedValueOnce(refused(500, "internal_error", "try again")).mockResolvedValue(accepted());
    t.getToolRun.mockResolvedValue(ok(stored()));
    mount(<AuxAuditTool pollMs={5} />);
    setUrl();
    fireEvent.click(await screen.findByRole("button", { name: /Full audit — 10 credits/ }));
    await screen.findByText("try again");
    fireEvent.click(screen.getByRole("button", { name: /Full audit — 10 credits/ }));
    await waitFor(() => expect(t.auditSite).toHaveBeenCalledTimes(2));
    expect(t.auditSite.mock.calls[1]![4]).toBe(t.auditSite.mock.calls[0]![4]);
    expect(typeof t.auditSite.mock.calls[0]![4]).toBe("string");
  });
});

describe("STORY-082 client: refusals and the rate-limit state", () => {
  it("STORY-082 scenario 12 (FR-TL-03l): an internal address refused by the forgery guard (unsafe_target) is shown as the refusal; nothing is polled", async () => {
    t.auditSite.mockResolvedValue(refused(422, "unsafe_target", "this URL cannot be fetched", { reason: "private_address" }));
    mount(<AuxAuditTool pollMs={5} />);
    setUrl("http://169.254.169.254/");
    fireEvent.click(screen.getByRole("button", { name: /Site files only — free/ }));
    await screen.findByText(/this URL cannot be fetched/);
    expect(t.getToolRun).not.toHaveBeenCalled();
  });

  it("STORY-082 (rate class tool_site_files): a rate-limited site-files check says it is rate-limited, when to retry, and that nothing was fetched or charged; the full audit is stated to have its own limit", async () => {
    t.auditSite.mockResolvedValue(refused(429, "rate_limited", "too many requests; retry after the interval given", { retry_after_ms: 11 * 60_000 - 5_000 }));
    mount(<AuxAuditTool pollMs={5} />);
    setUrl();
    fireEvent.click(screen.getByRole("button", { name: /Site files only — free/ }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Site-file checks are rate-limited/);
    expect(alert.textContent).toMatch(/Try again in about 11 minutes/);
    expect(alert.textContent).toMatch(/Nothing was fetched and nothing was charged/);
    expect(alert.textContent).toMatch(/full audit has its own limit/i);
    expect(t.getToolRun).not.toHaveBeenCalled();
  });

  it("STORY-082 (rate limit, honest): a rate-limit answer with no retry interval does not invent one", async () => {
    t.auditSite.mockResolvedValue(refused(429, "rate_limited", "too many requests"));
    mount(<AuxAuditTool pollMs={5} />);
    setUrl();
    fireEvent.click(screen.getByRole("button", { name: /Site files only — free/ }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/did not say when/i);
    expect(alert.textContent).not.toMatch(/about \d+ minute/);
  });

  it("STORY-082 (rate limit on the full audit): a rate-limited full audit is not described as a site-files limit, and states nothing was charged", async () => {
    t.auditSite.mockResolvedValue(refused(429, "rate_limited", "too many requests", { retry_after_ms: 60_000 }));
    mount(<AuxAuditTool pollMs={5} />);
    setUrl();
    fireEvent.click(await screen.findByRole("button", { name: /Full audit — 10 credits/ }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Full audits are rate-limited/);
    expect(alert.textContent).not.toMatch(/Site-file checks/);
    expect(alert.textContent).toMatch(/nothing was charged/i);
  });

  it("STORY-082 AC (price guard): a price_changed refusal re-reads the estimate and asks again; no charge was made", async () => {
    t.auditSite.mockResolvedValue(refused(409, "price_changed", "the confirmed price does not match", { shown: 10, recomputed: 11 }));
    mount(<AuxAuditTool pollMs={5} />);
    setUrl();
    fireEvent.click(await screen.findByRole("button", { name: /Full audit — 10 credits/ }));
    await waitFor(() => expect(t.estimateAuxAudit.mock.calls.length).toBeGreaterThanOrEqual(2));
    expect((await screen.findByRole("alert")).textContent).toMatch(/price changed/i);
  });
});

describe("STORY-082 client: the accepted run", () => {
  it("STORY-082 scenario 2 (FR-TL-03a): a site-files answer served from the per-host cache says so - no fetch, no charge - and still shows the result", async () => {
    t.auditSite.mockResolvedValue(accepted({ mode: "site_files", status: "completed", cached: true, credits_charged: 0, pages_requested: null }));
    t.getToolRun.mockResolvedValue(ok(stored({ credits: 0, result: result({ mode: "site_files", audit: null }) })));
    mount(<AuxAuditTool pollMs={5} />);
    setUrl();
    fireEvent.click(screen.getByRole("button", { name: /Site files only — free/ }));
    await screen.findByText(/Served from the per-host cache — no fetch was made and nothing was charged/);
    await screen.findByText(SUMMARY);
  });

  it("STORY-082 scenario 4 (FR-TL-03b): a running full audit shows a skeleton with the charge stated, then the polled result", async () => {
    t.auditSite.mockResolvedValue(accepted());
    t.getToolRun.mockResolvedValueOnce(ok(stored({ status: "running", result: null }))).mockResolvedValue(ok(stored()));
    mount(<AuxAuditTool pollMs={5} />);
    setUrl();
    fireEvent.click(await screen.findByRole("button", { name: /Full audit — 10 credits/ }));
    await screen.findByText(/Auditing acme\.test/);
    expect(screen.getByText(/Charged 10 credits/)).toBeTruthy();
    await screen.findByText(/Fetched 1 of 1 page raw and 1 rendered/);
    expect(t.getToolRun).toHaveBeenCalledWith(RUN_ID);
  });
});

describe("STORY-082 client: the result", () => {
  it("STORY-082 scenario 3 (FR-TL-03b): site-files output is framed as what each AI agent may do, with a glyph plus a word per agent and the file's meaning, not a file dump", () => {
    mount(<RunResult run={stored({ credits: 0, result: result({ mode: "site_files", audit: null }) })} tz="UTC" />);
    expect(screen.getByText(SUMMARY)).toBeTruthy();
    const gpt = screen.getByText("GPTBot").closest("li")!;
    expect(gpt.textContent).toContain("blocked");
    expect(gpt.textContent).toContain("ChatGPT cannot cite you");
    expect(gpt.querySelector("svg")).not.toBeNull();
    const perplexity = screen.getByText("PerplexityBot").closest("li")!;
    expect(perplexity.textContent).toContain("unknown");
    expect(perplexity.textContent).not.toMatch(/allowed/);
    expect(screen.getByText(/engines fall back to your sitemap/)).toBeTruthy();
    expect(screen.getByText(/The sitemap could not be fetched/)).toBeTruthy();
    expect(screen.queryByText(/User-agent:/)).toBeNull();
    expect(screen.getByText(/Checked/)).toBeTruthy();
    expect(screen.queryByText(/Fetched .* raw/)).toBeNull();
  });

  it("STORY-082 scenario 3 (FR-TL-03): a site-files result shows the not-tracked chip and the did-not-check line", () => {
    mount(<RunResult run={stored({ credits: 0, result: result({ mode: "site_files", audit: null }) })} tz="UTC" />);
    expect(screen.getByText("not tracked")).toBeTruthy();
    expect(screen.getByText(DNC)).toBeTruthy();
    expect(screen.getByText(/Free — 0 credits charged/)).toBeTruthy();
  });

  it("STORY-082 scenario 4 (FR-TL-03b): a full audit shows raw and rendered fetch counts, the score, the findings and the patches", () => {
    mount(<RunResult run={stored()} tz="UTC" />);
    expect(screen.getByText(/Fetched 1 of 1 page raw and 1 rendered/)).toBeTruthy();
    expect(screen.getByText("61")).toBeTruthy();
    expect(screen.getAllByRole("listitem").filter((li) => li.getAttribute("data-finding") !== null)).toHaveLength(2);
    expect(screen.getByText(/User-agent: GPTBot/)).toBeTruthy();
  });

  it("STORY-082 scenario 5 (FR-TL-03c): the charge is stated per page band, with site files included rather than billed separately", () => {
    mount(<RunResult run={stored()} tz="UTC" />);
    expect(screen.getByText(/Charged 10 credits — up to 25 pages; site files included, not billed separately/)).toBeTruthy();
  });

  it("STORY-082 scenario 6 (FR-TL-03e): every patch is marked included at 0 credits", () => {
    mount(<RunResult run={stored()} tz="UTC" />);
    const card = screen.getByText("ChatGPT cannot read your site, so it cannot cite you.").closest("[data-finding]") as HTMLElement;
    expect(within(card).getByText(/Patch included — 0 credits/)).toBeTruthy();
    expect(screen.getByText(/1 copy-ready patch included/)).toBeTruthy();
  });

  it("STORY-082 scenario 8 (FR-TL-03f): each finding leads with its AI consequence, then the title and rule code; a finding whose consequence is null falls back to the title", () => {
    mount(<RunResult run={stored({ result: result({ audit: audit({ findings: [finding(), finding({ rule_code: "AUX-R-003", title: "Sitemap missing", consequence: null, patch: null })] }) }) })} tz="UTC" />);
    const first = screen.getAllByText("ChatGPT cannot read your site, so it cannot cite you.")[0]!;
    const card = first.closest("[data-finding]") as HTMLElement;
    expect(card.textContent!.indexOf("ChatGPT cannot read")).toBeLessThan(card.textContent!.indexOf("AUX-R-001"));
    const second = screen.getByText("Sitemap missing", { selector: "[data-consequence]" });
    expect(second).toBeTruthy();
  });

  it("STORY-082 scenario 9 (FR-TL-03h/i): an unverified domain names every excluded rule with its weight and states the total excluded weight", () => {
    mount(<RunResult run={stored()} tz="UTC" />);
    const box = screen.getByRole("region", { name: "Rules not run" });
    expect(box.textContent).toContain("AUX-R-028");
    expect(box.textContent).toContain("Interaction-gated content");
    expect(box.textContent).toContain("4.5 points");
    expect(box.textContent).toContain("AUX-R-031");
    expect(box.textContent).toMatch(/7\.5 of the 100 points/);
    expect(box.textContent).toMatch(/Verifying the domain later unlocks these at no extra charge/);
  });

  it("STORY-082 scenario 10 (FR-TL-03j): an unverified domain's score is labelled partial with text and a glyph, and is never shown as a plain score", () => {
    mount(<RunResult run={stored()} tz="UTC" />);
    const label = screen.getByText("Partial score — public surface only");
    expect(label).toBeTruthy();
    expect(screen.getByText("partial score")).toBeTruthy();
    expect(screen.getByText("61").closest("p")!.textContent).toMatch(/61\s*\/ 100/);
    expect(screen.getByText(/only the URL you gave and the site files were audited/)).toBeTruthy();
  });

  it("STORY-082 scenario 10 (absence is not zero): a score with no judged page renders a dash and says nothing was measured, never 0", () => {
    mount(<RunResult run={stored({ result: result({ audit: audit({ score: { value: null, partial: true, label: "Partial score — public surface only", excluded_weight_points: 7.5, unmeasured_categories: ["crawler_access"], capped: false }, findings: [], findings_total: 0, patches_included: 0 }) }) })} tz="UTC" />);
    expect(screen.getByLabelText("AUX score").textContent).toMatch(/—/);
    expect(screen.getByLabelText("AUX score").textContent).not.toMatch(/\b0\b/);
    expect(screen.getByText(/No page was judged/)).toBeTruthy();
  });

  it("STORY-082 scenario 11 (FR-TL-03k): a verified domain's audit shows no partial banner and no excluded-rules list; the price shown is the same band", () => {
    mount(<RunResult run={stored({ result: result({ domain_verified: true, scope: "key_pages", audit: audit({ score: { value: 74, partial: false, label: "AUX score", excluded_weight_points: 0, unmeasured_categories: [], capped: false }, excluded_rules: [], scope_note: null }) }) })} tz="UTC" />);
    expect(screen.queryByText("partial score")).toBeNull();
    expect(screen.queryByRole("region", { name: "Rules not run" })).toBeNull();
    expect(screen.getByText(/Charged 10 credits — up to 25 pages/)).toBeTruthy();
    expect(screen.getByText(/domain verified/)).toBeTruthy();
  });

  it("STORY-082 scenario 13 (FR-TL-03m): a full audit that reached no page is refunded in full, and says so; a failed run whose mode the stored run does not carry claims no refund it cannot vouch for", () => {
    const failed = stored({ status: "failed", credits: 0, result: null });
    const { unmount } = mount(<RunResult run={{ ...failed, result: { tool_key: "aux_audit", mode: "full" } as never }} tz="UTC" />);
    expect(screen.getByText("This run did not complete")).toBeTruthy();
    expect(screen.getByText(/Refunded in full/)).toBeTruthy();
    unmount();
    mount(<RunResult run={failed} tz="UTC" />);
    expect(screen.getByText("This run did not complete")).toBeTruthy();
    expect(screen.queryByText(/Refunded in full/)).toBeNull();
  });

  it("STORY-082 scenario 14 (FR-TL-03m): a partial audit is charged in full and names every page it could not reach, with the reason", () => {
    const pages = { requested: 3, raw_fetched: 2, rendered_fetched: 2, judged: 2, unreachable: [{ url: "https://acme.test/old", failures: [{ stage: "raw", reason: "timeout", http_status: null }, { stage: "rendered", reason: "http_error", http_status: 503 }] }] };
    mount(<RunResult run={stored({ status: "partial", result: result({ audit: audit({ pages }) }) })} tz="UTC" />);
    const box = screen.getByRole("alert");
    expect(box.textContent).toMatch(/Charged 10 credits in full — a partial audit is not refunded/);
    expect(box.textContent).toContain("https://acme.test/old");
    expect(box.textContent).toContain("timeout");
    expect(box.textContent).toContain("503");
    expect(screen.getByText(/Fetched 2 of 3 pages raw and 2 rendered/)).toBeTruthy();
    expect(screen.getByText("partial")).toBeTruthy();
  });

  it("STORY-095 AC23 (scenario 22, FR-TL-03h): raw versus rendered is a labelled figure, not a verdict alone: both counts, and the difference in plain words", () => {
    const pages = { requested: 5, raw_fetched: 3, rendered_fetched: 5, judged: 5, unreachable: [] };
    mount(<RunResult run={stored({ result: result({ audit: audit({ pages }) }) })} tz="UTC" />);
    const fig = screen.getByRole("group", { name: "Raw versus rendered fetch" });
    expect(within(fig).getByText("Raw fetch").nextElementSibling!.textContent).toBe("3 of 5 pages");
    expect(within(fig).getByText("Rendered fetch").nextElementSibling!.textContent).toBe("5 of 5 pages");
    expect(within(fig).getByText("Difference").nextElementSibling!.textContent).toMatch(/^\+2 pages/);
    expect(fig.textContent).toMatch(/Rendering reached 2 more pages than the raw fetch/);
  });

  it("STORY-095 AC23 (control): equal counts read as no difference, and rendering reaching FEWER pages is said, not hidden or shown as a gain", () => {
    mount(<RunResult run={stored({ result: result({ audit: audit({ pages: { requested: 2, raw_fetched: 2, rendered_fetched: 2, judged: 2, unreachable: [] } }) }) })} tz="UTC" />);
    expect(screen.getByRole("group", { name: "Raw versus rendered fetch" }).textContent).toMatch(/Rendering reached the same pages as the raw fetch/);
    cleanup();
    mount(<RunResult run={stored({ result: result({ audit: audit({ pages: { requested: 4, raw_fetched: 4, rendered_fetched: 3, judged: 3, unreachable: [] } }) }) })} tz="UTC" />);
    const fig = screen.getByRole("group", { name: "Raw versus rendered fetch" });
    expect(fig.textContent).toMatch(/Rendering reached 1 fewer page than the raw fetch/);
    expect(within(fig).getByText("Difference").nextElementSibling!.textContent).toMatch(/^−1 page/);
  });

  it("STORY-082 (stored result is size-limited): findings left out are counted, never silent", () => {
    mount(<RunResult run={stored({ result: result({ audit: audit({ findings_total: 9, findings_omitted: 7 }) }) })} tz="UTC" />);
    expect(screen.getByText(/7 more findings are not shown here/)).toBeTruthy();
    expect(screen.getByText(/2 of 9 findings/)).toBeTruthy();
  });

  it("STORY-082 scenario 15 (FR-TL-03n): a full result shows the not-tracked chip and the did-not-check line", () => {
    mount(<RunResult run={stored()} tz="UTC" />);
    expect(screen.getByText("not tracked")).toBeTruthy();
    expect(screen.getByText(DNC)).toBeTruthy();
  });

  it("STORY-082 AC (FR-TL-03o): converting seeds a project with the audited domain, from the server's own prefill, 0 credits", async () => {
    mount(<RunResult run={stored()} tz="UTC" />);
    fireEvent.click(screen.getByRole("button", { name: /Convert into a tracking project/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByDisplayValue("https://acme.test/")).toBeTruthy();
    expect(t.convertRun).not.toHaveBeenCalled();
  });
});
