import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RETENTION_COPY } from "@/lib/copy/metrics";

/** STORY-077 slice B: the surfaces that can really receive `507 retention_exceeded` (GET /results/{id}, its /raw, and /reparse). */
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));
const m = vi.hoisted(() => ({ get: vi.fn(), raw: vi.fn(), reparse: vi.fn() }));
vi.mock("@/lib/api/prompts", async (orig) => ({ ...(await orig<object>()), getResult: m.get, getRawUrl: m.raw, reparseResult: m.reparse }));
import { LiveAnswerDrawer } from "@/components/prompts/LiveAnswerDrawer";
import { useToasts } from "@/components/feedback/toast";

const doc = {
  prompt: { text: "best crm" }, engine: { key: "gemini", display_name: "Gemini", capture_mode: "api", adapter_version: "1" }, cache: { layer: "live" },
  capture: { captured_at: "2026-10-08T10:00:00Z", response_chars: 5 },
  metrics: { brand_present: true, brand_rank_position: 1, share_of_voice: 0.5, citation_count: 0, owned_citation_count: 0, sentiment_label: "neutral", scoring_version: "v1" },
  raw_response: { text: "hello" }, highlight_map: [], entities: [], citations: [], flags: [],
};
const SERVER = "The requested window starts before retained data.";
const r507 = { ok: false, status: 507, error: { code: "retention_exceeded", message: SERVER, request_id: "r" }, wallet: null };
beforeEach(() => {
  m.get.mockReset();
  m.raw.mockReset();
  m.reparse.mockReset();
  useToasts.setState({ toasts: [] });
});
afterEach(cleanup);
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}><LiveAnswerDrawer ws="w1" projectId="p1" projectSlug="acme" resultId="r1" displacement={null} timeZone="UTC" onClose={() => undefined} /></QueryClientProvider>);

describe("STORY-077 507 retention_exceeded in the Live Answer drawer", () => {
  it("STORY-077 B: GET /results/{id} 507 shows the client copy in the error state, not the server's words", async () => {
    m.get.mockResolvedValue(r507);
    show();
    expect(await screen.findByText(RETENTION_COPY.exceeded)).toBeTruthy();
    expect(screen.queryByText(SERVER)).toBeNull();
  });

  it("STORY-077 B: POST /results/{id}/reparse 507 shows the client copy", async () => {
    m.get.mockResolvedValue({ ok: true, data: doc, wallet: null });
    m.reparse.mockResolvedValue(r507);
    show();
    await userEvent.click(await screen.findByRole("button", { name: /re-?parse/i }));
    expect(await screen.findByText(RETENTION_COPY.exceeded)).toBeTruthy();
    expect(screen.queryByText(SERVER)).toBeNull();
  });

  it("STORY-077 B: GET /results/{id}/raw 507 toasts the client copy under its own title", async () => {
    m.get.mockResolvedValue({ ok: true, data: doc, wallet: null });
    m.raw.mockResolvedValue(r507);
    show();
    await userEvent.click(await screen.findByRole("button", { name: /raw/i }));
    await waitFor(() => expect(useToasts.getState().toasts.length).toBe(1));
    const t = useToasts.getState().toasts[0]!;
    expect(t.body).toBe(RETENTION_COPY.exceeded);
    expect(t.title).toBe("This answer is past your plan’s retention");
  });
});
