import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AlignmentWorkbench } from "@/components/geo/AlignmentWorkbench";

/** Review fix (STORY-192): a patch is only ever built from the draft that is on screen. */
const st = vi.hoisted(() => ({ read: null as unknown, draftReply: null as unknown, calls: [] as string[][], patchGate: null as null | Promise<void> }));
vi.mock("@/lib/api/geo", () => ({
  listAlignmentTargets: async () => ({ ok: true, data: { project_id: "p1", clusters: [{ cluster_id: "c1", label: "Cluster", prompt_count: 3 }], pages: [{ target_url: "https://acme.com/p", sources: ["project_root"] }], sessions: [], corpus: { passages: 20, domains: ["g2.com"] }, credits_charged: 0 }, wallet: null }),
  openAlignment: async () => ({ ok: true, status: 202, data: { session_id: "al1", status: "pending", poll_url: "/x", credits_charged: 0 }, wallet: null }),
  getAlignment: async () => ({ ok: true, data: st.read, wallet: null }),
  recomputeAlignment: async (_id: string, text: string) => {
    st.calls.push(["draft", text]);
    return { ok: true, data: st.draftReply, wallet: null };
  },
  createAlignmentPatch: async () => {
    st.calls.push(["patch"]);
    if (st.patchGate) await st.patchGate;
    return { ok: true, data: { content_after: "## SOC 2", preconditions: [], requires_human_review: false, review_reason: null }, wallet: null };
  },
}));
vi.mock("@/lib/api/errors", () => ({
  isDemoData: () => false,
  unwrap: (r: { ok: boolean; data?: unknown; error?: { message: string } }) => {
    if (!r.ok) throw new Error(r.error!.message);
    return r.data;
  },
}));

const CAVEAT = "c";
const payload = (o: Record<string, unknown> = {}) => ({
  alignment_id: "al1", target_url: "https://acme.com/p", prompt_cluster: { cluster_id: "c1", label: "CRM", prompt_count: 3, engines: ["chatgpt"] },
  embedding: { model: "m", dims: 3, storage: "halfvec" }, centroid: { source_passage_count: 20, source_domains: ["g2.com"], built_at: "2026-10-01T00:00:00Z" },
  alignment: { baseline: 0.5, current: 0.55, target_band: [0.6, 0.8], percentile_vs_cited_docs: 40 }, coverage: { required_nodes: 5, present_nodes: 2, coverage_ratio: 0.4 },
  content: { chunks: [] }, low_confidence: false, estimate: { method: "m", confidence: "modeled", caveat: CAVEAT }, recommendations: [],
  projection: null, anti_filler_policy: { generation: "disabled", explanation: "No filler." }, status: "ready", status_reason: null, draft_status: "ready", ...o,
});

async function open() {
  Element.prototype.scrollIntoView = () => {};
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <AlignmentWorkbench projectId="p1" ws="w1" />
    </QueryClientProvider>,
  );
  await userEvent.click(await screen.findByRole("button", { name: /open/i }));
  return { box: await screen.findByRole("textbox", { name: /test a change/i }), build: await screen.findByRole("button", { name: /build copy-ready patch/i }) };
}

beforeEach(() => {
  st.calls = [];
  st.patchGate = null;
  st.read = payload();
  st.draftReply = payload();
  Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
});
afterEach(cleanup);

describe("STORY-192 review fixes: the patch matches the draft on screen", () => {
  it("STORY-192 AC5: Build is disabled inside the debounce window and while the recompute is in flight, even when the stored draft is ready", async () => {
    const { box, build } = await open();
    await userEvent.type(box, "edited");
    expect(build).toBeDisabled();
    await userEvent.click(build);
    expect(st.calls.filter((c) => c[0] === "patch")).toHaveLength(0);
    await waitFor(() => expect(st.calls.filter((c) => c[0] === "draft")).toHaveLength(1), { timeout: 3000 });
    await waitFor(() => expect(build).toBeEnabled(), { timeout: 3000 });
  });

  it("STORY-192 AC4: clearing the textarea sends nothing, says so, and leaves Build disabled", async () => {
    const { box, build } = await open();
    await userEvent.type(box, "x");
    await waitFor(() => expect(build).toBeEnabled(), { timeout: 3000 });
    await userEvent.clear(box);
    await new Promise((r) => setTimeout(r, 700));
    expect(st.calls.filter((c) => c[0] === "draft" && c[1] === "")).toHaveLength(0);
    expect(build).toBeDisabled();
    expect(screen.getByText(/paste the page text/i, { selector: "[data-draft-empty]" })).toBeInTheDocument();
  });

  it("STORY-192 AC5: a patch answered after the draft changed is discarded, never offered for the new text", async () => {
    const { box, build } = await open();
    await userEvent.type(box, "one");
    await waitFor(() => expect(build).toBeEnabled(), { timeout: 3000 });
    let release!: () => void;
    st.patchGate = new Promise<void>((r) => (release = r));
    await userEvent.click(build);
    await waitFor(() => expect(st.calls.some((c) => c[0] === "patch")).toBe(true));
    await userEvent.type(box, " two");
    release();
    await new Promise((r) => setTimeout(r, 100));
    expect(screen.queryByRole("button", { name: /copy patch/i })).toBeNull();
  });

  it("STORY-192 AC5: a reopened session that holds a stored draft does not present the live page text as that draft, and Build waits for an edit", async () => {
    st.read = payload({ live_content_md: "LIVE PAGE TEXT", draft_status: "ready" });
    const { box, build } = await open();
    await new Promise((r) => setTimeout(r, 100));
    expect(box).toHaveValue("");
    expect(build).toBeDisabled();
    expect(screen.getByText(/stored draft.*not shown|edit the draft/i)).toBeInTheDocument();
    await userEvent.type(box, "mine");
    await waitFor(() => expect(build).toBeEnabled(), { timeout: 3000 });
    expect(st.calls.filter((c) => c[0] === "draft")).toEqual([["draft", "mine"]]);
  });
});
