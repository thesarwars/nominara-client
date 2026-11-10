import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GeoSection } from "@/components/geo/GeoSection";

/**
 * STORY-192: GET /v1/projects/{id}/geo-insights/alignment serves no pages and no cluster id, so the workbench reads its pages and topics from
 * GET /v1/geo/alignment/targets.
 */
const summary = { slug: "alignment", code: "A1", title: "Semantic alignment", status: "ready", headline: "h", score: 0.61, verdict: "act", lever_rank: 1, minimum: "8 cited passages.", evidence: { passages: 25, cells: 100, window_days: 90 } };
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("analysis=alignment") }));
vi.mock("@/components/project/useProject", () => ({ useProject: () => ({ slug: "acme", project: { id: "p1", slug: "acme", name: "Acme", root_domain: "acme.com" }, ws: "w1" }) }));
vi.mock("@/lib/api/analytics", () => ({ getGeoDigest: async () => ({ ok: true, data: { analyses: [summary], evidence: { passages: 25, cells: 100 }, needs: "" }, wallet: null }) }));
vi.mock("@/lib/api/geo", () => ({ listAlignmentTargets: async () => ({ ok: true, data: { project_id: "p1", clusters: [{ cluster_id: "c1", label: "Pricing topic", prompt_count: 2 }], pages: [{ target_url: "https://acme.com/pricing", sources: ["project_root"] }], sessions: [], corpus: { passages: 25, domains: ["g2.com"] }, credits_charged: 0 }, wallet: null }), getGeoAnalysis: async () => ({ ok: true, data: { summary, detail: { slug: "alignment" }, actions: [] }, wallet: null }) }));
vi.mock("@/lib/api/errors", () => ({ isDemoData: () => false, unwrap: (r: { ok: boolean; data?: unknown; error?: { message: string } }) => { if (!r.ok) throw new Error(r.error!.message); return r.data; } }));
vi.mock("@/components/shell/useShell", () => ({ useShell: () => ({ ents: { data: { entitlements: { "optimizer.enabled": { value: true, live: true } } } } }) }));
vi.mock("@/components/geo/GeoActions", () => ({ GeoActions: () => null }));
afterEach(cleanup);

describe("STORY-192 AC1: alignment opens on the served targets, with no demo-only gate", () => {
  it("STORY-192 AC1: the analysis detail carries no page list, and the workbench still offers the served pages and topics", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <GeoSection />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("/pricing")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^open/i })).toBeEnabled();
    expect(screen.queryByText(/isn.t available yet|not available yet/i)).toBeNull();
    expect(screen.queryByText(/not enough evidence to report/i)).toBeNull();
  });
});
