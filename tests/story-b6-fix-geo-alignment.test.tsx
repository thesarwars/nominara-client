import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GeoSection } from "@/components/geo/GeoSection";

/**
 * Review fix (STORY-192): GET /v1/projects/{id}/geo-insights/alignment serves no pages and no cluster id (GeoService.detailFor has no
 * alignment branch), so the workbench has nothing to open. That is said plainly; it is not the "not enough evidence" state.
 */
const summary = { slug: "alignment", code: "A1", title: "Semantic alignment", status: "ready", headline: "h", score: 0.61, verdict: "act", lever_rank: 1, minimum: "8 cited passages.", evidence: { passages: 25, cells: 100, window_days: 90 } };
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("analysis=alignment") }));
vi.mock("@/components/project/useProject", () => ({ useProject: () => ({ slug: "acme", project: { id: "p1", slug: "acme", name: "Acme", root_domain: "acme.com" }, ws: "w1" }) }));
vi.mock("@/lib/api/analytics", () => ({ getGeoDigest: async () => ({ ok: true, data: { analyses: [summary], evidence: { passages: 25, cells: 100 }, needs: "" }, wallet: null }) }));
vi.mock("@/lib/api/geo", () => ({ getGeoAnalysis: async () => ({ ok: true, data: { summary, detail: { slug: "alignment" }, actions: [] }, wallet: null }) }));
vi.mock("@/components/geo/GeoActions", () => ({ GeoActions: () => null }));
afterEach(cleanup);

describe("STORY-192 review fix: alignment on an API that does not list pages", () => {
  it("STORY-192 AC1: the workbench says the page list is not served yet, offers no Open, and does not claim missing evidence", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <GeoSection />
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/isn.t available yet|not available yet/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^open/i })).toBeNull();
    expect(screen.queryByText(/not enough evidence to report/i)).toBeNull();
  });
});
