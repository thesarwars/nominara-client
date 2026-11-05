import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * STORY-094 FR-AX-UI-06 (scenario 10). The priced control takes its figure from the API's preview
 * (decision 39), mocked here.
 */
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "demo", IS_DEMO: true }));
const project = { id: "p1", slug: "acme", name: "Acme", prompts_active: 5, status: "active" };
const q = (data: unknown) => ({ data, isLoading: false, isError: false });
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({ me: q({ active_workspace_id: "w1", timezone: "UTC" }), ws: "w1", ents: q({ plan_key: "business", entitlements: {} }), wallet: q({ available: 100 }), projects: q([project]), zeroProjectTier: false, projectsMax: 10 }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/p/acme/aux",
  useSearchParams: () => new URLSearchParams(""),
  useParams: () => ({ project: "acme" }),
}));
const audit = {
  audit_id: "a1", project_id: "p1", trigger: "scheduled", scope: "domain_root", status: "completed", started_at: null, completed_at: "2026-10-01T10:00:00Z", created_at: "2026-10-01T10:00:00Z",
  pages_crawled: 12, pages_failed: 0, aux_score: 64, capped: false, delta: null, rule_version: "aux-rules@1", categories: [], excluded_rules: [], findings: { critical: 0, high: 0, medium: 0, low: 0 }, llms_txt_present: null, sitemap_url_count: null,
  manual_price: { credits: 12, pages: 12 }, next_scheduled_at: "2026-10-08T00:00:00Z",
};
vi.mock("@/lib/api/aux", async (orig) => ({
  ...(await orig<object>()),
  previewAudit: async () => ({ ok: true, data: { credits: 12, requested_scope: "key_pages", credits_charged: 0 }, wallet: null }),
  getLatestAudit: async () => ({ ok: true, data: [audit], wallet: null }),
  listFindings: async () => ({ ok: true, data: [], wallet: null }),
}));
vi.mock("@/lib/api/projects", async (orig) => ({ ...(await orig<object>()), getRenderingQuality: async () => ({ ok: true, data: null, wallet: null }) }));
import { AuxSection } from "@/components/aux/AuxSection";

afterEach(cleanup);
describe("STORY-094 AUX re-audit price", () => {
  it("STORY-094-S10 FR-AX-UI-06: the manual re-audit shows its credit cost on the control, and the next scheduled audit is labelled free", async () => {
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AuxSection /></QueryClientProvider>);
    // the figure arrives from the preview after the audit loads
    const btn = await screen.findByRole("button", { name: /re-audit — 12 credits/i });
    expect(btn.textContent).toMatch(/12 credits/);
    expect(screen.getByText(/Next scheduled audit .* · free/)).toBeTruthy();
  });
});
