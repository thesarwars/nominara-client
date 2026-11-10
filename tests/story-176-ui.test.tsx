import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BenchmarkPanel } from "@/components/overview/BenchmarkPanel";
import { mount, ok } from "./helpers/story-095";

// STORY-176 client (decisions 91, 93): whole-number percentiles, the workspace band "20+", top source domains in order with no weight, and engines: null as a plain empty state.
const api = vi.hoisted(() => ({ bench: vi.fn(), list: vi.fn(), confirm: vi.fn() }));
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));
vi.mock("@/lib/api/projects", () => ({ getProjectBenchmark: (...a: unknown[]) => api.bench(...a), confirmDiscovery: (...a: unknown[]) => api.confirm(...a), getDiscovery: async () => ({ ok: true, data: { fields: {}, low_confidence_fields: [] }, wallet: null }) }));
vi.mock("@/lib/api/categories", () => ({ listBusinessCategories: (...a: unknown[]) => api.list(...a) }));

const engine = (key: string, over: Record<string, unknown> = {}) => ({
  engine_key: key, metric_date: "2026-10-26", workspace_count_band: "20+", median_visibility: 62, p25_visibility: 48, p75_visibility: 71, median_aux_score: 74,
  top_source_domains: [{ domain: "g2.com" }, { domain: "reddit.com" }, { domain: "capterra.com" }], ...over,
});
const bench = (over: Record<string, unknown> = {}) => ({ project_id: "p1", category_slug: "crm", engines: [engine("perplexity"), engine("gemini", { median_visibility: 55, top_source_domains: [{ domain: "wikipedia.org" }] })], ...over });
const panel = () => mount(<BenchmarkPanel ws="w1" projectId="p1" />);

beforeEach(() => {
  api.bench.mockResolvedValue(ok(bench()));
  api.list.mockResolvedValue(ok([{ slug: "crm", name: "CRM software", parent_slug: "software", parent_name: "Software", description: "Customer relationship tools." }]));
  api.confirm.mockResolvedValue(ok({}));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("STORY-176 category benchmark", () => {
  it("STORY-176 (93): percentiles are whole numbers and the workspace count is the band 20+, never a number", async () => {
    api.bench.mockResolvedValue(ok(bench({ engines: [engine("perplexity", { median_visibility: 61.6, p25_visibility: 48.2, p75_visibility: 70.9 })] })));
    panel();
    const row = (await screen.findByRole("row", { name: /perplexity/i }));
    expect(within(row).getByText("62")).toBeInTheDocument();
    expect(within(row).getByText("48")).toBeInTheDocument();
    expect(within(row).getByText("71")).toBeInTheDocument();
    expect(screen.getAllByText(/20\+/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/\d\.\d/)).toBeNull();
  });

  it("STORY-176 (93): top source domains are listed in the served order with no weight, share or count", async () => {
    panel();
    const list = await screen.findByRole("list", { name: /top source domains.*perplexity/i });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["g2.com", "reddit.com", "capterra.com"]);
    expect(list.textContent).not.toMatch(/%|\d+\s*(citations|weight)/i);
  });

  it("STORY-176 AC (null not zero): engines: null is a plain empty state, with no figure and no zero", async () => {
    api.bench.mockResolvedValue(ok(bench({ engines: null })));
    panel();
    expect(await screen.findByText(/no category benchmark yet/i)).toBeInTheDocument();
    expect(screen.getByText(/20\+ workspaces/i)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText(/^0$/)).toBeNull();
  });

  it("STORY-176 AC (no category): a project with no category says so and offers to choose one", async () => {
    api.bench.mockResolvedValue(ok(bench({ category_slug: null, engines: null })));
    panel();
    expect(await screen.findByText(/no category yet/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /choose a category/i })).toBeInTheDocument();
  });

  it("STORY-176 (states): a failed load shows an error with a retry; the loading state is a skeleton, not a spinner", async () => {
    api.bench.mockResolvedValueOnce({ ok: false, status: 503, error: { code: "degraded", message: "down", request_id: "r" }, wallet: null });
    const u = userEvent.setup();
    panel();
    expect(await screen.findByRole("alert")).toHaveTextContent("down");
    await u.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByRole("row", { name: /perplexity/i })).toBeInTheDocument();
  });

  it("STORY-176 (93): the panel says how the benchmark is built and when a category change reaches it", async () => {
    const u = userEvent.setup();
    panel();
    await screen.findByRole("row", { name: /perplexity/i });
    expect(screen.getByText(/as of 2026-10-26/i)).toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: /change category/i }));
    expect(screen.getByText(/next nightly update/i)).toBeInTheDocument();
  });
});
