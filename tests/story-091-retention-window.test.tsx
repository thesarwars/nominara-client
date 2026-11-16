import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * STORY-091 AC19: "Raw download and re-parse are available for the plan's retention window and explain themselves when the
 * window has passed". The earlier tests mock the wrapper functions; this one runs the REAL drawer through the REAL wrappers
 * and observes the API at the fetch boundary, on both sides of the window:
 *   inside  - the answer is stored (raw_expired false): both actions are enabled, Raw follows the 302 to the pre-signed URL,
 *             Re-parse POSTs once and shows the served diff, and neither sends a confirmed-credits header (both are 0 credits);
 *   outside - the same answer with raw_expired true: both controls are disabled and say why, and NO request is made for either;
 *   edge    - the window passes between the drawer opening and the click: the API's 507 is explained, not a broken control.
 */
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], get: () => undefined, set: () => undefined }) }));
import { LiveAnswerDrawer } from "@/components/prompts/LiveAnswerDrawer";
import { useToasts } from "@/components/feedback/toast";
import { RAW_EXPIRED_COPY } from "@/lib/copy/metrics";

const meta = { request_id: "r", scoring_version: "v3", computed_at: "2026-10-27T10:00:00Z" };
const json = (data: unknown, status = 200) => new Response(JSON.stringify({ data, meta }), { status, headers: { "content-type": "application/json" } });
const problem = (status: number, code: string) => new Response(JSON.stringify({ type: "x", title: "t", status, detail: "d", error: { code, message: `${code} message`, request_id: "r" } }), { status, headers: { "content-type": "application/problem+json" } });
const doc = (over: object = {}) => ({
  prompt: { text: "best crm for startups" },
  engine: { key: "gemini", display_name: "Gemini", capture_mode: "api", adapter_version: "1.4.0" },
  cache: { layer: "live", hit: false, source_result_id: null },
  capture: { captured_at: "2026-10-27T10:00:00Z", response_chars: 5 },
  metrics: { brand_present: true, brand_rank_position: 2, share_of_voice: 0.5, citation_count: 2, owned_citation_count: 1, sentiment_label: "positive", scoring_version: "v3" },
  raw_expired: false,
  raw_response: { format: "markdown", char_count: 5, text: "hello", normalized_text_offsets: true },
  highlight_map: [], entities: [], citations: [], flags: [], ...over,
});
const snap = (over: object = {}) => ({ normalizer_version: "n1", scoring_version: "v3", brand_present: true, brand_rank_position: 2, share_of_voice: 0.5, sentiment_label: "positive", sentiment_score: 0.6, citation_count: 2, owned_citation_count: 1, entities: [], ...over });

const seen: { method: string; path: string; headers: Headers }[] = [];
let answer: object = doc();
let rawReply: () => Response = () => new Response(JSON.stringify({ data: null, meta }), { status: 302, headers: { location: "https://store.test/raw/r1?sig=abc", "content-type": "application/json" } });
const fetchSpy = vi.fn(async (req: Request) => {
  const path = new URL(req.url).pathname;
  seen.push({ method: req.method, path, headers: req.headers });
  if (path === "/v1/results/r1") return json(answer);
  if (path === "/v1/results/r1/raw") return rawReply();
  if (path === "/v1/results/r1/reparse") return json({ result_id: "r1", scoring_version: "v3", changed: true, credits_charged: 0, before: snap(), after: snap({ brand_rank_position: 1 }) });
  return problem(404, "not_found");
});
const calls = (suffix: string) => seen.filter((s) => s.path === `/v1/results/r1${suffix}`);

beforeEach(() => {
  seen.length = 0;
  fetchSpy.mockClear();
  answer = doc();
  vi.stubGlobal("fetch", fetchSpy);
  useToasts.setState({ toasts: [] });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <LiveAnswerDrawer ws="w1" projectId="p1" projectSlug="acme" resultId="r1" displacement={null} timeZone="UTC" onClose={vi.fn()} />
    </QueryClientProvider>,
  );

describe("STORY-091 AC19: raw download and re-parse, on both sides of the retention window", () => {
  it("STORY-091 AC19: inside the window both actions are enabled, labelled free, and sent without a confirmed-credits header", async () => {
    show();
    const rawBtn = await screen.findByRole("button", { name: /^Raw — free/ });
    const reparseBtn = screen.getByRole("button", { name: /^Re-parse — free/ });
    expect(rawBtn).toBeEnabled();
    expect(reparseBtn).toBeEnabled();
    expect(screen.queryByText(RAW_EXPIRED_COPY.note)).toBeNull();
    const open = vi.spyOn(window, "open").mockReturnValue({ opener: "x" } as never);
    await userEvent.click(rawBtn);
    await waitFor(() => expect(open).toHaveBeenCalledWith("https://store.test/raw/r1?sig=abc", "_blank"));
    await userEvent.click(reparseBtn);
    const region = await screen.findByRole("region", { name: "Re-parse result" });
    expect(within(region).getByRole("row", { name: /^Rank/ }).textContent).toMatch(/2.*1.*changed/);
    expect(calls("/raw")).toHaveLength(1);
    expect(calls("/raw")[0]!.method).toBe("GET");
    expect(calls("/reparse")).toHaveLength(1);
    expect(calls("/reparse")[0]!.method).toBe("POST");
    for (const c of [...calls("/raw"), ...calls("/reparse")]) expect(c.headers.get("x-nominara-confirmed-credits")).toBeNull();
  });

  it("STORY-091 AC19: past the window both controls are disabled and name why, and neither request is ever sent", async () => {
    answer = doc({ raw_expired: true, raw_response: { format: "markdown", char_count: 0, text: "", normalized_text_offsets: false, excerpt: "Acme is the first CRM…" } });
    show();
    expect(await screen.findByText(RAW_EXPIRED_COPY.note)).toBeInTheDocument();
    for (const name of [/^Raw — free/, /^Re-parse — free/]) {
      const b = screen.getByRole("button", { name });
      expect(b).toBeDisabled();
      expect(b.getAttribute("aria-describedby")).toBeTruthy();
      expect(document.getElementById(b.getAttribute("aria-describedby")!)!.textContent).toMatch(/\S/);
      await userEvent.click(b);
    }
    expect(calls("/raw")).toHaveLength(0);
    expect(calls("/reparse")).toHaveLength(0);
  });

  it("STORY-091 AC19: when the window passes between opening and clicking, the API's 507 is explained in words", async () => {
    rawReply = () => problem(507, "insufficient_storage");
    show();
    await userEvent.click(await screen.findByRole("button", { name: /^Raw — free/ }));
    await waitFor(() => expect(useToasts.getState().toasts.some((t) => /past your plan’s retention/.test(t.title))).toBe(true));
    expect(calls("/raw")).toHaveLength(1);
  });
});
