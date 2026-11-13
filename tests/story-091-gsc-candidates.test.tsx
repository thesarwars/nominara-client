import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * STORY-091 AC13 (scenario 11): where Search Console is connected, its real queries appear as prompt candidates, labelled as real queries (not generated ones),
 * with no estimated AI prompt volume. Built on GET /v1/projects/{id}/gsc/prompt-candidates (STORY-115 AC11, classic report only).
 */
const api = vi.hoisted(() => ({ getGscPromptCandidates: vi.fn(), createPrompt: vi.fn() }));
vi.mock("@/lib/api/gsc", async (orig) => ({ ...(await orig<object>()), getGscPromptCandidates: api.getGscPromptCandidates }));
vi.mock("@/lib/api/prompts", async (orig) => ({ ...(await orig<object>()), createPrompt: api.createPrompt }));
const ents = vi.hoisted(() => ({ gsc: true as boolean | undefined }));
vi.mock("@/lib/session", async (orig) => ({
  ...(await orig<object>()),
  useEntitlements: () => ({ isPending: false, data: { plan_key: "growth", entitlements: ents.gsc === undefined ? {} : { "integrations.gsc": { value: ents.gsc, live: true } } } }),
  useWalletSink: () => undefined,
}));

import { GscCandidates } from "@/components/prompts/GscCandidates";

const ok = <T,>(data: T) => ({ ok: true as const, status: 200, data, wallet: null });
const cand = (text: string, over: Record<string, unknown> = {}) => ({ text, source: "gsc_query", report: "classic", label: "real Google query", impressions: 4200, clicks: 130, ...over });
const body = (over: Record<string, unknown> = {}) => ({
  connected: true,
  health_status: "healthy",
  window_days: 30,
  window_start: "2026-09-25",
  window_end: "2026-10-24",
  frontier: "2026-10-24",
  frontier_note: "Google reports with a lag of a few days. The newest days are not in these figures.",
  limits_note: "Only queries Google reports to Search Console; anonymised queries are not included.",
  candidates: [cand("best crm for small business"), cand("crm vs spreadsheet", { impressions: 900, clicks: 12 })],
  ...over,
});
const mount = (props: Partial<React.ComponentProps<typeof GscCandidates>> = {}) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <GscCandidates ws="w1" projectId="p1" timeframe="30d" canWrite slots={5} existing={[]} onAdded={vi.fn()} {...props} />
    </QueryClientProvider>,
  );
beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  ents.gsc = true;
});
afterEach(cleanup);

describe("STORY-091 AC13: real Google queries as candidates", () => {
  it("STORY-091 s11: each candidate is labelled 'real Google query' (the API's own label), with its measured impressions and clicks, and the API's frontier and limits notes are shown as served", async () => {
    api.getGscPromptCandidates.mockResolvedValue(ok(body()));
    mount();
    const list = await screen.findByRole("list", { name: "Search Console prompt candidates" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toContain("best crm for small business");
    expect(within(items[0]!).getByText("real Google query")).toBeTruthy();
    expect(items[0]!.textContent).toMatch(/4,200 impressions/);
    expect(items[0]!.textContent).toMatch(/130 clicks/);
    expect(api.getGscPromptCandidates).toHaveBeenCalledWith("p1", "30d");
    expect(screen.getByText(/Google reports with a lag of a few days/)).toBeTruthy();
    expect(screen.getByText(/anonymised queries are not included/)).toBeTruthy();
  });

  it("STORY-091 s11: no estimated AI prompt volume appears: the figures are Google impressions, said to be that, and nothing says searches per month or volume", async () => {
    api.getGscPromptCandidates.mockResolvedValue(ok(body()));
    const { container } = mount();
    await screen.findByRole("list", { name: "Search Console prompt candidates" });
    expect(container.textContent).toMatch(/not how often an AI assistant was asked/i);
    expect(container.textContent).not.toMatch(/\d[\d,.]*\s*(k|m)?\s*(searches|monthly|\/mo|per month|volume)/i);
    // The only mention of "estimated" is the refusal itself; no figure is ever called an estimate.
    expect(container.textContent).not.toMatch(/(est\.|estimated|≈)\s*\d|\d\s*\(?est/i);
    expect(container.textContent).toMatch(/never estimated AI prompt volume/);
  });

  it("STORY-091 s11: a candidate is added as a prompt through the free manual path, says free, and the parent is told so the matrix and counts refresh", async () => {
    api.getGscPromptCandidates.mockResolvedValue(ok(body()));
    api.createPrompt.mockResolvedValue(ok({ id: "new" }));
    const onAdded = vi.fn();
    mount({ onAdded });
    const first = (await screen.findAllByRole("listitem"))[0]!;
    const add = within(first).getByRole("button", { name: /Add as prompt — free/ });
    await userEvent.click(add);
    await waitFor(() => expect(api.createPrompt).toHaveBeenCalledWith("p1", "best crm for small business"));
    await waitFor(() => expect(onAdded).toHaveBeenCalledTimes(1));
    expect(within(first).queryByRole("button", { name: /Add as prompt/ })).toBeNull();
    expect(first.textContent).toMatch(/added/i);
  });

  it("STORY-091 s11: a query that is already a prompt is not offered again, and says so", async () => {
    api.getGscPromptCandidates.mockResolvedValue(ok(body()));
    mount({ existing: ["Best CRM for small business"] });
    const first = (await screen.findAllByRole("listitem"))[0]!;
    expect(first.textContent).toMatch(/already a prompt/i);
    expect(within(first).queryByRole("button", { name: /Add as prompt/ })).toBeNull();
  });

  it("STORY-091 s11: with no free slot the add control is disabled and says why, not hidden", async () => {
    api.getGscPromptCandidates.mockResolvedValue(ok(body()));
    mount({ slots: 0 });
    const first = (await screen.findAllByRole("listitem"))[0]!;
    const add = within(first).getByRole("button", { name: /Add as prompt/ });
    expect(add).toBeDisabled();
    expect(add).toHaveAccessibleDescription(/no free prompt slot/i);
  });

  it("STORY-091 s11: without prompt write permission the add control is disabled and says why", async () => {
    api.getGscPromptCandidates.mockResolvedValue(ok(body()));
    mount({ canWrite: false });
    const add = within((await screen.findAllByRole("listitem"))[0]!).getByRole("button", { name: /Add as prompt/ });
    expect(add).toBeDisabled();
    expect(add).toHaveAccessibleDescription(/permission/i);
  });
});

describe("STORY-091 AC13: every state of the candidate panel", () => {
  it("not connected: says so and offers the connect link, and makes no candidate up", async () => {
    api.getGscPromptCandidates.mockResolvedValue(ok(body({ connected: false, health_status: null, candidates: [], window_start: null, window_end: null, frontier: null })));
    mount();
    expect(await screen.findByRole("link", { name: /Connect Search Console/ })).toHaveAttribute("href", "/settings/integrations");
    expect(screen.queryByRole("list", { name: "Search Console prompt candidates" })).toBeNull();
  });

  it("connected with nothing yet: an empty state with the next action, not a blank", async () => {
    api.getGscPromptCandidates.mockResolvedValue(ok(body({ candidates: [] })));
    mount();
    expect(await screen.findByText(/No queries to offer yet/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Search Console settings/ })).toHaveAttribute("href", "/settings/integrations");
  });

  it("an access problem (unauthorized or revoked) is named with the way to fix it, beside whatever was last synced", async () => {
    api.getGscPromptCandidates.mockResolvedValue(ok(body({ health_status: "revoked" })));
    mount();
    const note = await screen.findByRole("note");
    expect(note.textContent).toMatch(/access was revoked/i);
    expect(within(note).getByRole("link", { name: /Reconnect/ })).toHaveAttribute("href", "/settings/integrations");
  });

  it("loading is a skeleton, and a failed read is an error with a retry", async () => {
    api.getGscPromptCandidates.mockRejectedValueOnce(new Error("boom")).mockResolvedValue(ok(body()));
    mount();
    expect(document.querySelector('[aria-busy="true"]')).toBeTruthy();
    const alert = await screen.findByRole("alert");
    await userEvent.click(within(alert).getByRole("button", { name: /Retry/ }));
    expect(await screen.findByRole("list", { name: "Search Console prompt candidates" })).toBeTruthy();
  });

  it("a plan without Search Console shows the disabled gate naming the plan, and makes no request", async () => {
    ents.gsc = false;
    mount({ unlockPlan: "Growth" });
    expect(screen.getByText(/Requires the Growth plan/)).toBeTruthy();
    expect(screen.getByText(/never as estimated AI prompt volume/)).toBeTruthy();
    expect(api.getGscPromptCandidates).not.toHaveBeenCalled();
  });
});
