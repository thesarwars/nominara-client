import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** STORY-181 / STORY-034: the Live Answer drawer's Raw and Re-parse actions, with the wrapper mocked. */
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));
const raw = vi.hoisted(() => ({ fn: vi.fn(), reparse: vi.fn() }));
const doc = {
  prompt: { text: "best crm" }, engine: { key: "gemini", display_name: "Gemini", capture_mode: "api", adapter_version: "1" }, cache: { layer: "live" },
  capture: { captured_at: "2026-10-08T10:00:00Z", response_chars: 5 },
  metrics: { brand_present: true, brand_rank_position: 1, share_of_voice: 0.5, citation_count: 0, owned_citation_count: 0, sentiment_label: "neutral", scoring_version: "v1" },
  raw_response: { text: "hello" }, highlight_map: [], entities: [], citations: [], flags: [],
};
vi.mock("@/lib/api/prompts", async (orig) => ({ ...(await orig<object>()), getResult: async () => ({ ok: true, data: doc, wallet: null }), getRawUrl: raw.fn, reparseResult: raw.reparse }));

import { LiveAnswerDrawer } from "@/components/prompts/LiveAnswerDrawer";
import { useToasts } from "@/components/feedback/toast";

const problem = (status: number, code: string, message: string) => ({ ok: false, status, error: { code, message, request_id: "r" }, wallet: null });
const open = vi.fn();
beforeEach(() => {
  raw.fn.mockReset();
  raw.reparse.mockReset();
  open.mockReset();
  useToasts.setState({ toasts: [] });
  vi.stubGlobal("open", open);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><LiveAnswerDrawer ws="w1" projectId="p1" projectSlug="acme" resultId="r1" displacement={null} timeZone="UTC" onClose={() => undefined} /></QueryClientProvider>);
const toasts = () => useToasts.getState().toasts;

describe("STORY-181: the Raw button", () => {
  it("STORY-181-UI-A: a 404 (a legacy row with no raw object) says no raw response is stored", async () => {
    raw.fn.mockResolvedValue(problem(404, "not_found", "Result not found."));
    show();
    await userEvent.click(await screen.findByRole("button", { name: /raw/i }));
    await waitFor(() => expect(toasts()[0]?.title).toBe("No raw response is stored for this answer"));
    expect(open).not.toHaveBeenCalled();
  });

  it("STORY-181-UI-B: a wrapper that throws shows the could-not-be-opened toast", async () => {
    raw.fn.mockRejectedValue(new Error("boom"));
    show();
    await userEvent.click(await screen.findByRole("button", { name: /raw/i }));
    await waitFor(() => expect(toasts()[0]?.title).toBe("The raw response could not be opened"));
  });

  it("STORY-181-UI-C: the button is disabled while the request is in flight, so a double click opens one tab", async () => {
    let resolve!: (v: unknown) => void;
    raw.fn.mockReturnValue(new Promise((r) => (resolve = r)));
    open.mockReturnValue({ opener: {} });
    show();
    const btn = (await screen.findByRole("button", { name: /raw/i })) as HTMLButtonElement;
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(() => expect(btn.disabled).toBe(true));
    resolve({ ok: true, data: { url: "https://store.test/raw" }, wallet: null });
    await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    expect(raw.fn).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(btn.disabled).toBe(false));
  });

  it("STORY-181-UI-D: an unsafe URL is never opened, even if the wrapper returned it", async () => {
    raw.fn.mockResolvedValue({ ok: true, data: { url: "javascript:alert(1)" }, wallet: null });
    show();
    await userEvent.click(await screen.findByRole("button", { name: /raw/i }));
    await waitFor(() => expect(toasts()[0]?.title).toBe("The raw response could not be opened"));
    expect(open).not.toHaveBeenCalled();
  });

  it("STORY-181-UI-E: a blocked popup falls back to a toast action that opens the link on a click", async () => {
    raw.fn.mockResolvedValue({ ok: true, data: { url: "https://store.test/raw" }, wallet: null });
    open.mockReturnValueOnce(null);
    show();
    await userEvent.click(await screen.findByRole("button", { name: /raw/i }));
    await waitFor(() => expect(toasts()[0]?.action?.label).toMatch(/open/i));
    open.mockReturnValueOnce({ opener: {} });
    toasts()[0]!.action!.run();
    expect(open).toHaveBeenLastCalledWith("https://store.test/raw", "_blank");
  });
});

describe("STORY-034: the Re-parse error copy", () => {
  it("STORY-034-UI-A: only code forbidden gets the owner/admin sentence", async () => {
    raw.reparse.mockResolvedValue(problem(403, "forbidden", "forbidden"));
    show();
    await userEvent.click(await screen.findByRole("button", { name: /re-parse/i }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/only a workspace owner or admin/i);
  });

  it("STORY-034-UI-B: any other failure shows the API's own message", async () => {
    raw.reparse.mockResolvedValue(problem(403, "step_up_required", "Confirm your identity first."));
    show();
    await userEvent.click(await screen.findByRole("button", { name: /re-parse/i }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Confirm your identity first/);
    expect(alert.textContent).not.toMatch(/owner or admin/i);
  });
});
