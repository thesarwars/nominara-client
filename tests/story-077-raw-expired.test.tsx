import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RAW_EXPIRED_COPY } from "@/lib/copy/metrics";

/** STORY-077 R2: raw_expired on GET /results/{id}: the facts and the excerpt, a note, no highlighting, no actions that need the text. */
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));
const m = vi.hoisted(() => ({ get: vi.fn(), raw: vi.fn(), reparse: vi.fn() }));
vi.mock("@/lib/api/prompts", async (orig) => ({ ...(await orig<object>()), getResult: m.get, getRawUrl: m.raw, reparseResult: m.reparse }));
import { LiveAnswerDrawer } from "@/components/prompts/LiveAnswerDrawer";
import { SideBySide } from "@/components/competitors/SideBySide";

const base = {
  prompt: { text: "best crm" },
  engine: { key: "gemini", display_name: "Gemini", capture_mode: "api", adapter_version: "1" },
  cache: { layer: "live" },
  capture: { captured_at: "2024-10-08T10:00:00Z", response_chars: 0 },
  metrics: { brand_present: true, brand_rank_position: 1, share_of_voice: 0.5, citation_count: 2, owned_citation_count: 1, sentiment_label: "neutral", scoring_version: "v1" },
  entities: [{ entity_type: "brand", entity_id: "b1", label: "Acme", matched_alias: "Acme", occurrences: [], rank_position: 1, prominence: 0.9, render: { form: "featured", attrs: [], score: 0.1 }, position_class: "recommendation", answer_form: null, sentiment: { label: "positive", score: 0.7, confidence: 0.9, method: "lexicon", evidence_char_start: null, evidence_char_end: null, negative_reasons: [] } }],
  citations: [{ slot_index: 1, domain: "g2.com", path: "/best", is_owned: false, is_competitor: false, source_class: "review_marketplace" }],
  flags: [],
};
const expired = (over: object = {}) => ({ ...base, raw_expired: true, raw_response: { format: "markdown", char_count: 0, text: "", normalized_text_offsets: false, excerpt: "Acme is the first CRM to shortlist for most teams…" }, highlight_map: [], ...over });
const live = { ...base, raw_expired: false, capture: { ...base.capture, response_chars: 5 }, raw_response: { format: "markdown", char_count: 5, text: "hello", normalized_text_offsets: true }, highlight_map: [] };

beforeEach(() => {
  m.get.mockReset();
  m.raw.mockReset();
  m.reparse.mockReset();
});
afterEach(cleanup);
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><LiveAnswerDrawer ws="w1" projectId="p1" projectSlug="acme" resultId="r1" displacement={null} timeZone="UTC" onClose={() => undefined} /></QueryClientProvider>);
const ok = (data: unknown) => ({ ok: true, data, wallet: null });

describe("STORY-077 R2: an answer whose text has expired", () => {
  it("STORY-077 R2: shows the facts, the kept excerpt and the retention note, and says the text is gone rather than '0 characters'", async () => {
    m.get.mockResolvedValue(ok(expired()));
    show();
    expect(await screen.findByText(RAW_EXPIRED_COPY.note)).toBeInTheDocument();
    expect(screen.getByText(/Acme is the first CRM to shortlist/)).toBeInTheDocument();
    expect(screen.getByText("2 (1 owned)")).toBeInTheDocument(); // the facts are kept
    expect(screen.getByText("Acme")).toBeInTheDocument();
    expect(screen.getByText(/adapter 1 · scoring v1 · answer text expired/)).toBeInTheDocument();
    expect(screen.queryByText(/0 characters/)).toBeNull();
  });

  it("STORY-077 R2: the note names the plan's retention in the words the owner decided", async () => {
    m.get.mockResolvedValue(ok(expired()));
    show();
    expect((await screen.findByText(RAW_EXPIRED_COPY.note)).textContent).toMatch(/answer text expired under your plan’s retention/i);
  });

  it("STORY-077 R2: no highlighting, even if a highlight map arrives with an expired answer", async () => {
    m.get.mockResolvedValue(ok(expired({ highlight_map: [{ char_start: 0, char_end: 4, class: "brand-positive", entity_id: "b1" }] })));
    show();
    await screen.findByText(RAW_EXPIRED_COPY.note);
    expect(document.querySelectorAll("mark")).toHaveLength(0);
    expect(screen.getByText(RAW_EXPIRED_COPY.noHighlights)).toBeInTheDocument();
  });

  it("STORY-077 R2: an excerpt is text, never markup (the engine's words are not interpreted)", async () => {
    m.get.mockResolvedValue(ok(expired({ raw_response: { format: "markdown", char_count: 0, text: "", normalized_text_offsets: false, excerpt: "<img src=x onerror=alert(1)> <b>bold</b>" } })));
    show();
    await screen.findByText(RAW_EXPIRED_COPY.note);
    expect(document.querySelector("img")).toBeNull();
    expect(document.querySelector("b")).toBeNull();
    expect(screen.getByText(/<img src=x onerror=alert\(1\)>/)).toBeInTheDocument();
  });

  it("STORY-077 R2: no excerpt kept says so, never a blank box", async () => {
    m.get.mockResolvedValue(ok(expired({ raw_response: { format: "markdown", char_count: 0, text: "", normalized_text_offsets: false, excerpt: null } })));
    show();
    expect(await screen.findByText(RAW_EXPIRED_COPY.noExcerpt)).toBeInTheDocument();
  });

  it("STORY-077 R2: Raw and Re-parse need the text, so they are disabled and name why; the free actions that do not are untouched", async () => {
    m.get.mockResolvedValue(ok(expired()));
    show();
    await screen.findByText(RAW_EXPIRED_COPY.note);
    for (const name of [/raw — free/i, /re-parse — free/i]) {
      const b = screen.getByRole("button", { name });
      expect(b).toBeDisabled();
      expect(b.getAttribute("aria-describedby")).toBeTruthy();
      expect(document.getElementById(b.getAttribute("aria-describedby")!)).toHaveTextContent(RAW_EXPIRED_COPY.unavailable);
    }
    expect(screen.getByRole("button", { name: /create task — free/i })).toBeEnabled();
  });

  it("STORY-077 R2: an answer inside the window is unchanged: no note, the text is shown, Raw and Re-parse are enabled", async () => {
    m.get.mockResolvedValue(ok(live));
    show();
    expect(await screen.findByText("hello")).toBeInTheDocument();
    expect(screen.queryByText(RAW_EXPIRED_COPY.note)).toBeNull();
    expect(screen.getByRole("button", { name: /raw — free/i })).toBeEnabled();
    expect(screen.getByRole("button", { name: /re-parse — free/i })).toBeEnabled();
  });

  it("STORY-077 R2: an API that does not send raw_expired (an older one) is read as not expired", async () => {
    const { raw_expired: _x, ...older } = live;
    m.get.mockResolvedValue(ok(older));
    show();
    expect(await screen.findByText("hello")).toBeInTheDocument();
    expect(screen.queryByText(RAW_EXPIRED_COPY.note)).toBeNull();
  });
});

describe("STORY-077 R2: the side-by-side comparison", () => {
  it("STORY-077 R2: a column whose text expired shows the note and the kept excerpt, the other column still shows its text with marks", async () => {
    m.get.mockImplementation(async (id: string) => ok(id === "before" ? expired() : { ...live, highlight_map: [{ char_start: 0, char_end: 5, class: "brand-positive", entity_id: "b1" }] }));
    const d = { before_result_id: "before", after_result_id: "after", engine_key: "gemini" } as never;
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><SideBySide ws="w1" d={d} promptText="best crm" timeZone="UTC" onClose={() => undefined} /></QueryClientProvider>);
    expect(await screen.findByText(RAW_EXPIRED_COPY.note)).toBeInTheDocument();
    expect(screen.getByText(/Acme is the first CRM to shortlist/)).toBeInTheDocument();
    expect(await screen.findByText("hello")).toBeInTheDocument();
    expect(document.querySelectorAll("mark")).toHaveLength(1); // the live column only
  });
});
