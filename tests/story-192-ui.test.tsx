import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AlignmentWorkbench } from "@/components/geo/AlignmentWorkbench";
import { useToasts } from "@/components/feedback/toast";
import { METRIC_COPY } from "@/lib/copy/metrics";

/** STORY-192 / STORY-093 client parts: the alignment session over the served shapes (contracts/analytics/geo-alignment.schema.ts). */
const st = vi.hoisted(() => ({ reads: [] as unknown[], opened: null as unknown, patch: null as unknown, patchResult: "ok" as "ok" | "error", calls: [] as unknown[], draftReply: null as unknown, targets: null as unknown, targetReads: 0 }));
vi.mock("@/lib/api/geo", () => ({
  listAlignmentTargets: async () => (st.targetReads++, st.targets === "gated" ? { ok: false, status: 403, error: { code: "feature_not_in_plan", message: "Not in your plan.", details: { key: "optimizer.enabled" }, request_id: "r" }, wallet: null } : st.targets === "error" ? { ok: false, status: 503, error: { code: "degraded", message: "boom", request_id: "r" }, wallet: null } : { ok: true, data: st.targets, wallet: null }),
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
    if (!r.ok) throw Object.assign(new Error(r.error!.message), { problem: r.error });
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

const targetsOf = (over: Record<string, unknown> = {}) => ({ project_id: "p1", clusters: [{ cluster_id: "c1", label: "Cluster", prompt_count: 3 }], pages: [{ target_url: "https://acme.com/p", sources: ["project_root"] }], sessions: [], corpus: { passages: 20, domains: ["g2.com"] }, credits_charged: 0, ...over });
function mount(props: { optimizerEnabled?: boolean } = {}) {
  Element.prototype.scrollIntoView = () => {};
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AlignmentWorkbench projectId="p1" ws="w1" {...props} />
    </QueryClientProvider>,
  );
}
const openIt = async () => {
  mount();
  await userEvent.click(await screen.findByRole("button", { name: /open/i }));
};

const buildAfterEdit = async () => {
  // A stored draft is not on screen until the operator edits: type, wait for the recompute, then build.
  st.draftReply = payload({ draft_status: "ready", alignment: { baseline: 0.5, current: 0.55, target_band: [0.6, 0.8], percentile_vs_cited_docs: 44 } });
  await userEvent.type(await screen.findByRole("textbox", { name: /test a change/i }), "x");
  await waitFor(() => expect(screen.getByRole("button", { name: /build copy-ready patch/i })).toBeEnabled(), { timeout: 3000 });
  await userEvent.click(screen.getByRole("button", { name: /build copy-ready patch/i }));
};

beforeEach(() => {
  st.calls = [];
  st.targets = targetsOf();
  st.targetReads = 0;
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

  it("STORY-192 AC2: opening a page re-reads the targets, so the new session is listed", async () => {
    await openIt();
    await screen.findByRole("region", { name: /alignment for/i });
    await waitFor(() => expect(st.targetReads).toBeGreaterThanOrEqual(2));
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
    await buildAfterEdit();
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
    await buildAfterEdit();
    const box = await screen.findByText(/file_absent/);
    expect(box.closest("div")!.textContent).not.toMatch(/null/);
  });

  it("STORY-192 AC5: a refused patch surfaces the API's message and shows no patch", async () => {
    st.patchResult = "error";
    st.reads = [payload({ draft_status: "ready", alignment: { baseline: 0.5, current: 0.55, target_band: [0.6, 0.8], percentile_vs_cited_docs: 44 } })];
    await openIt();
    await buildAfterEdit();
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

describe("STORY-192 / STORY-093 alignment targets: the workbench opens on the served page and topic lists", () => {
  it("STORY-192 AC1: the pages and topics come from the targets read, the corpus line is stated, and no page list is invented", async () => {
    st.targets = targetsOf({ clusters: [{ cluster_id: "c1", label: "CRM software", prompt_count: 3 }, { cluster_id: "c2", label: "Pricing", prompt_count: 5 }], pages: [{ target_url: "https://acme.com/p", sources: ["project_root", "aux_audit"] }, { target_url: "https://acme.com/q", sources: ["alignment_session"] }] });
    mount();
    expect(await screen.findByText("/p")).toBeInTheDocument();
    expect(screen.getByText("/q")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: /topic for \/p/i })).toHaveTextContent(/CRM software/);
    expect(screen.getByRole("combobox", { name: /topic for \/p/i })).toHaveTextContent(/Pricing/);
    expect(screen.getByText(/20 cited passages on g2\.com/)).toBeInTheDocument();
  });

  it("STORY-192 AC1: opening sends the topic chosen for that page", async () => {
    st.targets = targetsOf({ clusters: [{ cluster_id: "c1", label: "CRM software", prompt_count: 3 }, { cluster_id: "c2", label: "Pricing", prompt_count: 5 }] });
    mount();
    await userEvent.selectOptions(await screen.findByRole("combobox", { name: /topic for \/p/i }), "c2");
    await userEvent.click(screen.getByRole("button", { name: /open/i }));
    await waitFor(() => expect(st.calls[0]).toEqual(["open", "p1", "https://acme.com/p", "c2"]));
  });

  it("STORY-192 AC1: with the optimizer off, Open is disabled, names the plan that unlocks it, and nothing is sent", async () => {
    mount({ optimizerEnabled: false });
    const open = await screen.findByRole("button", { name: /open/i });
    expect(open).toBeDisabled();
    const why = (open.getAttribute("aria-describedby") ?? "").split(" ").map((i) => document.getElementById(i)?.textContent ?? "").join(" ");
    expect(why).toMatch(/requires the \w+ plan/i);
    await userEvent.click(open);
    expect(st.calls).toEqual([]);
    expect(st.targetReads).toBe(0);
  });

  it("STORY-192 AC1: when the plan is not known to the client and the API refuses the read, the same disabled Open names the plan", async () => {
    st.targets = "gated";
    mount();
    const open = await screen.findByRole("button", { name: /open/i });
    expect(open).toBeDisabled();
    expect(screen.queryByRole("button", { name: /retry/i })).toBeNull();
    expect(document.body.textContent).toMatch(/requires the \w+ plan/i);
  });

  it("STORY-192 AC1: a project with no topic yet says so and what to do next, and offers no Open", async () => {
    st.targets = targetsOf({ clusters: [] });
    mount();
    expect(await screen.findByText(/no topic yet/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^open/i })).toBeNull();
  });

  it("STORY-192 AC1: no page yet is an empty state, not a blank table", async () => {
    st.targets = targetsOf({ pages: [] });
    mount();
    expect(await screen.findByText(/no page to test yet/i)).toBeInTheDocument();
  });

  it("STORY-192 AC1: earlier sessions are listed with absent figures as a dash, never 0, and one reopens by its session id without a new open", async () => {
    st.targets = targetsOf({ sessions: [{ session_id: "al9", target_url: "https://acme.com/p", cluster_id: "c1", status: "pending", alignment: null, target_band: null, percentile_vs_cited_docs: null, coverage_ratio: null, updated_at: "2026-10-30T00:00:00Z" }] });
    st.reads = [payload({ alignment_id: "al9" })];
    mount();
    const list = await screen.findByRole("table", { name: /earlier sessions/i });
    const row = within(list).getByText("/p").closest("tr")!;
    expect(row.textContent).not.toMatch(/\b0\b|0\.000/);
    expect(within(row).getAllByText("—").length).toBeGreaterThanOrEqual(3);
    await userEvent.click(within(row).getByRole("button", { name: /view session/i }));
    await screen.findByRole("region", { name: /alignment for/i });
    expect(st.calls.find((c) => (c as string[])[0] === "open")).toBeUndefined();
  });

  it("STORY-192 AC1: a failed targets read is an error with retry", async () => {
    st.targets = "error";
    mount();
    expect(await screen.findByRole("button", { name: /retry/i })).toBeInTheDocument();
  });

  it("STORY-192: a ready session's live page text prefills the draft without sending a recompute", async () => {
    st.reads = [payload({ live_content_md: "# Acme\n## Security\nLive page text." })];
    await openIt();
    const box = (await screen.findByRole("textbox", { name: /test a change/i })) as HTMLTextAreaElement;
    await waitFor(() => expect(box.value).toBe("# Acme\n## Security\nLive page text."));
    expect(st.calls.find((c) => (c as string[])[0] === "draft")).toBeUndefined();
  });

  it("STORY-192: while the analysis is pending there is no draft field, and the live text prefills it once the analysis is ready", async () => {
    st.reads = [payload({ status: "pending", alignment: { baseline: null, current: null, target_band: null, percentile_vs_cited_docs: null }, recommendations: [], projection: null }), payload({ live_content_md: "LIVE" })];
    await openIt();
    expect(screen.queryByRole("textbox", { name: /test a change/i })).toBeNull();
    expect(await screen.findByRole("textbox", { name: /test a change/i }, { timeout: 6000 })).toHaveValue("LIVE");
  });

  it("STORY-192: a ready session with no live text leaves the draft empty", async () => {
    st.reads = [payload({ live_content_md: null })];
    await openIt();
    expect(await screen.findByRole("textbox", { name: /test a change/i })).toHaveValue("");
  });
});
