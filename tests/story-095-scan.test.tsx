import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VisibilityScan } from "@/components/tools/VisibilityScan";
import { METRIC_COPY } from "@/lib/copy/metrics";
import { completedEvent, DID_NOT_CHECK, H8, mount, NOT_TRACKED, ok, SAMPLE, shell, storedScan, wireEngine } from "./helpers/story-095";

// STORY-095 scenarios 4-10: the Visibility Scan surface, against the wire nominara-api serves (STORY-079). The estimate is
// the typed client's GET /v1/tools/visibility-scan/estimate; the run is the SSE stream (api-specification section 9).
const useShell = vi.fn();
const estimate = vi.fn();
const getToolRun = vi.fn();
const streamTool = vi.fn();
vi.mock("@/components/shell/useShell", () => ({ useShell: () => useShell() }));
vi.mock("@/lib/session", async (orig) => ({ ...(await orig<typeof import("@/lib/session")>()), useWorkspaceTimezone: () => "UTC", useWalletSink: () => undefined }));
vi.mock("@/lib/api/tools", () => ({ estimateVisibilityScan: () => estimate(), getToolRun: (...a: unknown[]) => getToolRun(...a), convertRun: vi.fn() }));
vi.mock("@/lib/tools/sse", () => ({ streamTool: (...a: unknown[]) => streamTool(...a) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

const EST = { credits: 10, rate: "flat", engines: [{ engine_key: "gemini", display_name: "Gemini" }], engines_selectable: false, sample_statement: SAMPLE, wallet: { available: 34, available_after: 24, shortfall: 0 }, consumes: { project_slots: 0, prompt_slots: 0, scheduled_envelope: false } };

beforeEach(() => {
  useShell.mockReturnValue(shell());
  estimate.mockResolvedValue(ok(EST));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

async function openAndFill() {
  mount(<VisibilityScan />);
  await screen.findByText(/Gemini/);
  fireEvent.change(screen.getByLabelText(/Brand or product/), { target: { value: "Acme" } });
  fireEvent.change(screen.getByLabelText(/Conversational query/), { target: { value: "best crm" } });
}
const run = () => fireEvent.click(screen.getByRole("button", { name: /Run Visibility Scan/ }));

describe("STORY-095 Visibility Scan surface", () => {
  it("STORY-095 scenario 4 (FR-SCAN-01a/02): the plan's engine set is shown with no picker; the control carries the flat price, the balance and the tracking-unaffected statement", async () => {
    mount(<VisibilityScan />);
    const engines = await screen.findByText(/Gemini/);
    expect(engines.textContent).toMatch(/no picker/i);
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(screen.queryAllByRole("combobox")).toHaveLength(0);
    expect(screen.getByLabelText(/Competitors \(optional/i)).toBeTruthy();
    const control = screen.getByRole("button", { name: /Run Visibility Scan/ });
    expect(control.textContent).toMatch(/10 credits/);
    const form = control.closest("form")!;
    expect(form.textContent).toMatch(/34 available/);
    expect(form.textContent).toContain(METRIC_COPY.scheduled_tracking_continues);
  });

  it("STORY-095 scenario 5 (FR-SCAN-01b/c): a run streams per engine, sends the contract's field names, and a cached engine shows its true capture age", async () => {
    let finish!: () => void;
    streamTool.mockImplementation(async (_t: string, _body: unknown, _price: number, onEvent: (e: { event: string; data: unknown }) => void) => {
      onEvent({ event: "scan.accepted", data: { tool_run_id: "11111111-1111-4111-8111-111111111111", engines: ["gemini"], credits: { reserved: 10, rate: "flat", available_after: 24 }, one_sample_per_engine: true, sample_statement: SAMPLE } });
      onEvent({ event: "scan.engine_result", data: wireEngine("gemini", { cache_layer: "l1", age_ms: H8, captured_at: "2026-10-27T04:00:00.000Z" }) });
      await new Promise<void>((r) => (finish = r));
      onEvent({ event: "scan.completed", data: completedEvent() });
      return { ok: true };
    });
    getToolRun.mockResolvedValue(ok(storedScan()));
    await openAndFill();
    fireEvent.change(screen.getByLabelText(/URL \(optional\)/), { target: { value: "https://acme.test" } });
    fireEvent.change(screen.getByLabelText(/Competitors \(optional/i), { target: { value: "Zoho, Pipedrive" } });
    run();
    await screen.findByText(/cached 8h old/);
    expect(getToolRun).not.toHaveBeenCalled();
    expect(streamTool.mock.calls[0]![1]).toEqual({ brand_name: "Acme", brand_url: "https://acme.test", query_text: "best crm", competitors: ["Zoho", "Pipedrive"] });
    expect(streamTool.mock.calls[0]![2]).toBe(10);
    finish();
    await waitFor(() => expect(getToolRun).toHaveBeenCalledTimes(1));
  });

  it("STORY-095 scenario 6 (FR-SCAN-01d/FR-VS-05): the result panel says this was one question asked once, contrasts it with tracking, marks estimates with the approximation and the not-tracked chip", async () => {
    streamTool.mockImplementation(async (_t: string, _b: unknown, _p: number, onEvent: (e: { event: string; data: unknown }) => void) => {
      onEvent({ event: "scan.engine_result", data: wireEngine("gemini") });
      onEvent({ event: "scan.completed", data: completedEvent() });
      return { ok: true };
    });
    getToolRun.mockResolvedValue(ok(storedScan()));
    await openAndFill();
    run();
    const panel = await screen.findByRole("region", { name: "Result" });
    expect(panel.textContent).toContain(SAMPLE);
    expect(panel.textContent).toContain(DID_NOT_CHECK);
    expect(panel.textContent).toContain(NOT_TRACKED);
    expect(panel.textContent).toContain(METRIC_COPY.scan_vs_tracked);
    expect(panel.textContent).toMatch(/≈ 31(\.0)?%/);
    expect(within(panel).getAllByText("not tracked").length).toBeGreaterThan(0);
  });

  it("STORY-095 scenario 7 (FR-SCAN-01d): no disclaimer string lives in a tools component; the copy comes from the stored snapshot's notes", () => {
    const dir = join(process.cwd(), "components/tools");
    const disclaimers = [SAMPLE, DID_NOT_CHECK, NOT_TRACKED, "One question, asked once", "a single answer at a single moment", "every figure is an estimate"];
    const offenders = readdirSync(dir)
      .filter((f) => f.endsWith(".tsx"))
      .flatMap((f) => disclaimers.filter((s) => readFileSync(join(dir, f), "utf8").includes(s)).map((s) => `${f}: ${s}`));
    expect(offenders).toEqual([]);
  });

  it("STORY-095 scenario 8 (FR-SCAN-01f): a partial run names the failed engine and why; a run that captured nothing shows the full refund", async () => {
    streamTool.mockImplementationOnce(async (_t: string, _b: unknown, _p: number, onEvent: (e: { event: string; data: unknown }) => void) => {
      onEvent({ event: "scan.completed", data: completedEvent({ status: "partial", aggregate: { ...completedEvent().aggregate, engines_failed: ["chatgpt"] }, engine_failures: [{ engine: "chatgpt", code: "engine_timeout", reason: "The engine did not answer in time." }] }) });
      return { ok: true };
    });
    getToolRun.mockResolvedValueOnce(ok(storedScan({ status: "partial", failures: [{ engine: "chatgpt", code: "engine_timeout", reason: "The engine did not answer in time." }] })));
    await openAndFill();
    run();
    const partial = await screen.findByRole("region", { name: "Result" });
    expect(partial.textContent).toMatch(/ChatGPT/);
    expect(partial.textContent).toContain("The engine did not answer in time.");

    cleanup();
    streamTool.mockImplementationOnce(async (_t: string, _b: unknown, _p: number, onEvent: (e: { event: string; data: unknown }) => void) => {
      onEvent({ event: "scan.completed", data: completedEvent({ status: "failed", aggregate: { ...completedEvent().aggregate, engines_succeeded: [], engines_failed: ["gemini"], sov_estimate: null, brand_present: null }, engine_failures: [{ engine: "gemini", code: "engine_timeout", reason: "The engine did not answer in time." }], credits: { charged: 0, refunded: 10 }, convert_cta: null }) });
      return { ok: true };
    });
    getToolRun.mockResolvedValueOnce(ok(storedScan({ status: "failed", engines: [], failures: [{ engine: "gemini", code: "engine_timeout", reason: "The engine did not answer in time." }], credits: 0 })));
    await openAndFill();
    run();
    expect(await screen.findByText(/Refunded in full — 10 credits/)).toBeTruthy();
  });

  it("STORY-095 scenario 9 (FR-SCAN-01h): insufficient credits renders the in-place purchase with the split, the packs and the tracking-unaffected reminder", async () => {
    streamTool.mockResolvedValue({ ok: false, status: 402, problem: { code: "insufficient_credits", message: "needs 10", request_id: "r", details: { required: 10, available: 4, packs: [{ key: "boost", credits: 100, price_usd: "19.00" }] } } });
    await openAndFill();
    run();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Short by 6/);
    expect(alert.textContent).toMatch(/needs 10 credits, you have 4/);
    expect(within(alert).getByRole("link", { name: /100 credits · \$19\.00/ }).getAttribute("href")).toBe("/settings/billing?pack=boost");
    expect(alert.textContent).toContain(METRIC_COPY.scheduled_tracking_continues);
  });

  it("STORY-095 scenario 10 (FR-SCAN-01i/j): a daily cap shows two separate counters, when it resets, that it is shared, and that credits will not lift it", async () => {
    streamTool.mockResolvedValue({ ok: false, status: 429, problem: { code: "daily_limit_reached", message: "You've used all 20 scans for today.", request_id: "r", details: { action_code: "lookup", used: 20, limit: 20, resets_at: "2026-10-28T00:00:00.000Z" } } });
    await openAndFill();
    run();
    const alert = await screen.findByRole("alert");
    const daily = within(alert).getByText(/Daily scans/).closest("li")!;
    const credits = within(alert).getByText(/Credits/).closest("li")!;
    expect(daily).not.toBe(credits);
    expect(daily.textContent).toMatch(/20 of 20/);
    expect(credits.textContent).toMatch(/34 available/);
    expect(alert.textContent).toMatch(/Resets Oct 28, 00:00/);
    expect(alert.textContent).toMatch(/shared by every capture-backed tool/);
    expect(alert.textContent).toMatch(/buying credits will not lift it/i);
  });

  it("STORY-095 review 1 (FR-SCAN-01f): a stream that ends before the run settled keeps the streamed rows and says the charge is not settled; the unsettled stored run never crashes the page", async () => {
    streamTool.mockImplementation(async (_t: string, _b: unknown, _p: number, onEvent: (e: { event: string; data: unknown }) => void) => {
      onEvent({ event: "scan.engine_result", data: wireEngine("gemini") });
      onEvent({ event: "scan.completed", data: completedEvent({ status: "running", settled: false, credits: { charged: null, refunded: null }, deadline_reached: true }) });
      return { ok: true };
    });
    getToolRun.mockResolvedValue(ok(storedScan({ status: "running", settling: true })));
    await openAndFill();
    run();
    const msg = await screen.findByText(/final charge is not settled yet/);
    expect(msg.closest("section")!.textContent).toMatch(/Gemini/);
    expect(getToolRun).not.toHaveBeenCalled();
  });

  it("STORY-095 review 2 (FR-SCAN-01f): a settled scan.completed with status failed and no stored result shows the refund, not 'still settling'", async () => {
    streamTool.mockImplementation(async (_t: string, _b: unknown, _p: number, onEvent: (e: { event: string; data: unknown }) => void) => {
      onEvent({ event: "scan.completed", data: completedEvent({ status: "failed", settled: true, credits: { charged: 0, refunded: 10 } }) });
      return { ok: true };
    });
    getToolRun.mockResolvedValue(ok(storedScan({ status: "failed", engines: [], credits: 0, noResult: true })));
    await openAndFill();
    run();
    await waitFor(() => expect(getToolRun).toHaveBeenCalled());
    const region = await screen.findByRole("region", { name: "Result" });
    expect(region.textContent).toMatch(/Refunded in full/);
    expect(region.textContent).not.toMatch(/still settling/i);
  });

  it("STORY-095 review 3 (FR-SCAN-01f): a settled failed scan keeps the streamed failure rows and the streamed refund figure beside the stored no-result view", async () => {
    streamTool.mockImplementation(async (_t: string, _b: unknown, _p: number, onEvent: (e: { event: string; data: unknown }) => void) => {
      onEvent({ event: "scan.completed", data: completedEvent({ status: "failed", settled: true, aggregate: { ...completedEvent().aggregate, engines_succeeded: [], engines_failed: ["gemini"], sov_estimate: null, brand_present: null }, engine_failures: [{ engine: "gemini", code: "engine_timeout", reason: "The engine did not answer in time." }], credits: { charged: 0, refunded: 10 } }) });
      return { ok: true };
    });
    getToolRun.mockResolvedValue(ok(storedScan({ status: "failed", engines: [], credits: 0, noResult: true })));
    await openAndFill();
    run();
    await waitFor(() => expect(getToolRun).toHaveBeenCalled());
    const text = (await screen.findByRole("region", { name: "Result" })).textContent!;
    expect(text).toMatch(/Refunded in full/);
    expect(document.body.textContent).toContain("The engine did not answer in time.");
    expect(document.body.textContent).toMatch(/Refunded in full — 10 credits/);
  });

  it("STORY-095 review 1 (FR-SCAN-01j): the daily cap from the plan's entitlement shows before any run, as a separate shared line, with no wallet daily field", async () => {
    useShell.mockReturnValue(shell({ ents: { data: { plan_key: "free", entitlements: { "credits.lookups_per_day_max": { value: 3, live: true } } } } }));
    mount(<VisibilityScan />);
    await screen.findByText(/Gemini/);
    const form = screen.getByRole("button", { name: /Run Visibility Scan/ }).closest("form")!;
    expect(form.textContent).toMatch(/Daily scans: up to 3 per day, shared by every capture-backed tool; buying credits does not lift it/);
  });
});
