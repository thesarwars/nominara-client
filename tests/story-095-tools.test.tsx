import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuxAuditTool } from "@/components/tools/AuxAuditTool";
import { CompareRuns } from "@/components/tools/CompareRuns";
import { CompetitorFinder } from "@/components/tools/CompetitorFinder";
import { PromptResearch } from "@/components/tools/PromptResearch";
import { SchemaBuilder } from "@/components/tools/SchemaBuilder";
import type { ToolResult, ToolRunDetail } from "@/lib/api/pending";
import { mount, ok, shell } from "./helpers/story-095";

// STORY-095 scenarios 13-27: Prompt Research, Competitor Finder, AUX Audit, Schema Builder and Compare Runs. Their routes are not in
// the generated client yet (see the report), so the wrappers are mocked at lib/api/tools with the view types the app declares locally.
const useShell = vi.fn();
const t = {
  discoverPrompts: vi.fn(),
  keepPrompts: vi.fn(),
  startPromptResearch: vi.fn(),
  estimatePromptResearch: vi.fn(),
  getToolRun: vi.fn(),
  findCompetitors: vi.fn(),
  auditSite: vi.fn(),
  checkSchemaUrl: vi.fn(),
  compareRuns: vi.fn(),
  listToolRuns: vi.fn(),
};
vi.mock("@/components/shell/useShell", () => ({ useShell: () => useShell() }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), useWorkspaceTimezone: () => "UTC", useWalletSink: () => undefined }));
vi.mock("@/lib/api/tools", () => ({
  discoverPrompts: (...a: unknown[]) => t.discoverPrompts(...a),
  keepPrompts: (...a: unknown[]) => t.keepPrompts(...a),
  startPromptResearch: (...a: unknown[]) => t.startPromptResearch(...a),
  estimatePromptResearch: (...a: unknown[]) => t.estimatePromptResearch(...a),
  getToolRun: (...a: unknown[]) => t.getToolRun(...a),
  findCompetitors: (...a: unknown[]) => t.findCompetitors(...a),
  auditSite: (...a: unknown[]) => t.auditSite(...a),
  checkSchemaUrl: (...a: unknown[]) => t.checkSchemaUrl(...a),
  compareRuns: (...a: unknown[]) => t.compareRuns(...a),
  listToolRuns: (...a: unknown[]) => t.listToolRuns(...a),
  convertRun: vi.fn(),
}));
vi.mock("@/lib/tools/sse", () => ({ streamTool: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/feedback/toast", () => ({ useToasts: (sel: (s: { push: () => void }) => unknown) => sel({ push: vi.fn() }) }));

const base = { tool_run_id: "r-1", status: "completed" as const, credits_charged: 0, created_at: "2026-10-27T12:00:00.000Z", pinned: false, brand: null, engines: [], expires_at: "2026-11-26T12:00:00.000Z", converted_project_id: null };
const prefill = { project_name: "Acme", root_url: "https://acme.test", prompts: [], competitors: [] };
const detail = (title: string, tool_key: string, result: unknown, notes: string[] = []): ToolRunDetail => ({ ...base, title, tool_key, notes, result: result as ToolResult });

beforeEach(() => useShell.mockReturnValue(shell({ projects: { data: [{ slug: "acme", name: "Acme" }] } })));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

// Scenarios 13-17 and 19 (discover/keep arithmetic, the estimate, the cap, brand-agnostic output, the also-mentioned group, conversion without a
// second charge) moved to tests/story-080-prompt-research.test.tsx when the screen went onto the served contract (STORY-080): the old fixtures
// (candidate ids, a stored discover run, `also_once`) no longer exist on the wire, and each assertion is carried over there against the new shape.
describe("STORY-095 Prompt Research", () => {
  it("STORY-095 scenario 18 (FR-TL-01g): a tool links to the project's deep scan; the project's own refresh controls never link to a tool", async () => {
    t.discoverPrompts.mockResolvedValue(ok({ candidates: [{ text: "Prompt 0?", archetype: "scale_fit", priority: false }], requested: 15, generated: 1, credits_charged: 0, keep: { credits_per_prompt: 1, unavailable_reason: null, max_per_save: 15 }, not_tracked: true, did_not_check: "x" }));
    t.estimatePromptResearch.mockResolvedValue(ok({ mode: "run", prompt_count: 0, max_prompts: 10, within_cap: true, engines: [], unit: "answer", credits_per_unit: 5, units: 0, total_credits: 0, wallet: { available: 34, available_after: 34, shortfall: 0 }, not_tracked: true, not_tracked_note: "x" }));
    mount(<PromptResearch />);
    fireEvent.change(screen.getByLabelText(/Brand or topic/), { target: { value: "crm" } });
    fireEvent.click(screen.getByRole("button", { name: /Discover 15 prompts — free/ }));
    await screen.findByText("Prompt 0?");
    expect(screen.getByRole("link", { name: "Acme" }).getAttribute("href")).toBe("/p/acme/overview");
    expect(screen.getByText(/not scored into any project/)).toBeTruthy();
    const roots = ["components/overview", "components/cost"];
    const offenders = roots.flatMap((d) =>
      readdirSync(join(process.cwd(), d), { recursive: true })
        .map(String)
        .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f))
        .filter((f) => /["'`]\/tools\b|ToolsStrip|from "@\/components\/tools/.test(readFileSync(join(process.cwd(), d, f), "utf8")))
        .map((f) => `${d}/${f}`),
    );
    expect(offenders).toEqual([]);
  });
});

describe("STORY-095 the other four surfaces", () => {
  it("STORY-095 scenario 20 (FR-TL-02a-d): Competitor Finder rows each carry the evidencing excerpt and source domain, and the result states its scope", async () => {
    t.findCompetitors.mockResolvedValue(ok(detail("Competitor Finder — acme.test", "competitor_finder", { tool_key: "competitor_finder", url: "https://acme.test", category: "CRM", query: "best crm", engine: "gemini", captured_at: "2026-10-27T12:00:00.000Z", entities: [{ label: "HubSpot", rank: 1, domain: "g2.com", excerpt: "**HubSpot** leads the category." }, { label: "Zoho", rank: 2, domain: "capterra.com", excerpt: "**Zoho** is a budget pick." }], prefill }, ["One engine, one category query, one moment: names the capture did not produce are not listed."])));
    mount(<CompetitorFinder />);
    fireEvent.change(screen.getByLabelText(/Your site/), { target: { value: "https://acme.test" } });
    fireEvent.click(screen.getByRole("button", { name: /Find competitors/ }));
    await screen.findByText(/evidenced by g2\.com/);
    for (const [name, domain, excerpt] of [["HubSpot", "g2.com", "leads the category"], ["Zoho", "capterra.com", "budget pick"]] as const) {
      const row = screen.getAllByRole("listitem").find((li) => li.textContent!.includes(`${name} `) || li.textContent!.includes(`${name}·`))!;
      expect(row.textContent).toContain(`evidenced by ${domain}`);
      expect(row.textContent).toContain(excerpt);
    }
    expect(screen.getByText(/One engine, one category query, one moment/)).toBeTruthy();
  });

  const files = (blockedLine: string | null) => [{ file: "robots.txt", status: 200, verdicts: [{ agent: "GPTBot", verdict: blockedLine ? "blocked" : "allowed", line: blockedLine }], note: null }];
  const audit = (over: Record<string, unknown>) => detail("AUX Audit — acme.test", "aux_audit", { tool_key: "aux_audit", mode: "site_files", domain: "acme.test", url: "https://acme.test/", verified: false, cached: false, site_files: files("Disallow: /"), score: null, findings: [], excluded_rules: [], raw_vs_rendered: null, pages: 0, prefill, ...over });

  it("STORY-095 scenario 21 (FR-TL-03a/b): site-files mode shows per-agent verdicts with the matching line, and a repeat is free from cache", async () => {
    t.auditSite.mockResolvedValueOnce(ok(audit({}))).mockResolvedValueOnce(ok(audit({ cached: true })));
    mount(<AuxAuditTool />);
    fireEvent.change(screen.getByLabelText("URL"), { target: { value: "https://acme.test" } });
    const free = screen.getByRole("button", { name: /Site files only — free/ });
    fireEvent.click(free);
    const verdict = (await screen.findByText("GPTBot")).closest("li")!;
    expect(verdict.textContent).toContain("blocked");
    expect(verdict.textContent).toContain("Disallow: /");
    fireEvent.click(free);
    await screen.findByText(/served from the 24-hour cache/);
    expect(t.auditSite.mock.calls.map((c) => [c[0], c[2]])).toEqual([["site_files", 0], ["site_files", 0]]);
  });

  it("STORY-095 scenario 22 (FR-TL-03c-f): a full audit on an unverified domain is priced per band with site files included, names every excluded rule, and labels raw-versus-rendered as a figure", async () => {
    t.auditSite.mockResolvedValue(ok(audit({ mode: "full", pages: 1, score: { aux_score: 61, capped: false, categories: [] }, excluded_rules: [{ rule_code: "R07", title: "Rendered links" }, { rule_code: "R12", title: "Canonical chain" }], raw_vs_rendered: { raw_tokens: 612, rendered_tokens: 1037 } })));
    mount(<AuxAuditTool />);
    fireEvent.change(screen.getByLabelText("URL"), { target: { value: "https://acme.test" } });
    const full = screen.getByRole("button", { name: /Full audit/ });
    expect(full.textContent).toMatch(/10 credits/);
    expect(full.textContent).toMatch(/up to 25 pages/);
    expect(full.textContent).toMatch(/site files included/i);
    fireEvent.click(full);
    await screen.findByText(/Not run without verification/);
    const excluded = screen.getByText(/Not run without verification/).textContent!;
    expect(excluded).toContain("R07 Rendered links");
    expect(excluded).toContain("R12 Canonical chain");
    expect(screen.getByText(/Raw HTML 612 tokens · rendered 1,037 tokens/)).toBeTruthy();
    expect(screen.getByText(/visible only after JavaScript/).textContent).toMatch(/\d+(\.\d+)?%/);
  });

  it("STORY-095 scenario 23 (FR-TL-04a/b): a missing required field blocks copy; a missing recommended field does not", () => {
    mount(<SchemaBuilder />);
    const copy = screen.getByRole("button", { name: /Copy — free/ });
    expect(copy).toBeDisabled();
    expect(screen.getByText(/Required before copying: Name, Category/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Acme" } });
    fireEvent.change(screen.getByLabelText(/^Category/), { target: { value: "BusinessApplication" } });
    expect(copy).toBeEnabled();
    expect(screen.getByText(/Suggested:/)).toBeTruthy();
  });

  it("STORY-095 scenario 24 (FR-TL-04c): the contradiction check is unavailable on the paste path, with the reason stated", () => {
    mount(<SchemaBuilder />);
    fireEvent.click(screen.getByRole("tab", { name: "Check" }));
    const paste = screen.getByLabelText(/Paste JSON-LD/).closest("section")!;
    const contradiction = within(paste).getByRole("button", { name: /contradiction/i });
    expect(contradiction).toBeDisabled();
    expect(contradiction).toHaveAccessibleDescription(/compares .* with a page .* already fetched/i);
  });

  it("STORY-095 scenario 25 (FR-TL-04d): building and paste-checking make no network request and no API call", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    mount(<SchemaBuilder />);
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Acme" } });
    fireEvent.click(screen.getByRole("tab", { name: "Check" }));
    fireEvent.change(screen.getByLabelText(/Paste JSON-LD/), { target: { value: '{"@type":"Organization","name":"Acme"}' } });
    fireEvent.click(screen.getAllByRole("button", { name: /Check — free/ })[0]!);
    expect(screen.getByText(/Organization|problem|No structured-data/i)).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(t.checkSchemaUrl).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  const runRow = (id: string, at: string) => ({ ...base, tool_run_id: id, tool_key: "visibility_scan", title: `Visibility Scan — Acme · “best crm”`, created_at: at, credits_charged: 10, input_key: "same", brand: "Acme" });

  it("STORY-095 scenario 26 (FR-TL-05b): with no comparable pair, Compare Runs offers to run the second at its stated price", async () => {
    t.listToolRuns.mockResolvedValue(ok([runRow("a", "2026-10-20T12:00:00.000Z")]));
    mount(<CompareRuns />);
    const offer = await screen.findByRole("link", { name: /Run it again — 10 credits/ });
    expect(offer.getAttribute("href")).toBe("/tools/visibility-scan");
    expect(screen.queryByRole("button", { name: /Compare — free/ })).toBeNull();
  });

  it("STORY-095 scenario 27 (FR-TL-05c): an open comparison states both capture timestamps and when the older run expires", async () => {
    t.listToolRuns.mockResolvedValue(ok([runRow("a", "2026-10-20T12:00:00.000Z"), runRow("b", "2026-10-27T12:00:00.000Z")]));
    t.compareRuns.mockResolvedValue(ok({ tool_key: "visibility_scan", older: { tool_run_id: "a", created_at: "2026-10-20T12:00:00.000Z", expires_at: "2026-11-19T12:00:00.000Z" }, newer: { tool_run_id: "b", created_at: "2026-10-27T12:00:00.000Z", expires_at: "2026-11-26T12:00:00.000Z" }, scan: [], audit: null }));
    mount(<CompareRuns />);
    fireEvent.change(await screen.findByLabelText("First run"), { target: { value: "a" } });
    fireEvent.change(screen.getByLabelText(/Second run/), { target: { value: "b" } });
    fireEvent.click(screen.getByRole("button", { name: /Compare — free/ }));
    const header = await screen.findByText(/The older run is kept until/);
    expect(header.textContent).toMatch(/Oct 20, 12:00.*→.*Oct 27, 12:00/);
    expect(header.textContent).toMatch(/kept until Nov 19/);
    await waitFor(() => expect(t.compareRuns).toHaveBeenCalledWith("a", "b"));
  });
});
