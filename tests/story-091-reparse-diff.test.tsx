import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** STORY-091 AC18 (scenario 16): the four drawer actions work, are free, and Re-parse shows a before-and-after diff, not a sentence about "the values above". */
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));
const api = vi.hoisted(() => ({ getResult: vi.fn(), getRawUrl: vi.fn(), reparse: vi.fn() }));
vi.mock("@/lib/api/prompts", async (orig) => ({ ...(await orig<object>()), getResult: api.getResult, getRawUrl: api.getRawUrl, reparseResult: api.reparse }));

import { LiveAnswerDrawer } from "@/components/prompts/LiveAnswerDrawer";
import { useToasts } from "@/components/feedback/toast";

const doc = {
  prompt: { text: "best crm for startups" },
  engine: { key: "gemini", display_name: "Gemini", capture_mode: "api", adapter_version: "1.4.0" },
  cache: { layer: "live", hit: false, source_result_id: null },
  capture: { captured_at: "2026-10-27T10:00:00Z", response_chars: 5 },
  metrics: { brand_present: true, brand_rank_position: 2, share_of_voice: 0.5, citation_count: 2, owned_citation_count: 1, sentiment_label: "positive", scoring_version: "v3" },
  raw_response: { text: "hello" },
  highlight_map: [],
  entities: [],
  citations: [],
  flags: [],
};
const snap = (over: Record<string, unknown> = {}) => ({
  normalizer_version: "n1",
  scoring_version: "v3",
  brand_present: true,
  brand_rank_position: 2,
  share_of_voice: 0.5,
  sentiment_label: "positive",
  sentiment_score: 0.6,
  citation_count: 2,
  owned_citation_count: 1,
  entities: [{ entity_type: "brand", entity_id: "e1", label: "Acme", occurrences: 2, prominence: 0.8, sentiment_label: "positive", position_class: "ranked" }],
  ...over,
});
const diff = (before: object, after: object, changed: boolean) => ({ ok: true, data: { result_id: "r1", scoring_version: "v3", changed, credits_charged: 0, before, after }, wallet: null });

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.getResult.mockResolvedValue({ ok: true, data: doc, wallet: null });
  useToasts.setState({ toasts: [] });
});
afterEach(cleanup);
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <LiveAnswerDrawer ws="w1" projectId="p1" projectSlug="acme" resultId="r1" displacement={null} timeZone="UTC" onClose={vi.fn()} />
    </QueryClientProvider>,
  );
const reparse = async () => {
  await userEvent.click(await screen.findByRole("button", { name: /^Re-parse/ }));
  return screen.findByRole("region", { name: "Re-parse result" });
};
const row = (region: HTMLElement, field: string) => within(region).getByRole("row", { name: new RegExp(`^${field}`) });

describe("STORY-091 AC18: Re-parse shows a before-and-after diff", () => {
  it("STORY-091 s16: a changed re-parse lists every field with its before and after value, and says which ones changed in words", async () => {
    api.reparse.mockResolvedValue(diff(snap({ normalizer_version: "n1" }), snap({ normalizer_version: "n2", brand_rank_position: 1, share_of_voice: 0.62, sentiment_label: "neutral", citation_count: 3 }), true));
    show();
    const region = await reparse();
    expect(region.textContent).toMatch(/no new capture/i);
    expect(region.textContent).toMatch(/0 credits/);
    const rank = row(region, "Rank");
    expect(rank.textContent).toMatch(/2/);
    expect(rank.textContent).toMatch(/1/);
    expect(rank.textContent).toMatch(/changed/);
    expect(row(region, "Share of voice").textContent).toMatch(/50%.*62%/);
    expect(row(region, "Sentiment").textContent).toMatch(/positive.*neutral/i);
    expect(row(region, "Citations").textContent).toMatch(/2 \(1 owned\).*3 \(1 owned\)/);
    expect(row(region, "Normalizer").textContent).toMatch(/n1.*n2/);
    // Unchanged fields are listed too, as unchanged: the diff is complete, not selective.
    expect(row(region, "Mentioned").textContent).toMatch(/unchanged/);
    expect(row(region, "Scoring version").textContent).toMatch(/unchanged/);
  });

  it("STORY-091 s16: an unchanged re-parse says there is no change, and every row reads unchanged", async () => {
    api.reparse.mockResolvedValue(diff(snap(), snap(), false));
    show();
    const region = await reparse();
    expect(region.textContent).toMatch(/No change/);
    expect(within(region).queryAllByText("changed")).toHaveLength(0);
    expect(within(region).getAllByText("unchanged").length).toBeGreaterThanOrEqual(6);
  });

  it("STORY-091 s16: a null value is a dash on either side, never 0, and null to a number is a change", async () => {
    api.reparse.mockResolvedValue(diff(snap({ brand_present: null, brand_rank_position: null, share_of_voice: null, sentiment_label: null }), snap({ brand_rank_position: 3 }), true));
    show();
    const region = await reparse();
    const rank = row(region, "Rank");
    expect(within(rank).getAllByRole("cell").map((c) => c.textContent)).toEqual(expect.arrayContaining(["—", "3"]));
    expect(rank.textContent).toMatch(/changed/);
    expect(row(region, "Mentioned").textContent).toMatch(/—/);
    expect(row(region, "Share of voice").textContent).not.toMatch(/\b0%/);
  });

  it("STORY-091 s16: entities that appear or disappear are named, by label", async () => {
    const acme = snap().entities[0]!;
    const hub = { ...acme, entity_type: "competitor", entity_id: "e2", label: "HubSpot" };
    api.reparse.mockResolvedValue(diff(snap({ entities: [acme, hub] }), snap({ entities: [acme, { ...acme, entity_type: "competitor", entity_id: "e3", label: "Zoho" }] }), true));
    show();
    const region = await reparse();
    const ent = row(region, "Entities");
    expect(ent.textContent).toMatch(/added.*Zoho/i);
    expect(ent.textContent).toMatch(/removed.*HubSpot/i);
    expect(ent.textContent).toMatch(/changed/);
  });

  it("STORY-091 s16: Raw opens the pre-signed URL in a new tab with no opener, and nothing is charged or re-captured", async () => {
    api.getRawUrl.mockResolvedValue({ ok: true, data: { url: "https://objects.example/raw/r1?sig=abc" }, wallet: null });
    const win = { opener: "x" as unknown };
    const open = vi.spyOn(window, "open").mockReturnValue(win as never);
    show();
    await userEvent.click(await screen.findByRole("button", { name: /^Raw/ }));
    await waitFor(() => expect(open).toHaveBeenCalledWith("https://objects.example/raw/r1?sig=abc", "_blank"));
    expect(win.opener).toBeNull();
    expect(api.reparse).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it("STORY-091 s16: Raw refuses an unsafe address rather than opening it", async () => {
    api.getRawUrl.mockResolvedValue({ ok: true, data: { url: "javascript:alert(1)" }, wallet: null });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    show();
    await userEvent.click(await screen.findByRole("button", { name: /^Raw/ }));
    await waitFor(() => expect(useToasts.getState().toasts.length).toBe(1));
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
  });
});
