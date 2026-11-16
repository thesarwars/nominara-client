import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConvertModal } from "@/components/tools/ConvertModal";
import type { ApiToolRunDetail } from "@/lib/api/contract";
import { toolRunDetailView, toolRunView } from "@/lib/api/tool-runs";

// STORY-078: the tool-run timeline and convert are served by the typed client. The app maps the contract to its view
// types in one place (lib/api/tool-runs.ts) and sends ONE Idempotency-Key per user action to convert.

const convertRun = vi.fn();
vi.mock("@/lib/api/tools", () => ({ convertRun: (...a: unknown[]) => convertRun(...a) }));
vi.mock("@/lib/api/projects", () => ({ listProjects: async () => ({ ok: true, data: [], wallet: null }) }));
vi.mock("@/lib/api/workspaces", () => ({ getWorkspaceSummary: async () => ({ ok: true, data: { health: { projects_used: 1, prompts_used: 3 } }, wallet: null }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/shell/useShell", () => ({ useShell: () => ({ ws: "ws-1", ents: { data: undefined } }) }));

afterEach(() => {
  cleanup();
  convertRun.mockReset();
});

const prefill = { project_name: "Acme", root_url: "https://acme.test", prompts: ["best crm"], competitors: ["Zoho", "Pipedrive"] };
function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ConvertModal open onOpenChange={() => undefined} runId="run-1" toolKey="visibility_scan" prefill={prefill} />
    </QueryClientProvider>,
  );
}
const submit = () => fireEvent.click(screen.getByRole("button", { name: "Create project" }));
const keyOf = (n: number) => convertRun.mock.calls[n]![2] as string;

describe("STORY-078 convert: Idempotency-Key", () => {
  it("STORY-078 AC-convert-1: a retry of the same submit reuses its key; editing a field starts a new action with a new key", async () => {
    convertRun.mockResolvedValue({ ok: false, status: 503, error: { code: "degraded", message: "The service could not be reached.", request_id: "" }, wallet: null });
    mount();
    submit();
    await waitFor(() => expect(convertRun).toHaveBeenCalledTimes(1));
    await screen.findByRole("alert");
    submit();
    await waitFor(() => expect(convertRun).toHaveBeenCalledTimes(2));
    expect(keyOf(1)).toBe(keyOf(0));
    expect(keyOf(0)).toMatch(/^convert-run-1-/);

    fireEvent.change(screen.getByLabelText("Project name"), { target: { value: "Acme CRM" } });
    await waitFor(() => expect(screen.getByRole("button", { name: "Create project" })).toBeEnabled());
    submit();
    await waitFor(() => expect(convertRun).toHaveBeenCalledTimes(3));
    expect(keyOf(2)).not.toBe(keyOf(0));
  });

  it("STORY-078 AC-convert-2: only the name and URL are sent (the API carries the run's own prompts and competitors)", async () => {
    convertRun.mockResolvedValue({ ok: false, status: 503, error: { code: "degraded", message: "x", request_id: "" }, wallet: null });
    mount();
    submit();
    await waitFor(() => expect(convertRun).toHaveBeenCalledTimes(1));
    expect(convertRun.mock.calls[0]![1]).toEqual({ name: "Acme", root_url: "https://acme.test" });
  });
});

const detail: ApiToolRunDetail = {
  id: "11111111-1111-4111-8111-111111111111",
  tool_key: "visibility_scan",
  status: "partial",
  created_by: null,
  created_at: "2026-10-01T10:00:00.000Z",
  expires_at: "2026-10-31T10:00:00.000Z",
  pinned: true,
  inputs: { brand_name: "Acme", brand_url: "https://acme.test", target_url: null, query_text: "best crm", prompt_texts: null, engine_keys: ["gemini"], locale: "en-US" },
  headline: { sov_estimate: null, citation_count: null, sentiment_label: null, brand_present: null, aux_score: null, entities_found: null, pages_scanned: null, items_kept: null },
  engines_succeeded: ["gemini"],
  engines_failed: ["claude"],
  credits_charged: 10,
  duration_ms: null,
  cache_layer: "live",
  error_code: null,
  diff_base_run_id: null,
  diff_compare_run_id: null,
  converted_project_id: null,
  converted_at: null,
  presentation: { not_tracked: true, not_tracked_note: "Not tracked.", did_not_check: "Other phrasings.", estimated_fields: ["sov_estimate"] },
  expired: null,
  result: { engines: [] },
  conversion: { state: "available", reason: null, credits: 0, prefill: { project_name: null, root_url: "https://acme.test", prompts: ["best crm"], competitors: ["Zoho"], engines: ["gemini"] } },
};

describe("STORY-078 contract -> view mapping", () => {
  it("STORY-078 AC-map-1: a list row keeps id, status, credits and a derived title/input key; nothing absent becomes a value", () => {
    const row = toolRunView(detail);
    expect(row).toMatchObject({ tool_run_id: detail.id, status: "partial", credits_charged: 10, pinned: true, brand: "Acme", title: "Visibility Scan — Acme · “best crm”" });
    expect(row.input_key).toBe("visibility_scan|acme|https://acme.test|best crm");
  });

  it("STORY-078 AC-map-2: the detail carries the server's prefill (null name -> empty, never invented) and the presentation notes", () => {
    const v = toolRunDetailView(detail);
    expect(v.notes).toEqual(["Not tracked.", "Other phrasings."]);
    expect(v.engines).toEqual(["gemini"]);
    expect((v.result as { prefill: unknown }).prefill).toEqual({ project_name: "", root_url: "https://acme.test", prompts: ["best crm"], competitors: ["Zoho"], engines: ["gemini"] });
    expect((v.result as { tool_key: string }).tool_key).toBe("visibility_scan");
  });

  it("STORY-078 AC-map-3: an expired run keeps its summary and has no result to render", () => {
    const v = toolRunDetailView({ ...detail, status: "expired", result: null, expired: { removed: "result", removed_at: "2026-10-31T10:00:00.000Z", summary: "Removed after 30 days." } });
    expect(v.expired).toEqual({ removed_at: "2026-10-31T10:00:00.000Z", summary: "Removed after 30 days." });
  });
});
