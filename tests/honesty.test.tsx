import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Delta, SentimentPill } from "@/components/metrics";
import { ToolsStrip } from "@/components/command-center/ToolsStrip";
import { growthMapCsv } from "@/components/overview/GrowthMapPanel";
import { resolveLocal } from "@/lib/command/grammar";
import { creditTone, limitTone, requiresConfirmation } from "@/lib/credits/escalation";
import { priceLabel } from "@/lib/credits/schedule";
import { fmtInt, fmtPct, fmtScore, sentimentBand } from "@/lib/format";
import { personaDefaults } from "@/lib/persona";

describe("ui-ux §4 honesty rules", () => {
  it("absence is not zero: null renders —, a real zero renders 0", () => {
    expect(fmtScore(null)).toBe("—");
    expect(fmtPct(null)).toBe("—");
    expect(fmtInt(undefined)).toBe("—");
    expect(fmtPct(0)).toBe("0%");
    expect(fmtScore(0)).toBe("0.0");
  });

  it("NFR-UI-07: no trend arrow at low confidence, and none for a null delta", () => {
    const { container: a } = render(<Delta value={4.2} confidence="low" />);
    expect(a).toBeEmptyDOMElement();
    const { container: b } = render(<Delta value={null} confidence="high" />);
    expect(b).toBeEmptyDOMElement();
    render(<Delta value={-2.4} confidence="high" />);
    expect(screen.getByText("−2.4")).toBeInTheDocument();
  });

  it("NFR-UI-02: sentiment is colour + glyph + word, with the documented bands", () => {
    expect(sentimentBand(70)).toBe("positive");
    expect(sentimentBand(69.9)).toBe("neutral");
    expect(sentimentBand(45)).toBe("neutral");
    expect(sentimentBand(44.9)).toBe("negative");
    render(<SentimentPill score={78} />);
    expect(screen.getByText("Positive")).toBeInTheDocument();
    const { container } = render(<SentimentPill score={null} />);
    expect(container).toHaveTextContent("—");
  });
});

describe("credits (plans-and-entitlements §4, §7)", () => {
  it("a free action says free, never blank (NFR-UI-08, FR-DASH-08)", () => {
    expect(priceLabel(0)).toBe("free");
    expect(priceLabel(1)).toBe("1 credit");
    expect(priceLabel(500)).toBe("500 credits");
    render(<ToolsStrip available={1462} />);
    expect(screen.getAllByText(/free/).length).toBeGreaterThanOrEqual(3);
  });

  it("escalation thresholds: >25, >10% of balance, multi-project, floor 50, zero-project tier", () => {
    expect(requiresConfirmation({ debit: 10, available: 1000, zeroProjectTier: false })).toBe(false);
    expect(requiresConfirmation({ debit: 26, available: 1000, zeroProjectTier: false })).toBe(true);
    expect(requiresConfirmation({ debit: 20, available: 150, zeroProjectTier: false })).toBe(true);
    expect(requiresConfirmation({ debit: 5, available: 1000, projectCount: 2, zeroProjectTier: false })).toBe(true);
    expect(requiresConfirmation({ debit: 5, available: 54, zeroProjectTier: false })).toBe(true);
    expect(requiresConfirmation({ debit: 1, available: 60, zeroProjectTier: true })).toBe(true);
    expect(requiresConfirmation({ debit: 0, available: 0, zeroProjectTier: true })).toBe(false);
  });

  it("credit chip: amber below 25% of the grant, red below 10%; limits amber at 90%", () => {
    expect(creditTone(800, 3000)).toBe("normal");
    expect(creditTone(700, 3000)).toBe("amber");
    expect(creditTone(250, 3000)).toBe("red");
    expect(limitTone(225, 250)).toBe("amber");
    expect(limitTone(187, 250)).toBe("normal");
  });
});

describe("command bar grammar (FR-CMD-02/04/05)", () => {
  const ctx = {
    projects: [{ id: "p1", slug: "hubspot-crm", name: "HubSpot CRM" }],
    zeroProjectTier: false,
    canCreateProject: { ok: false, reason: "Create project — requires project:create" },
    deepScanPrice: 500,
  };
  it("resolves navigation and actions locally, with the mutating action marked", () => {
    const r = resolveLocal("run deep scan on hubspot", ctx);
    expect(r.resolved).toBe(true);
    expect(r.actions[0]?.mutating?.credits).toBe(500);
  });
  it("shows a forbidden action disabled with its reason, not hidden", () => {
    const r = resolveLocal("create project", ctx);
    expect(r.actions.find((a) => a.id === "new-project")?.disabledReason).toMatch(/requires/);
  });
  it("leaves unknown input unresolved, for an explicit priced server parse", () => {
    expect(resolveLocal("zzqx", ctx).resolved).toBe(false);
  });
});

describe("persona defaults (page-inventory §2 step 2)", () => {
  it("agency → white-label nav; technical → AUX landing; comms → sentiment alerts; skip → mixed", () => {
    expect(personaDefaults({ org_type: "agency", volume: "2_5", focus: "mixed", skipped: false }).whiteLabelNav).toBe(true);
    expect(personaDefaults({ org_type: "in_house", volume: "one", focus: "technical_seo", skipped: false }).projectLandingTab).toBe("aux");
    expect(personaDefaults({ org_type: "in_house", volume: "one", focus: "corporate_pr", skipped: false }).sentimentAlerts).toBe(true);
    expect(personaDefaults({ org_type: null, volume: null, focus: null, skipped: true })).toEqual({ whiteLabelNav: false, projectLandingTab: "overview", sentimentAlerts: false });
  });
});

describe("methodology travels with the number (ui-ux §4)", () => {
  it("every export carries data-through, engines, timeframe, sample size, live ratio and scoring version", () => {
    const csv = growthMapCsv(
      {
        granularity: "day",
        timeframe: { from: "2026-09-07", to: "2026-10-06", timezone: "UTC" },
        series: [{ series_id: "brand", label: "HubSpot CRM", entity_type: "brand", color_role: "primary", points: [{ d: "2026-10-06", visibility_score: 72.7, sov: 0.33, cells: 40, live_ratio: 0.7 }], data_source: "demo" }],
        engines: [{ engine_key: "perplexity", data_source: "demo" }],
        milestones: [],
        annotations: { data_gaps: [], cadence_changes: [], scoring_version_changes: [] },
        summary: { visibility_start: null, visibility_end: null, visibility_delta: null, best_engine: null, worst_engine: null, competitor_gap_start: null, competitor_gap_end: null },
        point_count: 1,
      },
      { dataThrough: "2026-10-06", engines: "Perplexity", timeframe: "30d", sampleSize: 1182, liveRatio: 0.7, scoringVersion: "v1" },
    );
    for (const label of ["Data through", "Engines", "Timeframe", "Sample size", "Live-capture ratio", "Scoring version"]) expect(csv).toContain(label);
  });
});
