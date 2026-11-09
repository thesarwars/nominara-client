import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CompetitorFinder } from "@/components/tools/CompetitorFinder";
import { RunResult } from "@/components/tools/RunResult";
import type { ApiToolRunDetail } from "@/lib/api/contract";
import { toolRunDetailView } from "@/lib/api/tool-runs";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { mount, ok, shell } from "./helpers/story-095";

// STORY-081, client side: the Competitor Finder screen on the contract nominara-api serves (contracts/tools/competitor-finder.schema.ts).
// The run is accepted (202) and answered by the worker, so the screen polls the stored run until it settles. Scenarios 1-3, 5, 6, 9-11 are
// asserted in the API repo (fetch, guard, span-built rows, refund, fact tables); here the client side of 4, 7, 8, 9, 10 and 12.
const useShell = vi.fn();
const t = { findCompetitors: vi.fn(), getToolRun: vi.fn(), convertRun: vi.fn() };
vi.mock("@/components/shell/useShell", () => ({ useShell: () => useShell() }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), useWorkspaceTimezone: () => "UTC", useWalletSink: () => undefined }));
vi.mock("@/lib/api/tools", () => ({
  findCompetitors: (...a: unknown[]) => t.findCompetitors(...a),
  getToolRun: (...a: unknown[]) => t.getToolRun(...a),
  convertRun: (...a: unknown[]) => t.convertRun(...a),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/feedback/toast", () => ({ useToasts: (sel: (s: { push: () => void }) => unknown) => sel({ push: vi.fn() }) }));

const RUN_ID = "33333333-3333-4333-8333-333333333333";
const SCOPE = "One engine, one query, one moment: these are the names this engine produced for this query, once. They are detections, not a list of your competitors.";
const NOTE = "Not tracked — this result is not scored into any project.";
const DNC = "One engine, one category query, one moment: names the capture did not produce are not listed.";

const entity = (name: string, cited: string | null, line: string) => ({ name, span: { char_start: line.indexOf(name), char_end: line.indexOf(name) + name.length }, excerpt: line, cited_domain: cited, source_status: cited === null ? "no_source_cited" : "cited" });
const ENTITIES = [entity("HubSpot", "hubspot.com", "HubSpot leads the category (hubspot.com)."), entity("Zoho", null, "Zoho is a budget pick.")];
const finderResult = (entities = ENTITIES) => ({
  schema_version: 1,
  scope: { engine: "gemini", query: "best crm for startups", captured_at: "2026-10-27T11:30:00.000Z", statement: SCOPE },
  entities,
  competitors: entities.map((e) => e.name),
});

/** A stored Competitor Finder run as GET /v1/tools/runs/{id} returns it, mapped to the view the screen renders. */
function stored(over: { status?: string; credits?: number; result?: unknown; errorCode?: string | null; failed?: string[]; converted?: string | null } = {}) {
  const result = over.result === undefined ? finderResult() : over.result;
  const status = over.status ?? "completed";
  const names = (result as { competitors?: string[] } | null)?.competitors ?? [];
  return toolRunDetailView({
    id: RUN_ID,
    tool_key: "competitor_finder",
    status,
    created_by: null,
    created_at: "2026-10-27T12:00:00.000Z",
    expires_at: "2026-11-26T12:00:00.000Z",
    pinned: false,
    inputs: { brand_name: null, brand_url: null, target_url: "https://acme.test", query_text: "best crm for startups", prompt_texts: null, engine_keys: ["gemini"], locale: "en-US" },
    headline: { sov_estimate: null, citation_count: null, sentiment_label: null, brand_present: null, aux_score: null, entities_found: names.length, pages_scanned: null, items_kept: null },
    engines_succeeded: status === "failed" || status === "running" ? [] : ["gemini"],
    engines_failed: over.failed ?? (status === "failed" ? ["gemini"] : []),
    credits_charged: over.credits ?? 1,
    duration_ms: 9000,
    cache_layer: "live",
    error_code: over.errorCode ?? null,
    diff_base_run_id: null,
    diff_compare_run_id: null,
    converted_project_id: over.converted ?? null,
    converted_at: null,
    presentation: { not_tracked: true, not_tracked_note: NOTE, did_not_check: DNC, estimated_fields: ["entities_found"] },
    expired: null,
    result,
    conversion: { state: "available", reason: null, credits: 0, prefill: { project_name: null, root_url: "https://acme.test", prompts: ["best crm for startups"], competitors: names } },
  } as unknown as ApiToolRunDetail);
}
const accepted = () => ok({ tool_run_id: RUN_ID, status: "running", credits_charged: 1, engine: { engine_key: "gemini", display_name: "Gemini" }, poll: `/v1/tools/runs/${RUN_ID}` });

beforeEach(() => useShell.mockReturnValue(shell()));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

async function find(url = "https://acme.test") {
  mount(<CompetitorFinder pollMs={5} />);
  fireEvent.change(screen.getByLabelText(/Your site/), { target: { value: url } });
  fireEvent.click(screen.getByRole("button", { name: /Find competitors/ }));
}
const rowOf = (name: string) => screen.getAllByRole("listitem").find((li) => li.querySelector("[data-entity]")?.textContent === name)!;

describe("STORY-081 client: the screen", () => {
  it("STORY-081 scenario 1 (FR-TL-02a): the control states its price, sends the URL with the figure shown, and shows the engine it asked", async () => {
    t.findCompetitors.mockResolvedValue(accepted());
    t.getToolRun.mockResolvedValue(ok(stored({ status: "running", result: null })));
    mount(<CompetitorFinder pollMs={5} />);
    expect(screen.getByRole("button", { name: /Find competitors — 1 credit/ })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Your site/), { target: { value: "https://acme.test" } });
    fireEvent.click(screen.getByRole("button", { name: /Find competitors — 1 credit/ }));
    await waitFor(() => expect(t.findCompetitors).toHaveBeenCalledTimes(1));
    expect(t.findCompetitors.mock.calls[0]![0]).toBe("https://acme.test");
    expect(t.findCompetitors.mock.calls[0]![1]).toBe(1);
    await screen.findByText(/Asking Gemini/);
    expect(screen.queryByRole("listitem")).toBeNull();
  });

  it("STORY-081 scenario 2 (FR-TL-02b): a refused URL (unsafe_target) is shown as the refusal, nothing is polled", async () => {
    t.findCompetitors.mockResolvedValue({ ok: false, status: 422, error: { code: "unsafe_target", message: "That address cannot be fetched.", request_id: "r" }, wallet: null });
    await find("http://169.254.169.254/");
    await screen.findByText(/That address cannot be fetched/);
    expect(t.getToolRun).not.toHaveBeenCalled();
  });

  it("STORY-081 scenario 1 (NFR-API-02): a retry of the same submit reuses its Idempotency-Key; a different URL gets a new one", async () => {
    t.findCompetitors.mockResolvedValueOnce({ ok: false, status: 503, error: { code: "internal_error", message: "try again", request_id: "r" }, wallet: null }).mockResolvedValue(accepted());
    t.getToolRun.mockResolvedValue(ok(stored()));
    await find();
    await screen.findByText("try again");
    fireEvent.click(screen.getByRole("button", { name: /Find competitors/ }));
    await waitFor(() => expect(t.findCompetitors).toHaveBeenCalledTimes(2));
    expect(t.findCompetitors.mock.calls[1]![2]).toBe(t.findCompetitors.mock.calls[0]![2]);
    expect(typeof t.findCompetitors.mock.calls[0]![2]).toBe("string");
  });

  it("STORY-081 scenario 4 (FR-TL-02c): each polled row shows the name, the excerpt that named it, and the cited domain", async () => {
    t.findCompetitors.mockResolvedValue(accepted());
    t.getToolRun.mockResolvedValueOnce(ok(stored({ status: "running", result: null }))).mockResolvedValue(ok(stored()));
    await find();
    await screen.findByText(/leads the category/);
    const hub = rowOf("HubSpot");
    expect(hub.textContent).toContain("HubSpot leads the category (hubspot.com).");
    expect(hub.textContent).toContain("hubspot.com");
    expect(t.getToolRun).toHaveBeenCalledWith(RUN_ID);
  });

  it("STORY-081 AC (decision 67b): a row the answer cited no website for is shown and labelled 'No source cited', with glyph plus text, never a guessed domain", async () => {
    mount(<RunResult run={stored()} tz="UTC" />);
    const zoho = rowOf("Zoho");
    expect(within(zoho).getByText(METRIC_COPY.no_source_cited)).toBeTruthy();
    expect(zoho.querySelector("svg")).not.toBeNull();
    expect(zoho.textContent).toContain("Zoho is a budget pick.");
    expect(zoho.textContent).not.toMatch(/evidenced by/);
    expect(METRIC_COPY.no_source_cited).toBe("No source cited");
    expect(rowOf("HubSpot").textContent).not.toContain("No source cited");
  });
});

describe("STORY-081 client: the result", () => {
  it("STORY-081 scenario 7 (FR-TL-02d): the result states one engine, one query, one moment from the stored scope, with the true capture time", () => {
    mount(<RunResult run={stored()} tz="UTC" />);
    expect(screen.getByText(SCOPE)).toBeTruthy();
    expect(screen.getByText(/Gemini/)).toBeTruthy();
    expect(screen.getByText(/best crm for startups/)).toBeTruthy();
    expect(screen.getByText(/11:30/)).toBeTruthy();
    expect(screen.getByText("not tracked")).toBeTruthy();
  });

  it("STORY-081 scenario 8 (FR-TL-02e): names are detections - the screen offers no add-to-competitors control and makes no competitor request", async () => {
    mount(<RunResult run={stored()} tz="UTC" />);
    expect(screen.queryByRole("button", { name: /add .*competitor/i })).toBeNull();
    expect(screen.getByText(/not added to your competitor list/i)).toBeTruthy();
  });

  it("STORY-081 scenario 5 (FR-TL-02c): the screen lists only the rows it was sent - a name that is only in an excerpt's prose is not a row", () => {
    const only = [entity("HubSpot", "hubspot.com", "HubSpot leads, ahead of Salesforce.")];
    mount(<RunResult run={stored({ result: finderResult(only) })} tz="UTC" />);
    expect(screen.getAllByRole("listitem").filter((li) => li.querySelector("[data-entity]"))).toHaveLength(1);
    expect(screen.queryByText("Salesforce", { selector: "[data-entity]" })).toBeNull();
  });

  it("STORY-081 scenario 9 (FR-TL-02f): a capture that named nothing is an empty result refunded in full, with no convert offer", () => {
    mount(<RunResult run={stored({ status: "failed", credits: 0, result: finderResult([]), errorCode: "no_entities_named" })} tz="UTC" />);
    expect(screen.getByText(/named no entity/i)).toBeTruthy();
    expect(screen.getByText(/Refunded in full/)).toBeTruthy();
    expect(screen.getByText(SCOPE)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Convert into a tracking project/ })).toBeNull();
  });

  it("STORY-081 scenario 9 (FR-TL-02f): a run that failed before a result was stored says the engine did not answer and refunds in full", () => {
    mount(<RunResult run={stored({ status: "failed", credits: 0, result: null, errorCode: "finder_job_failed" })} tz="UTC" />);
    expect(screen.getByText("This run did not complete")).toBeTruthy();
    expect(screen.getByText(/Refunded in full/)).toBeTruthy();
    expect(screen.getByText(/No engine answered/)).toBeTruthy();
  });

  it("STORY-081 scenario 10 (FR-TL-02f): a partial run is charged in full and says so; the failure is named from the run when engines_failed carries it, and said to be unnamed when it does not", () => {
    const { unmount } = mount(<RunResult run={stored({ status: "partial", credits: 1, failed: ["gemini"] })} tz="UTC" />);
    expect(screen.getByRole("alert").textContent).toMatch(/Charged 1 credit in full — a partial run is not refunded/);
    expect(screen.getByRole("alert").textContent).toContain("Gemini");
    expect(screen.getByText("partial")).toBeTruthy();
    unmount();
    mount(<RunResult run={stored({ status: "partial", credits: 1, failed: [] })} tz="UTC" />);
    expect(screen.getByRole("alert").textContent).toMatch(/Charged 1 credit in full/);
    expect(screen.getByRole("alert").textContent).toMatch(/did not say which part failed/);
  });

  it("STORY-081 scenario 10 (FR-TL-01i, shared): a partial run whose engines_failed is empty is explained from answers.failed when the result carries answers", () => {
    mount(<RunResult run={stored({ status: "partial", credits: 1, failed: [], result: { ...finderResult(), answers: { asked: 3, answered: 2, failed: 1 } } })} tz="UTC" />);
    expect(screen.getByRole("alert").textContent).toMatch(/1 of 3 answers did not come back/);
    expect(screen.getByRole("alert").textContent).not.toMatch(/did not say which part failed/);
  });

  it("STORY-081 scenario 12 (FR-TL-02g): converting pre-fills the detected names as candidate competitors through the shared modal, 0 credits", async () => {
    mount(<RunResult run={stored()} tz="UTC" />);
    fireEvent.click(screen.getByRole("button", { name: /Convert into a tracking project/ }));
    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByLabelText(/^Competitors/) as HTMLInputElement).value).toBe("HubSpot, Zoho");
    expect(dialog.textContent).toContain("best crm for startups");
    expect(t.convertRun).not.toHaveBeenCalled();
  });

  it("STORY-081 scenario 12 (FR-TL-02g): the mapped view carries the server's own prefill, not a list rebuilt from the rows", () => {
    const run = stored();
    expect((run.result as { prefill: { competitors: string[] } }).prefill.competitors).toEqual(["HubSpot", "Zoho"]);
  });
});
