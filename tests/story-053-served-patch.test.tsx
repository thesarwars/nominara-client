import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuxFinding, AuxPatch } from "@/lib/api/contract";
import { patchView } from "@/lib/api/patch-view";
import { PATCHES } from "@/lib/demo/aux";
import type { DemoAuxFinding } from "@/lib/demo/models";
import type { DemoProject } from "@/lib/demo/state";
import { toWireFinding } from "@/lib/demo/wire";

/**
 * STORY-053: an AUX finding serves its copy-ready patch as `patch` (the Patch schema: patch_id, kind,
 * target_url, content_after, preconditions, free, credits_charged 0, ...). The demo produces that
 * value, and the UI reads it where it shows one.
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

const demoProject = { id: "p1", rootDomain: "acme.test", name: "Acme" } as unknown as DemoProject;
const demoFinding = (rule: "AUX-R-001" | "AUX-R-014"): DemoAuxFinding =>
  ({
    finding_id: "f1", rule_code: rule, title: "featureList absent or thin", category: "crawler_access", severity: "high", status: "open", consequence: "c", url: "https://acme.test/", selector: null, affected_pages: 1,
    measured: "m", threshold: "t", evidence: "e", auto_fixable: true, fix: "do it", patch: PATCHES[rule]!(demoProject), impact_score: 50, links: [], first_detected_at: "2026-09-20T00:00:00Z", last_seen_at: "2026-10-01T00:00:00Z",
    resolved_at: null, wont_fix: null, task_id: null,
  }) as unknown as DemoAuxFinding;

// The members of the generated Patch schema (@nominara/client dist/types.d.ts, `getAuxPatch` 200 `data`, and `patch` on an AUX finding),
// copied by hand: when the API adds or drops a member, this list and `toWirePatch` change together, and the `(keyof AuxPatch)[]` annotation fails typecheck on a name the schema no longer has.
const SERVED_PATCH_KEYS: (keyof AuxPatch)[] = [
  "patch_id", "finding_id", "project_id", "rule_code", "kind", "target_url", "content_before_hash", "content_after", "unified_diff", "jsonld_blocks", "reversal", "preconditions",
  "explanation", "derivation", "requires_human_review", "review_reason", "risk_flags", "page_matches", "earlier_patch_ids", "free", "credits_charged", "created_at",
];

describe("STORY-053: the demo serves a conforming patch on an AUX finding", () => {
  it("STORY-053-A: the wire finding's patch has exactly the served Patch members, free and 0 credits", () => {
    const wire = toWireFinding(demoFinding("AUX-R-001"), demoProject, "a1", "aux-rules@1");
    const patch = wire.patch!;
    expect(Object.keys(patch).sort()).toEqual([...SERVED_PATCH_KEYS].sort());
    expect(patch).toMatchObject({ kind: "robots", free: true, credits_charged: 0, finding_id: "f1", project_id: "p1", rule_code: "AUX-R-001", target_url: "https://acme.test/robots.txt" });
    expect(patch.content_after).toContain("User-agent: GPTBot");
    expect(patch.preconditions.length).toBeGreaterThan(0);
  });

  it("STORY-053-B: a JSON-LD patch carries its parsed block, and a human-review patch carries its reason and a risk flag", () => {
    const patch = toWireFinding(demoFinding("AUX-R-014"), demoProject, "a1", "aux-rules@1").patch!;
    expect(patch.kind).toBe("jsonld");
    expect(patch.jsonld_blocks).toEqual([JSON.parse(patch.content_after)]);
    expect(patch.requires_human_review).toBe(true);
    expect(patch.review_reason).toMatch(/featureList/);
    expect(patch.risk_flags.length).toBeGreaterThan(0);
  });

  it("STORY-053-C: a finding with no patch serves patch null", () => {
    expect(toWireFinding({ ...demoFinding("AUX-R-001"), patch: null }, demoProject, "a1", "aux-rules@1").patch).toBeNull();
  });
});

describe("STORY-053: the UI reads the served patch", () => {
  it("STORY-053-D: patchView maps the served members the block shows: content_after is the content, target_url the target", () => {
    const patch = toWireFinding(demoFinding("AUX-R-001"), demoProject, "a1", "aux-rules@1").patch!;
    expect(patchView(patch)).toMatchObject({ patch_id: patch.patch_id, kind: "robots", target: "https://acme.test/robots.txt", content: patch.content_after, content_before_hash: patch.content_before_hash, page_matches: true, requires_human_review: false });
  });

  it("STORY-053-E: a null served explanation is an empty string, never the word 'null'", () => {
    const patch = { ...toWireFinding(demoFinding("AUX-R-001"), demoProject, "a1", "aux-rules@1").patch!, explanation: null };
    expect(patchView(patch).explanation).toBe("");
  });
});

afterEach(cleanup);
const served = toWireFinding(demoFinding("AUX-R-014"), demoProject, "a1", "aux-rules@1");
const audit = {
  audit_id: "a1", project_id: "p1", trigger: "scheduled", scope: "domain_root", status: "completed", started_at: null, completed_at: "2026-10-01T10:00:00Z", created_at: "2026-10-01T10:00:00Z",
  pages_crawled: 12, pages_failed: 0, aux_score: 64, capped: false, delta: null, rule_version: "aux-rules@1",
  categories: [{ category: "crawler_access", weight: 0.28, subscore: 60 }], excluded_rules: [], findings: { critical: 0, high: 1, medium: 0, low: 0 }, llms_txt_present: null, sitemap_url_count: null,
};
vi.mock("@/lib/api/aux", async (orig) => ({
  ...(await orig<object>()),
  getLatestAudit: async () => ({ ok: true, data: [audit], wallet: null }),
  listFindings: async () => ({ ok: true, data: [served satisfies AuxFinding], wallet: null }),
}));

import { AuxSection } from "@/components/aux/AuxSection";

describe("STORY-053: the AUX Health row shows the served patch", () => {
  it("STORY-053-F: Copy patch · free opens the served content_after, its review warning and its precondition hash", async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AuxSection />
      </QueryClientProvider>,
    );
    const row = (await screen.findByText(/featureList absent or thin/)).closest("li")!;
    fireEvent.click(within(row).getByRole("button", { name: /copy patch/i }));
    expect(within(row).getByText(/"featureList"/)).toBeTruthy();
    expect(within(row).getByText(/featureList values are taken verbatim/)).toBeTruthy();
    expect(within(row).getByText(served.patch!.content_before_hash)).toBeTruthy();
  });
});
