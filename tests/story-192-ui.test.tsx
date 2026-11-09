import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AlignmentWorkbench } from "@/components/geo/AlignmentWorkbench";
import { useToasts } from "@/components/feedback/toast";
import { METRIC_COPY } from "@/lib/copy/metrics";

/** STORY-192 / STORY-093 client parts: the alignment session over the served shapes (contracts/analytics/geo-alignment.schema.ts). */
const st = vi.hoisted(() => ({ reads: [] as unknown[], opened: null as unknown, patch: null as unknown, patchResult: "ok" as "ok" | "error", calls: [] as unknown[], draftReply: null as unknown }));
vi.mock("@/lib/api/geo", () => ({
  openAlignment: async (...a: unknown[]) => {
    st.calls.push(["open", ...a]);
    return { ok: true, status: 202, data: st.opened, wallet: null };
  },
  getAlignment: async () => {
    st.calls.push(["get"]);
    const next = st.reads.length > 1 ? st.reads.shift() : st.reads[0];
    return { ok: true, data: next, wallet: null };
  },
  recomputeAlignment: async (...a: unknown[]) => {
    st.calls.push(["draft", ...a]);
    return { ok: true, data: st.draftReply, wallet: null };
  },
  createAlignmentPatch: async () => {
    st.calls.push(["patch"]);
    return st.patchResult === "ok" ? { ok: true, data: st.patch, wallet: null } : { ok: false, status: 409, error: { code: "conflict", message: "nothing to patch", request_id: "r" }, wallet: null };
  },
}));
vi.mock("@/lib/api/errors", () => ({
  isDemoData: () => false,
  unwrap: (r: { ok: boolean; data?: unknown; error?: { message: string } }) => {
    if (!r.ok) throw new Error(r.error!.message);
    return r.data;
  },
}));

const CAVEAT = "Modeled estimate of embedding proximity to the passages engines cited for these prompts. It is not a measurement of any engine's behaviour and does not predict where, or whether, a page is cited.";
const rec = (o: Record<string, unknown> = {}) => ({
  id: "r1", kind: "semantic_node", node_id: "n1", node_type: "capability", phrase: "role-based permissions", severity: null, corpus_doc_ratio: 0.4, present_in_content: false,
  projected_gain: 0.02, priority_rank: 1, guardrail: "phrase_only", requires_human_review: false, warning: null, auto_insert: false,
  evidence: [{ domain: "g2.com", url: "https://g2.com/x", snippet: "Role-based permissions matter." }], ...o,
});
const payload = (o: Record<string, unknown> = {}) => ({
  alignment_id: "al1", target_url: "https://acme.com/p", prompt_cluster: { cluster_id: "c1", label: "CRM", prompt_count: 3, engines: ["chatgpt"] },
  embedding: { model: "m", dims: 3, storage: "halfvec" }, centroid: { source_passage_count: 20, source_domains: ["g2.com"], built_at: "2026-10-01T00:00:00Z" },
  alignment: { baseline: 0.5, current: 0.5, target_band: [0.6, 0.8], percentile_vs_cited_docs: 40 }, coverage: { required_nodes: 5, present_nodes: 2, coverage_ratio: 0.4 },
  content: { chunks: [{ chunk_index: 0, heading_path: ["A", "Intro"], token_count: 10, alignment: 0.5, weakest: true }] }, low_confidence: false,
  estimate: { method: "additive_blend_estimate", confidence: "modeled", caveat: CAVEAT }, recommendations: [rec()],
  projection: { naive_sum: 0.05, diminished_sum: 0.04, diminishing_returns_factor: 0.85, method: "additive_blend_estimate", confidence: "modeled", caveat: CAVEAT },
  anti_filler_policy: { generation: "disabled", explanation: "No filler." }, status: "ready", status_reason: null, draft_status: null, ...o,
});
const patchOf = (o: Record<string, unknown> = {}) => ({
  patch_id: "pt", finding_id: null, project_id: "p1", rule_code: null, kind: "markdown", target_url: "https://acme.com/p", content_before_hash: "sha256:aaa", content_after: "## SOC 2", unified_diff: null, jsonld_blocks: null,
  reversal: null, preconditions: [{ kind: "page_hash", value: "sha256:bbb" }], explanation: null, derivation: null, requires_human_review: true, review_reason: "Contains compliance claims.", risk_flags: [], page_matches: null, earlier_patch_ids: [], free: true, credits_charged: 0, created_at: "2026-10-30T00:00:00Z", ...o,
});

const pages = [{ target_url: "https://acme.com/p", cluster_id: "c1", cluster_label: "Cluster", alignment: 0.5, target_band: [0.6, 0.8], percentile: 40, coverage_ratio: 0.4 }];
function mount() {
  Element.prototype.scrollIntoView = () => {};
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AlignmentWorkbench projectId="p1" ws="w1" centroid={{ passages: 20, domains: ["g2.com"] }} pages={pages as never} />
    </QueryClientProvider>,
  );
}
const openIt = async () => {
  mount();
  await userEvent.click(screen.getByRole("button", { name: /open/i }));
};

beforeEach(() => {
  st.calls = [];
  st.opened = { session_id: "al1", status: "pending", poll_url: "/v1/geo/alignment/al1", credits_charged: 0 };
  st.reads = [payload()];
  st.patch = patchOf();
  st.patchResult = "ok";
  st.draftReply = payload({ draft_status: "pending" });
  Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("STORY-192 alignment session", () => {
  it("STORY-192 AC2: opening sends the page's own prompt cluster and shows the session by the returned session_id, at 0 credits", async () => {
    await openIt();
    await screen.findByRole("region", { name: /alignment for/i });
    expect(st.calls[0]).toEqual(["open", "p1", "https://acme.com/p", "c1"]);
    expect(st.calls).toContainEqual(["get"]);
    expect(screen.getAllByText(/0 credits|free/i).length).toBeGreaterThan(0);
  });

  it("STORY-192 AC3: a pending analysis is shown as pending, with no coverage, alignment or gain figure", async () => {
    st.reads = [payload({ status: "pending", alignment: { baseline: null, current: null, target_band: null, percentile_vs_cited_docs: null }, coverage: { required_nodes: null, present_nodes: null, coverage_ratio: null }, recommendations: [], projection: null })];
    await openIt();
    const region = await screen.findByRole("region", { name: /alignment for/i });
    expect(within(region).getByText(/analysing/i)).toBeInTheDocument();
    expect(region.textContent).not.toMatch(/\d\.\d{3}/);
    expect(within(region).queryByRole("textbox")).toBeNull();
    expect(within(region).queryByRole("button", { name: /copy-ready patch/i })).toBeNull();
  });

  it("STORY-192 AC3: a pending session is polled until ready, and the figures appear only then", async () => {
    st.reads = [payload({ status: "pending", alignment: { baseline: null, current: null, target_band: null, percentile_vs_cited_docs: null }, recommendations: [], projection: null }), payload({ alignment: { baseline: 0.612, current: 0.612, target_band: [0.6, 0.8], percentile_vs_cited_docs: 40 } })];
    await openIt();
    await screen.findByText(/analysing/i);
    await waitFor(() => expect(within(screen.getByRole("region", { name: /alignment for/i })).getByText("0.612")).toBeInTheDocument(), { timeout: 6000 });
    expect(screen.queryByText(/analysing/i)).toBeNull();
  });

  it("STORY-192 AC3: a failed or stale session says why and offers a fresh one, never a partial figure", async () => {
    st.reads = [payload({ status: "stale", status_reason: "embedding_model_changed", alignment: { baseline: 0.4, current: 0.4, target_band: [0.6, 0.8], percentile_vs_cited_docs: 30 } })];
    await openIt();
    const region = await screen.findByRole("region", { name: /alignment for/i });
    expect(within(region).getByText(/embedding_model_changed/)).toBeInTheDocument();
    expect(region.textContent).not.toContain("0.400");
    expect(within(region).queryByRole("textbox")).toBeNull();
  });

  it("STORY-192 AC3: absent measurements render as an em dash, never 0", async () => {
    st.reads = [payload({ alignment: { baseline: null, current: null, target_band: null, percentile_vs_cited_docs: null }, coverage: { required_nodes: null, present_nodes: null, coverage_ratio: null }, content: { chunks: [{ chunk_index: 0, heading_path: ["A", "Intro"], token_count: 10, alignment: null, weakest: false }] } })];
    await openIt();
    const region = await screen.findByRole("region", { name: /alignment for/i });
    expect(region.textContent).not.toMatch(/0\.000|\b0 \/|NaN|null|undefined/);
    expect(within(region).getAllByText("—").length).toBeGreaterThanOrEqual(3);
  });

  it("STORY-192 estimate: a projected gain is labelled as an estimate with the modelled-estimate constant; a null gain or rank is a dash", async () => {
    st.reads = [payload({ recommendations: [rec(), rec({ id: "r2", phrase: "second phrase", projected_gain: null, priority_rank: null })] })];
    await openIt();
    const region = await screen.findByRole("region", { name: /alignment for/i });
    expect(within(region).getByText(/≈ \+0\.040/)).toBeInTheDocument();
    expect(within(region).getAllByText(METRIC_COPY.projected_gain_caveat).length).toBeGreaterThan(0);
    const second = within(region).getByText("second phrase").closest("li")!;
    expect(second.textContent).not.toMatch(/\+0|\+null|≈ \+/);
    expect(second.textContent).toContain("—");
  });

  it("STORY-192 severity: the served severity is always null and is never shown as a value, a badge or the word null", async () => {
    await openIt();
    const li = (await screen.findByText("role-based permissions")).closest("li")!;
    expect(li.textContent).not.toMatch(/null|critical|high|medium|low|severity/i);
    expect(li.querySelector("[data-tone]")).toBeNull();
  });

  it("STORY-192 AC4: a draft is sent after a pause, free, and the session is polled until the recompute is ready", async () => {
    st.reads = [payload(), payload({ draft_status: "pending" }), payload({ draft_status: "ready", alignment: { baseline: 0.5, current: 0.55, target_band: [0.6, 0.8], percentile_vs_cited_docs: 44 } })];
    await openIt();
    const box = await screen.findByRole("textbox", { name: /test a change/i });
    await userEvent.type(box, "hello");
    await waitFor(() => expect(st.calls.filter((c) => (c as string[])[0] === "draft")).toHaveLength(1), { timeout: 3000 });
    expect(st.calls.find((c) => (c as string[])[0] === "draft")).toEqual(["draft", "al1", "hello"]);
    await waitFor(() => expect(screen.getByText(/\+0\.050 with your draft/)).toBeInTheDocument(), { timeout: 8000 });
    expect(screen.getAllByText(/0 credits|free/i).length).toBeGreaterThan(0);
  });

  it("STORY-192 AC4: the copy-ready patch stays disabled until the draft recompute is ready", async () => {
    st.reads = [payload({ draft_status: "pending" })];
    await openIt();
    expect(await screen.findByRole("button", { name: /build copy-ready patch/i })).toBeDisabled();
  });

  it("STORY-192 AC5: the patch reads content_after, shows every precondition, and gates Copy on the acknowledgement when review is required", async () => {
    st.reads = [payload({ draft_status: "ready", alignment: { baseline: 0.5, current: 0.55, target_band: [0.6, 0.8], percentile_vs_cited_docs: 44 } })];
    await openIt();
    await userEvent.click(await screen.findByRole("button", { name: /build copy-ready patch/i }));
    const copy = (await screen.findByRole("button", { name: /copy patch/i })) as HTMLButtonElement;
    expect(screen.getByText("Contains compliance claims.")).toBeInTheDocument();
    expect(screen.getByText(/page_hash/)).toBeInTheDocument();
    expect(screen.getByText(/sha256:bbb/)).toBeInTheDocument();
    expect(copy.disabled).toBe(true);
    await userEvent.click(screen.getByRole("checkbox", { name: /checked these claims/i }));
    expect(copy.disabled).toBe(false);
    await userEvent.click(copy);
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith("## SOC 2"));
  });

  it("STORY-192 AC5: a precondition with no value (file_absent) says so rather than printing null", async () => {
    st.patch = patchOf({ preconditions: [{ kind: "file_absent", value: null }], requires_human_review: false, review_reason: null });
    st.reads = [payload({ draft_status: "ready", alignment: { baseline: 0.5, current: 0.55, target_band: [0.6, 0.8], percentile_vs_cited_docs: 44 } })];
    await openIt();
    await userEvent.click(await screen.findByRole("button", { name: /build copy-ready patch/i }));
    const box = await screen.findByText(/file_absent/);
    expect(box.closest("div")!.textContent).not.toMatch(/null/);
  });

  it("STORY-192 AC5: a refused patch surfaces the API's message and shows no patch", async () => {
    st.patchResult = "error";
    st.reads = [payload({ draft_status: "ready", alignment: { baseline: 0.5, current: 0.55, target_band: [0.6, 0.8], percentile_vs_cited_docs: 44 } })];
    await openIt();
    await userEvent.click(await screen.findByRole("button", { name: /build copy-ready patch/i }));
    await waitFor(() => expect(useToasts.getState().toasts.some((t) => t.body === "nothing to patch")).toBe(true));
    expect(screen.queryByRole("button", { name: /copy patch/i })).toBeNull();
  });

  it("STORY-192 AC1: no demo allow-list entry remains for the alignment routes", async () => {
    const { DEMO_SERVED_ROUTES } = await import("@/lib/api/demo-served");
    expect(DEMO_SERVED_ROUTES.filter((r) => r.path.startsWith("/v1/geo/alignment"))).toEqual([]);
    expect(readFileSync("lib/api/geo.ts", "utf8")).not.toMatch(/pending</);
  });
});
void act;
