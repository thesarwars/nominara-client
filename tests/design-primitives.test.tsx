import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ActionItems } from "@/components/command-center/ActionItems";
import { CostButton } from "@/components/cost/CostButton";
import { EntitlementGate } from "@/components/cost/EntitlementGate";
import { ShortfallPanel } from "@/components/cost/ShortfallPanel";
import { BlendedInline, BlendedScore, MetricLabel, ProjectBlend } from "@/components/metrics";
import { ReportPreview } from "@/components/reports/ReportPreview";
import { PortalFrame, PortalKpis } from "@/components/portal/PortalFrame";
import { Sparkline } from "@/components/metrics/Sparkline";
import { MatrixCell } from "@/components/prompts/MatrixCell";
import { DensityToggle } from "@/components/ui/DensityToggle";
import { EngineRow } from "@/components/tools/RunResult";
import type { ActionItem, MatrixCell as Cell, Scorecards } from "@/lib/api/contract";
import type { ScanEngineResult } from "@/lib/api/pending";
import { BLEND_WITHHELD_COPY, METRIC_COPY } from "@/lib/copy/metrics";
import { effectiveDensity } from "@/lib/design/density";
import { fmtDateTime, fmtInt, fmtScore, fmtUtc } from "@/lib/format";
import { useWorkspaceStore } from "@/lib/stores/useWorkspaceStore";

afterEach(cleanup);
const ROOT = join(__dirname, "..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");

type Engine = Scorecards["engines"][number];
const engine = (over: Partial<Engine> = {}): Engine => ({ engine_key: "gemini", display_name: "Gemini", visibility_score: 61.2, visibility_delta: 2, confidence: "high", ...over }) as Engine;
const blended = (over: Partial<Scorecards["blended"]> = {}) => ({ visibility_score: 58.4, visibility_delta: 1.5, confidence: "high", measured_cells: 120, data_source: "live", ...over }) as Scorecards["blended"];

describe("STORY-087 scenario 9 / Honesty AC3: the blend cannot be rendered without the per-engine set", () => {
  it("STORY-087 scenario 9: the blend renders WITH every engine's own score beside it", () => {
    render(<BlendedScore blended={blended()} engines={[engine(), engine({ engine_key: "perplexity", display_name: "Perplexity", visibility_score: null })]} timeframe="30d" />);
    const tile = screen.getByTestId("blended-score");
    expect(within(tile).getByText("58.4")).toBeInTheDocument();
    const parts = within(tile).getByRole("list", { name: /per engine/i });
    expect(within(parts).getByText(/Gemini/)).toBeInTheDocument();
    expect(within(parts).getByText("61.2")).toBeInTheDocument();
    // an engine with no measurement is a dash, never 0.0
    expect(within(parts).getByText(/Perplexity/).closest("li")).toHaveTextContent("—");
    expect(parts.textContent).not.toMatch(/\b0\.0\b/);
  });

  it("STORY-087 scenario 9: omitting the per-engine set, or passing an empty one, is a type error", () => {
    // @ts-expect-error the blend requires the per-engine set
    const missing = <BlendedScore blended={blended()} timeframe="30d" />;
    // @ts-expect-error an empty set is not a set: the prop is a non-empty tuple
    const empty = <BlendedScore blended={blended()} engines={[]} timeframe="30d" />;
    expect([missing, empty]).toHaveLength(2);
  });

  it("STORY-087 scenario 8 / Honesty AC2: a low-confidence blend shows no delta, from the component", () => {
    render(<BlendedScore blended={blended({ confidence: "low", visibility_delta: 9 })} engines={[engine()]} timeframe="30d" />);
    expect(within(screen.getByTestId("blended-score")).queryByText(/\+9\.0/)).toBeNull();
  });

  it("STORY-087 scenario 7 / Honesty AC1: a null blend is a dash, never 0.0", () => {
    render(<BlendedScore blended={blended({ visibility_score: null, visibility_delta: null })} engines={[engine({ visibility_score: null })]} timeframe="30d" />);
    const tile = screen.getByTestId("blended-score");
    expect(within(tile).getAllByText("—").length).toBeGreaterThanOrEqual(2);
    expect(tile.textContent).not.toMatch(/\b0\.0\b/);
  });
});

describe("STORY-087 scenario 10 / Honesty AC4: a cached value shows its true capture age", () => {
  const cell: Cell = {
    engine_key: "gemini", result_id: "r1", status: "skipped", error_code: null, captured_at: "2026-10-08T10:00:00Z", last_success_at: null, cache_layer: "l1",
    brand_present: true, brand_rank_position: 2, sov: 0.4, sentiment_label: "neutral", cache_age_ms: 3 * 3_600_000, data_source: "live",
  };
  it("STORY-087 scenario 10: the matrix cell states the cache age and titles itself with its own captured_at, not the run time", () => {
    render(<MatrixCell cell={cell} timeZone="UTC" onOpen={() => undefined} />);
    const b = screen.getByRole("button", { name: /cached 3h/ });
    expect(b).toHaveAttribute("title", `Captured ${fmtDateTime("2026-10-08T10:00:00Z", "UTC")}`);
    expect(b.getAttribute("title")).not.toMatch(/2026-10-2|Oct 2[0-9]/);
  });
  it("STORY-087 scenario 10: a tool result measures the age against the scan, from the answer's captured_at", () => {
    const r = {
      engine: "gemini", status: "ok", cache_layer: "l2", captured_at: "2026-10-08T10:00:00Z", latency_ms: 40, brand_present: true, rank_position: 1, sov: 0.5, sentiment: null, excerpt: null, citations: [], error: null,
    } as unknown as ScanEngineResult;
    render(<ul><EngineRow r={r} at="2026-10-08T15:30:00Z" /></ul>);
    expect(screen.getByText(/cached 6h old/)).toBeInTheDocument();
  });
});

describe("STORY-087 scenario 11 / Honesty AC5: a single-sample figure carries the approximation marker and the not-tracked chip", () => {
  it("STORY-087 scenario 11: the tool result renders ≈ before the share and the 'not tracked' chip is the shared one", () => {
    const r = { engine: "gemini", status: "ok", cache_layer: "live", captured_at: "2026-10-08T10:00:00Z", latency_ms: 800, brand_present: true, rank_position: 1, sov: 0.254, sentiment: null, excerpt: null, citations: [], error: null } as unknown as ScanEngineResult;
    render(<ul><EngineRow r={r} at="2026-10-08T10:00:01Z" /></ul>);
    expect(screen.getByText(/SoV ≈ 25\.4%/)).toBeInTheDocument();
    expect(src("components/tools/shared.tsx")).toMatch(/not tracked/);
  });
  it("STORY-087 scenario 11: an absent single-sample share is a dash, never ≈ 0%", () => {
    const r = { engine: "gemini", status: "ok", cache_layer: "live", captured_at: "2026-10-08T10:00:00Z", latency_ms: 800, brand_present: false, rank_position: null, sov: null, sentiment: null, excerpt: null, citations: [], error: null } as unknown as ScanEngineResult;
    render(<ul><EngineRow r={r} at="2026-10-08T10:00:01Z" /></ul>);
    expect(screen.getByText(/SoV —/)).toBeInTheDocument();
  });
});

describe("STORY-087 scenario 12 / Honesty AC6: a metric definition lives only in the copy constants", () => {
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  const definitions = Object.values(METRIC_COPY).flatMap((v) => (typeof v === "string" ? [v] : "definition" in v ? [v.definition] : [])).map(norm).filter((s) => s.length >= 40);
  it("STORY-087 scenario 12: no component or route repeats a definition or caveat sentence", () => {
    expect(definitions.length).toBeGreaterThan(8);
    const files = (dir: string): string[] => readdirSync(join(ROOT, dir)).flatMap((n) => (statSync(join(ROOT, dir, n)).isDirectory() ? files(join(dir, n)) : /\.tsx?$/.test(n) ? [join(dir, n)] : []));
    const offenders = [...files("components"), ...files("app")].filter((f) => {
      const text = norm(src(f));
      return definitions.some((d) => text.includes(d));
    });
    expect(offenders).toEqual([]);
  });
  it("STORY-087 scenario 12 (control): the detector sees a pasted definition", () => {
    const d = definitions[0]!;
    expect(norm(`<p>${d}</p>`).includes(d)).toBe(true);
  });
});

describe("STORY-087 Honesty AC7: share_of_voice and category_share define themselves on hover", () => {
  it.each(["share_of_voice", "category_share"] as const)("STORY-087 Honesty AC7: hovering %s opens its definition from the copy constants", async (k) => {
    const user = userEvent.setup();
    render(<MetricLabel k={k} />);
    await user.hover(screen.getByRole("button", { name: METRIC_COPY[k].label }));
    expect(await screen.findByText(METRIC_COPY[k].definition)).toBeInTheDocument();
  });
  it("STORY-087 Honesty AC7: the keyboard opens it too (no hover-only content)", async () => {
    const user = userEvent.setup();
    render(<MetricLabel k="category_share" />);
    await user.tab();
    await user.keyboard("{Enter}");
    expect(await screen.findByText(METRIC_COPY.category_share.definition)).toBeInTheDocument();
  });
  it("STORY-087 Honesty AC7: clicking the label after hovering it keeps the definition open (a mouse user's click is not a dismissal)", async () => {
    const user = userEvent.setup();
    render(<MetricLabel k="share_of_voice" />);
    const label = screen.getByRole("button", { name: METRIC_COPY.share_of_voice.label });
    await user.hover(label);
    await screen.findByText(METRIC_COPY.share_of_voice.definition);
    await user.click(label);
    expect(screen.getByText(METRIC_COPY.share_of_voice.definition)).toBeInTheDocument();
    // once it is open by click, a second click dismisses it as usual
    await user.click(label);
    expect(screen.queryByText(METRIC_COPY.share_of_voice.definition)).toBeNull();
  });
  it("STORY-087 Honesty AC7: the other labels still open on click", async () => {
    const user = userEvent.setup();
    render(<MetricLabel k="presence" />);
    await user.click(screen.getByRole("button", { name: METRIC_COPY.presence.label }));
    expect(await screen.findByText(METRIC_COPY.presence.definition)).toBeInTheDocument();
  });
});

describe("STORY-087 scenario 5 / Tokens AC5: density", () => {
  beforeEach(() => {
    localStorage.clear();
    useWorkspaceStore.setState({ density: null });
  });
  const item = (id: string): ActionItem =>
    ({ id, short_ref: "HUB-1", project_id: "p", project_name: "HubSpot CRM", project_slug: "hubspot-crm", code: "AUX-R-014", title: `Task ${id}`, severity: "high", source: "aux", kind: "technical", impact: 74, effort: "s", primary_action: { kind: "open_task", target: id }, created_at: "2026-10-01T00:00:00Z", project_count: 1, projects: [{ id: "p", name: "HubSpot CRM", slug: "hubspot-crm" }] }) as ActionItem;
  const base = { loading: false, error: null, onRetry: () => undefined } as const;

  it("STORY-087 scenario 5: the matrix and the task list are compact by default; everything else is comfortable", () => {
    expect(effectiveDensity(null, "matrix")).toBe("compact");
    expect(effectiveDensity(null, "tasks")).toBe("compact");
    expect(effectiveDensity(null, "general")).toBe("comfortable");
  });
  it("STORY-087 scenario 5: an explicit choice wins on every surface", () => {
    expect(effectiveDensity("comfortable", "matrix")).toBe("comfortable");
    expect(effectiveDensity("compact", "general")).toBe("compact");
  });
  it("STORY-087 scenario 5: the task list renders compact until the operator toggles it, and the choice persists", async () => {
    const user = userEvent.setup();
    render(<ActionItems {...base} items={[item("a")]} />);
    expect(screen.getByRole("list")).toHaveAttribute("data-density", "compact");
    await user.click(screen.getByRole("button", { name: /comfortable/i }));
    expect(screen.getByRole("list")).toHaveAttribute("data-density", "comfortable");
    expect(JSON.parse(localStorage.getItem("nominara.workspace")!).state.density).toBe("comfortable");
    await user.click(screen.getByRole("button", { name: /compact/i }));
    expect(JSON.parse(localStorage.getItem("nominara.workspace")!).state.density).toBe("compact");
  });
  it("STORY-087 scenario 5: the toggle states the active mode with aria-pressed, not colour", () => {
    render(<DensityToggle surface="matrix" />);
    expect(screen.getByRole("button", { name: /compact/i })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /comfortable/i })).toHaveAttribute("aria-pressed", "false");
  });
  it("STORY-087 scenario 5: the prompt matrix reads the same preference", () => {
    expect(src("components/prompts/PromptsSection.tsx")).toMatch(/useDensity\("matrix"\)/);
    expect(src("components/prompts/PromptsSection.tsx")).toMatch(/<DensityToggle surface="matrix"/);
  });
  it("STORY-087 scenario 5: a v0 store written before density was wired migrates: the old default is dropped, a deliberate 'compact' survives", async () => {
    localStorage.setItem("nominara.workspace", JSON.stringify({ state: { density: "comfortable" }, version: 0 }));
    await act(async () => void (await useWorkspaceStore.persist.rehydrate()));
    expect(useWorkspaceStore.getState().density).toBeNull();
    localStorage.setItem("nominara.workspace", JSON.stringify({ state: { density: "compact" }, version: 0 }));
    await act(async () => void (await useWorkspaceStore.persist.rehydrate()));
    expect(useWorkspaceStore.getState().density).toBe("compact");
  });
});

describe("STORY-087 scenario 18 / Charts AC7: the sparkline has a keyboard-reachable table equivalent", () => {
  it("STORY-087 scenario 18: tabbing to the Values control opens a real table, and a gap is a dash rather than 0", async () => {
    const user = userEvent.setup();
    render(<Sparkline label="Visibility, 30 days" values={[10, null, 12.5]} />);
    expect(screen.queryByRole("table")).toBeNull();
    await user.tab();
    const trigger = screen.getByRole("button", { name: /values/i });
    expect(trigger).toHaveFocus();
    await user.keyboard("{Enter}");
    const table = await screen.findByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(4); // header + 3 days
    expect(within(table).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Day 1", "10.0", "Day 2", "—", "Day 3", "12.5"]);
  });
  it("STORY-087 scenario 18: the chart is also described by its values through aria-describedby (a gap is a dash)", () => {
    render(<Sparkline label="x" values={[1, null, 2]} />);
    const img = screen.getByRole("img", { name: /x/ });
    expect(img.getAttribute("aria-describedby")).toBeTruthy();
    expect(img).toHaveAccessibleDescription(/Day 1\D+1\.0.*Day 2\D+—.*Day 3\D+2\.0/);
  });
  it("STORY-087 scenario 18: Escape closes the table and returns focus to the control", async () => {
    const user = userEvent.setup();
    render(<Sparkline label="x" values={[1, 2]} />);
    await user.tab();
    await user.keyboard("{Enter}");
    await screen.findByRole("table");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByRole("button", { name: /values/i })).toHaveFocus();
  });
});

describe("STORY-087 scenario 14/16 / Charts AC1+AC4: the chart wrapper is the only caller, and the line styles are fixed", () => {
  it("STORY-087 Charts AC1: the Growth Map is a canvas library chart and the sparkline is the lightweight SVG one", () => {
    expect(src("lib/charts/GrowthMapChart.tsx")).toMatch(/import\("uplot"\)/);
    expect(src("components/metrics/Sparkline.tsx")).toMatch(/from "recharts"/);
  });
  it("STORY-087 scenario 15 / Charts AC4: brand solid, competitors dashed, the baseline dotted, and gaps never bridged", async () => {
    const { seriesStyle } = await import("@/lib/charts/seriesStyle");
    expect(seriesStyle("primary").dash).toBeUndefined();
    expect(seriesStyle("comparison").dash).toEqual([6, 4]);
    expect(seriesStyle("baseline").dash).toEqual([2, 3]);
    for (const r of ["primary", "comparison", "baseline"] as const) expect(seriesStyle(r).spanGaps).toBe(false);
    expect(new Set(["primary", "comparison", "baseline"].map((r) => JSON.stringify(seriesStyle(r as "primary").dash))).size).toBe(3);
  });
  it("STORY-087 scenario 16: the Growth Map draws its dashed gap segment from seriesStyle, with spanGaps off", () => {
    const chart = src("lib/charts/GrowthMapChart.tsx");
    expect(chart).toMatch(/seriesStyle\(/);
    expect(chart).not.toMatch(/spanGaps:\s*true/);
    expect(chart).toMatch(/setLineDash\(\[3, 4\]\)/);
  });
});

describe("STORY-087 scenario 19 / Cost AC1-4: the four cost and gate patterns", () => {
  it("STORY-087 scenario 19 (pattern 1): cost is on the control itself", () => {
    render(<CostButton credits={25}>Run scan</CostButton>);
    expect(screen.getByRole("button", { name: "Run scan · 25 credits" })).toBeInTheDocument();
  });
  it("STORY-087 scenario 19 (pattern 2): a free action says free", () => {
    render(<CostButton credits={0}>Open</CostButton>);
    expect(screen.getByRole("button", { name: "Open · free" })).toBeInTheDocument();
  });
  it("STORY-087 scenario 19 (pattern 2, hazard): a price that is not known is not rendered as free", () => {
    render(<CostButton credits={null}>Run</CostButton>);
    const b = screen.getByRole("button", { name: /Run/ });
    expect(b.textContent).not.toMatch(/free/i);
    expect(b).toBeDisabled();
    expect(b.textContent).toMatch(/price unavailable/i);
  });
  it("STORY-087 scenario 19 (pattern 3): the gate is a disabled control that names the plan and links to it, never hidden", () => {
    render(<EntitlementGate plan="growth">Export CSV</EntitlementGate>);
    expect(screen.getByRole("button", { name: "Export CSV" })).toBeDisabled();
    expect(screen.getByText(/Requires the Growth plan/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /see plan comparison/ })).toHaveAttribute("href", "/settings/plan");
  });
  it("STORY-087 scenario 19 (pattern 3): a gate with no known unlocking plan still states a reason", () => {
    render(<EntitlementGate plan={null}>Export CSV</EntitlementGate>);
    expect(screen.getByText(/Not available on your plan/)).toBeInTheDocument();
  });
  it("STORY-087 scenario 19 / Cost AC3 (pattern 4): insufficient balance states the gap, the packs, and that scheduled tracking is unaffected", () => {
    render(<ShortfallPanel shortfall={{ required: 500, available: 120, packs: [{ key: "pack_500", credits: 500, price_usd: "49.00" }] }} onClose={() => undefined} />);
    expect(screen.getByText(/Short by 380 credits/)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(METRIC_COPY.scheduled_tracking_continues.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Buy/ })).toHaveAttribute("href", "/settings/billing?pack=pack_500");
  });
});

describe("STORY-087 Baseline AC4: numbers are locale-formatted; timestamps are workspace-timezone with a UTC tooltip", () => {
  it("STORY-087 Baseline AC4: numbers group and a null is a dash", () => {
    expect(fmtInt(1234567)).toBe("1,234,567");
    expect(fmtScore(61.25)).toMatch(/^61\.[23]/);
    expect(fmtInt(null)).toBe("—");
  });
  it("STORY-087 Baseline AC4: the same instant reads differently in two workspace timezones, and the UTC string is the fixed reference", () => {
    const at = "2026-10-20T02:16:00Z";
    expect(fmtDateTime(at, "Asia/Dhaka")).toBe("Oct 20, 08:16");
    expect(fmtDateTime(at, "America/New_York")).toBe("Oct 19, 22:16");
    expect(fmtUtc(at)).toBe("2026-10-20 02:16 UTC");
  });
  it("STORY-087 Baseline AC4: the Visibility panel puts the UTC value in the title of the timestamp", () => {
    expect(src("components/overview/VisibilityPanel.tsx")).toMatch(/title=\{fmtUtc\(latest\)\}/);
  });
});

describe("STORY-087 Honesty AC3: an inline blend carries the per-engine set too", () => {
  const set = [
    { key: "gemini", name: "Gemini", score: 61.2 },
    { key: "perplexity", name: "Perplexity", score: null },
  ] as const;
  it("STORY-087 scenario 9: the inline blend renders beside every engine's score, an absent one as a dash", () => {
    render(<BlendedInline score={58.4} engines={set} />);
    const el = screen.getByTestId("blended-inline");
    expect(el).toHaveTextContent("58.4");
    expect(el).toHaveTextContent(/Gemini\s*61\.2/);
    expect(el.textContent).toMatch(/Perplexity\s*—/);
    expect(el.textContent).not.toMatch(/\b0\.0\b/);
  });
  it("STORY-087 scenario 9: a null inline blend is a dash", () => {
    render(<BlendedInline score={null} engines={set} />);
    expect(screen.getByTestId("blended-inline").textContent).not.toMatch(/\b0\.0\b/);
  });
  it("STORY-087 scenario 9: omitting the per-engine set, or passing an empty one, is a type error", () => {
    // @ts-expect-error the inline blend requires the per-engine set
    const missing = <BlendedInline score={1} />;
    // @ts-expect-error an empty set is not a set
    const empty = <BlendedInline score={1} engines={[]} />;
    expect([missing, empty]).toHaveLength(2);
  });
});

describe("STORY-087 Honesty AC3: the portal KPI carries the per-engine set", () => {
  const preview = (b: Scorecards["blended"]) =>
    render(<ReportPreview projectName="Acme" timeframe="30d" sections={["overview"]} hideCompetitors={false} theme={null} footer={undefined} sc={{ blended: b, engines: [] } as unknown as Scorecards} gm={undefined} tasks={undefined} sources={undefined} audit={undefined} competitors={[]} tz="UTC" />);
  it("STORY-087 Honesty AC3: the report preview says a blend with no engine scores is withheld, and a dash only when nothing was measured", () => {
    const { unmount } = preview(blended({ visibility_score: 58.4 }));
    expect(screen.getByText(BLEND_WITHHELD_COPY.none)).toBeInTheDocument();
    unmount();
    preview(blended({ visibility_score: null }));
    expect(screen.queryByText(BLEND_WITHHELD_COPY.none)).not.toBeInTheDocument();
  });
  it("STORY-087 Honesty AC3: the operator's white-label preview does not blame a tab the operator can see", () => {
    // The preview is now the portal's whole tree (PortalReport); its sample overview SHARES the By-engine tab, so the KPI row reads the
    // matrix and shows the blend beside its engines instead of withholding it ("not_shared" would blame a tab the operator can see).
    expect(src("lib/theme/preview-sample.ts")).toMatch(/tabs:\s*\[[^\]]*"matrix"[^\]]*\]/);
  });
  it("STORY-087 scenario 9: a bare blended number is not accepted as the portal Visibility figure", () => {
    // @ts-expect-error the portal KPI takes a blend with its engines, not a bare number
    const bare = <PortalKpis visibility={61} delta={null} sentiment={null} citations={null} timeframe="30d" />;
    expect(bare).toBeTruthy();
  });
  it("STORY-087 scenario 9: with no per-engine set the portal blend is withheld with its reason, not a dash, and its delta is suppressed", () => {
    render(<PortalKpis visibility={{ score: 61, engines: null }} delta={4.2} sentiment={null} citations={null} timeframe="30d" />);
    expect(screen.queryByText(/61/)).toBeNull();
    expect(screen.queryByText(/4\.2/)).toBeNull();
    expect(screen.queryByText(/▲/)).toBeNull();
    expect(screen.getByText(/By-engine tab, which isn't part of this report/)).toBeTruthy();
  });
  it("STORY-087 scenario 9: a loading or failed engine read says so (a dash means not measured)", () => {
    const { rerender } = render(<PortalKpis visibility={{ score: 61, engines: null }} withheld="loading" delta={4.2} sentiment={null} citations={null} timeframe="30d" />);
    expect(screen.getByText(/Loading the engine scores/)).toBeTruthy();
    rerender(<PortalKpis visibility={{ score: 61, engines: null }} withheld="error" delta={4.2} sentiment={null} citations={null} timeframe="30d" />);
    expect(screen.getByText(/Engine scores couldn't be loaded/)).toBeTruthy();
    expect(screen.queryByText(/4\.2/)).toBeNull();
  });
  it("STORY-087 scenario 9: an unmeasured portal score is a dash, and the delta follows only when the blend is shown beside its engines", () => {
    const { container, rerender } = render(<PortalKpis visibility={{ score: null, engines: null }} delta={4.2} sentiment={null} citations={null} timeframe="30d" />);
    expect(container.textContent).toContain("—");
    expect(screen.queryByText(/4\.2/)).toBeNull();
    rerender(<PortalKpis visibility={{ score: 61, engines: [{ key: "gemini", name: "Gemini", score: 58 }] }} delta={4.2} sentiment={null} citations={null} timeframe="30d" />);
    expect(screen.getByText(/4\.2/)).toBeTruthy();
  });
  it("STORY-087 scenario 9: a project row without engine scores shows a dash, not its blend", () => {
    render(<ProjectBlend row={{ visibility_blended: 40, engine_scores: [] }} />);
    expect(screen.queryByText(/40/)).toBeNull();
  });
});

describe("NFR-UI-01: the portal preview does not nest a second main landmark", () => {
  const theme = { color_primary: null, color_accent: null, color_bg: null, color_fg: null, logo_url: null, hide_nominara_brand: false } as never;
  it("a portal frame is the page's main landmark by default", () => {
    render(<PortalFrame theme={theme} agency="A" title="T" subtitle="S" footer={null} tz="UTC">x</PortalFrame>);
    expect(screen.getAllByRole("main")).toHaveLength(1);
  });
  it("embedded as a preview (landmark={false}) it renders no main landmark of its own", () => {
    render(
      <main>
        <PortalFrame landmark={false} theme={theme} agency="A" title="T" subtitle="S" footer={null} tz="UTC">x</PortalFrame>
      </main>,
    );
    expect(screen.getAllByRole("main")).toHaveLength(1);
  });
  it("the white-label settings preview embeds the frame without a landmark", () => {
    expect(src("components/settings/ThemePreview.tsx")).toMatch(/<PortalReport\b[^>]*\blandmark=\{false\}/);
  });
});
