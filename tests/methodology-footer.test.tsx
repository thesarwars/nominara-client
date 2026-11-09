import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MethodologyFooterView } from "@/components/reports/MethodologyFooterView";
import { PortalFrame } from "@/components/portal/PortalFrame";
import type { AgencyTheme, MethodologyFooter } from "@/lib/api/contract";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";
import { state } from "@/lib/demo/state";

afterEach(cleanup);

const footer = (over: Partial<MethodologyFooter> = {}): MethodologyFooter => ({
  data_through: "2026-10-07", engines: ["gemini", "chatgpt"], engine_data_sources: [{ engine_key: "gemini", data_source: "live" }, { engine_key: "chatgpt", data_source: "demo" }],
  timeframe: "30d", sample_size: 1840, live_capture_ratio: 0.82, scoring_version: "v1", weight_overrides: null, note: "Visibility Score is a blend; impacts are observational.", ...over,
});
const theme = (over: Partial<AgencyTheme> = {}): AgencyTheme => ({
  theme_id: "t1", name: "Apex", is_default: true, color_primary: null, color_accent: null, color_bg: null, color_fg: null, font_family: "Geist", logo_url: null, hide_nominara_brand: false, custom_css: null, logo_dark_url: null, favicon_url: null, ...over,
});

describe("NEW-E-FE: the methodology footer is one primitive that cannot show the wrong thing", () => {
  it("NEW-E-FE AC1: states data-through, timeframe, sample size, live-capture ratio, scoring version and every engine's data source", () => {
    render(<MethodologyFooterView footer={footer()} tz="UTC" />);
    const el = screen.getByRole("contentinfo", { name: /methodology/i });
    expect(el).toHaveTextContent("Data through 2026-10-07");
    expect(el).toHaveTextContent("30d");
    expect(el).toHaveTextContent("1,840 answers");
    expect(el).toHaveTextContent("live-capture ratio 82%");
    expect(el).toHaveTextContent("scoring v1");
    expect(el).toHaveTextContent(/Gemini \(live\)/);
    expect(el).toHaveTextContent(/ChatGPT \(demo\)/);
    expect(el).toHaveTextContent(/impacts are observational/);
  });

  it("NEW-E-FE AC2: absence is not zero — null data_through and null ratio render an em dash, never a date, 0 or n/a", () => {
    render(<MethodologyFooterView footer={footer({ data_through: null, live_capture_ratio: null, sample_size: 0, engine_data_sources: [{ engine_key: "gemini", data_source: null }, { engine_key: "chatgpt", data_source: null }] })} tz="UTC" />);
    const el = screen.getByRole("contentinfo", { name: /methodology/i });
    expect(el).toHaveTextContent("Data through —");
    expect(el).toHaveTextContent("live-capture ratio —");
    expect(el).not.toHaveTextContent(/live-capture ratio (0%|n\/a)/);
    expect(el).not.toHaveTextContent(/invalid date/i);
    expect(el).toHaveTextContent(/Gemini \(no data\)/);
  });

  it("NEW-E-FE AC3: mixed is named; custom weights are disclosed", () => {
    render(<MethodologyFooterView footer={footer({ engine_data_sources: [{ engine_key: "gemini", data_source: "mixed" }, { engine_key: "chatgpt", data_source: "live" }], weight_overrides: { presence: 0.5 } })} tz="UTC" />);
    const el = screen.getByRole("contentinfo", { name: /methodology/i });
    expect(el).toHaveTextContent(/Gemini \(mixed\)/);
    expect(el).toHaveTextContent(/custom weights/i);
  });

  it("NEW-E-FE AC4: still loading is a skeleton; unavailable is said out loud (a number must not travel without its methodology)", () => {
    const a = render(<MethodologyFooterView footer={undefined} tz="UTC" />);
    expect(a.container.querySelector('[aria-hidden="true"].animate-pulse')).not.toBeNull();
    cleanup();
    render(<MethodologyFooterView footer={null} tz="UTC" />);
    expect(screen.getByRole("contentinfo", { name: /methodology/i })).toHaveTextContent(/methodology is unavailable/i);
  });
});

describe("NEW-E-FE: the portal frame cannot drop the footer", () => {
  it("NEW-E-FE AC5: the footer survives hide_nominara_brand; only the brand line goes", () => {
    render(
      <PortalFrame theme={theme({ hide_nominara_brand: true })} agency="Apex" title="HubSpot" subtitle="Prepared by Apex" footer={footer()} tz="UTC">
        <p>body</p>
      </PortalFrame>,
    );
    expect(screen.getByRole("contentinfo", { name: /methodology/i })).toHaveTextContent("scoring v1");
    expect(screen.queryByText(/measured by nominara/i)).toBeNull();
  });

  it("NEW-E-FE AC6: a missing footer is announced, not silently omitted", () => {
    render(
      <PortalFrame theme={theme()} agency="Apex" title="HubSpot" subtitle="s" footer={null} tz="UTC">
        <p>body</p>
      </PortalFrame>,
    );
    expect(screen.getByRole("contentinfo", { name: /methodology/i })).toHaveTextContent(/methodology is unavailable/i);
  });

  it("NEW-E-FE AC7: the footer text lives in one place — neither the portal nor the report preview re-types it", () => {
    for (const f of ["components/portal/PortalFrame.tsx", "components/reports/ReportPreview.tsx"]) {
      const src = readFileSync(join(process.cwd(), f), "utf8");
      expect(src, f).toContain("MethodologyFooterView");
      expect(src, f).not.toMatch(/live-capture ratio/i);
    }
  });
});

describe("NEW-E-FE: the demo methodology and export routes speak the contract", () => {
  async function api(method: string, path: string, cookie: string, body?: unknown) {
    const res = await demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { cookie, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
    return { res, json: await res.json() };
  }
  async function login() {
    const r = await demoFetch(new Request("http://demo.nominara.internal/v1/auth/otp/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: DEMO_EMAIL, code: "12345678" }) }));
    return r.headers.get("set-cookie")!.split(";")[0]!;
  }
  const KEYS = ["data_through", "engine_data_sources", "engines", "live_capture_ratio", "note", "sample_size", "scoring_version", "timeframe", "weight_overrides"];

  it("NEW-E-FE AC8: the footer has exactly the contract keys: engine KEYS (not labels), a date-only data_through, a data_source per engine", async () => {
    const cookie = await login();
    const hub = (await api("GET", "/v1/projects", cookie)).json.data.find((p: { slug: string }) => p.slug === "hubspot-crm");
    const f = (await api("GET", `/v1/projects/${hub.id}/reports/methodology?timeframe=30d`, cookie)).json.data;
    expect(Object.keys(f).sort()).toEqual(KEYS);
    expect(f.data_through).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(f.engines.every((e: string) => /^[a-z_]+$/.test(e))).toBe(true);
    expect(f.engine_data_sources.map((s: { engine_key: string }) => s.engine_key)).toEqual(f.engines);
    expect(f.engine_data_sources.every((s: { data_source: string | null }) => s.data_source === "demo")).toBe(true);
  });

  it("NEW-E-FE AC9: a project that has never run reports data_through null and live_capture_ratio null — not 'now', not 0", async () => {
    const cookie = await login();
    const hub = (await api("GET", "/v1/projects", cookie)).json.data.find((p: { slug: string }) => p.slug === "hubspot-crm");
    const p = state().projects.get(hub.id)!;
    const before = p.lastRunAt;
    p.lastRunAt = null;
    p.profile = undefined as never;
    try {
      const f = (await api("GET", `/v1/projects/${hub.id}/reports/methodology`, cookie)).json.data;
      expect(f.data_through).toBeNull();
      expect(f.live_capture_ratio).toBeNull();
    } finally {
      p.lastRunAt = before;
    }
  });

  it("NEW-E-FE AC10: an export carries the same contract footer, and the CSV artifact repeats it", async () => {
    const cookie = await login();
    const hub = (await api("GET", "/v1/projects", cookie)).json.data.find((p: { slug: string }) => p.slug === "hubspot-crm");
    const { json } = await api("POST", `/v1/projects/${hub.id}/reports/export`, cookie, { format: "csv", sections: ["overview"], timeframe: "30d", hide_competitors: true, hide_costs: true });
    expect(Object.keys(json.data.footer).sort()).toEqual(KEYS);
    expect(Object.keys(json.data).sort()).toEqual(["download_url", "export_id", "filename", "footer", "format", "pdf"]);
    expect(json.data.download_url).toMatch(/^https?:\/\//);
    expect(json.data.download_url).not.toMatch(/^data:/);
    const artifact = await demoFetch(new Request(`http://demo.nominara.internal/v1/exports/${json.data.export_id}/download`, { headers: { cookie } }));
    expect(artifact.status).toBe(200);
    const text = await artifact.text();
    expect(text).toMatch(/# Data through \d{4}-\d{2}-\d{2}/);
    expect(text).toMatch(/Gemini \(demo\)|ChatGPT \(demo\)|Perplexity \(demo\)/);
  });
});
