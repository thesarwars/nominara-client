import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Checkpoint 3, lane fe-b: the screens on the served wire shapes. Only what the API serves is drawn:
 * a member the wire lacks (price, fix, patch, impact) is absent, never invented; null is a dash, not 0.
 */
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));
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
  pages_crawled: 12, pages_failed: 0, aux_score: 64, capped: false, delta: null, rule_version: "aux-rules@1",
  categories: [{ category: "crawler_access", weight: 0.28, subscore: 60 }], excluded_rules: [], findings: { critical: 0, high: 1, medium: 0, low: 0 }, llms_txt_present: null, sitemap_url_count: null,
};
const finding = {
  finding_id: "f1", audit_id: "a1", project_id: "p1", rule_code: "AUX-R-020", title: "Main-content ratio low", category: "context_fitness", severity: "high", status: "open",
  consequence: null, url: null, affected_pages: 3, measured_value: null, threshold_value: 0.4,
  evidence: { selector: "main", snippet: null, measured: null, expected: null }, auto_fixable: false, requires_human_review: false, wont_fix: null,
  first_detected_at: "2026-09-20T00:00:00Z", last_detected_at: "2026-10-01T00:00:00Z", resolved_at: null, regressed_at: null, occurrence_count: 1, rule_version: "aux-rules@1", task_id: null,
};
vi.mock("@/lib/api/aux", async (orig) => ({
  ...(await orig<object>()),
  getLatestAudit: async () => ({ ok: true, data: [audit], wallet: null }),
  listFindings: async () => ({ ok: true, data: [finding], wallet: null }),
}));

import { AuxSection } from "@/components/aux/AuxSection";
import { DisplacementCard } from "@/components/competitors/DisplacementCard";
import type { Displacement } from "@/lib/api/contract";

afterEach(cleanup);
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

describe("FE-B aux on the served shape", () => {
  it("FE-B-UI-1: without a served price the re-audit says it is not available; no figure is invented", async () => {
    wrap(<AuxSection />);
    const btn = await screen.findByRole("button", { name: /re-audit/i });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    expect(btn.textContent).toMatch(/not available yet/i);
    expect(screen.queryByText(/credits/i)).toBeNull();
  });

  it("FE-B-UI-2: a finding with a null measured value shows a dash, not 0; no fix, patch or impact is drawn that the API did not serve", async () => {
    wrap(<AuxSection />);
    const row = (await screen.findByText("Main-content ratio low")).closest("li")!;
    const measured = within(row).getByText("Measured").nextElementSibling!;
    expect(measured.textContent).toBe("—");
    expect(within(row).getByText("Threshold").nextElementSibling!.textContent).toBe("0.4");
    expect(within(row).queryByText("Fix")).toBeNull();
    expect(within(row).queryByTitle("Impact score")).toBeNull();
    expect(within(row).queryByText(/copy patch/i)).toBeNull();
  });

  it("FE-B-UI-3: creating a task from a finding is disabled and says why while the route is unserved", async () => {
    wrap(<AuxSection />);
    const row = (await screen.findByText("Main-content ratio low")).closest("li")!;
    const create = within(row).getByRole("button", { name: /create task/i }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    expect(create.textContent).toMatch(/not available yet/i);
  });
});

const displacement: Displacement = {
  id: "d1", project_id: "p1", prompt_id: "pr1", engine_key: "gemini", detected_at: "2026-10-01T10:00:00Z", kind: "presence_lost", before_result_id: "r0", after_result_id: "r1",
  before_position: 2, after_position: null, before_position_class: "ranked", after_position_class: null,
  takers: [{ entity_label: "Rival", entity_id: null, is_tracked: true, position: 1, prominence: 0.9, position_class: "recommendation", citations: [] }],
  citation_gap: [{ url: "https://g2.com/x", domain: "g2.com", source_class: "review_marketplace", held_by: ["Rival"], brand_present: false }],
  concept_gap: [{ concept: "SOC 2", prevalence: 0.7, evidence_url: "https://acme.test/security" }],
  impact_score: 80, recovered_at: null, dismissed_at: null, task_id: null, recovery_task_count: 3, data_source: "live",
};

describe("FE-B displacement card on the served shape", () => {
  const card = (planAvailable: boolean, promptText: string | null) =>
    wrap(<DisplacementCard d={displacement} promptText={promptText} slug="acme" highlighted={false} planCreated={false} planAvailable={planAvailable} busy={false} timeZone="UTC" onPlan={() => undefined} onCompare={() => undefined} onDismiss={() => undefined} />);

  it("FE-B-UI-4: the recovery plan control is disabled and names the reason while the API does not serve it", () => {
    card(false, "best crm");
    const b = screen.getByRole("button", { name: /recovery plan/i }) as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(b.textContent).toMatch(/not available yet/i);
  });

  it("FE-B-UI-5: absent from the answer reads 'absent'; the prompt words appear only when the prompt list supplied them", () => {
    const { rerender } = card(true, null);
    expect(screen.getByText(/absent/)).toBeTruthy();
    expect(screen.queryByText(/best crm/)).toBeNull();
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <DisplacementCard d={displacement} promptText="best crm" slug="acme" highlighted={false} planCreated={false} planAvailable busy={false} timeZone="UTC" onPlan={() => undefined} onCompare={() => undefined} onDismiss={() => undefined} />
      </QueryClientProvider>,
    );
    expect(screen.getByText(/best crm/)).toBeTruthy();
  });
});
