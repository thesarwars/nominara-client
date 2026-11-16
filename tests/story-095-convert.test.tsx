import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConvertModal } from "@/components/tools/ConvertModal";

// STORY-095 AC13 and AC14 (test scenarios 11 and 12): the one convert modal, pre-filled and stating its slot cost, and the project-cap refusal rendered in place.
// The modal is shared by every tool (scenario 30 lives in story-095-history); these two scenarios assert what it says and what it offers.
const convertRun = vi.fn();
vi.mock("@/lib/api/tools", () => ({ convertRun: (...a: unknown[]) => convertRun(...a) }));
vi.mock("@/lib/api/projects", () => ({ listProjects: async () => ({ ok: true, data: [], wallet: null }) }));
vi.mock("@/lib/api/workspaces", () => ({ getWorkspaceSummary: async () => ({ ok: true, data: { health: { projects_used: 2, prompts_used: 30 } }, wallet: null }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({ ws: "ws-1", ents: { data: { plan_key: "growth", entitlements: { "projects.max": { value: 5, live: true }, "prompts.max_total": { value: 100, live: true }, "prompts.free_at_creation": { value: 15, live: true } } } } }),
}));

afterEach(() => {
  cleanup();
  convertRun.mockReset();
});

const prefill = { project_name: "Acme", root_url: "https://acme.test", prompts: ["best crm for startups", "acme vs zoho"], competitors: ["Zoho", "Pipedrive"], engines: ["gemini", "chatgpt"] };
function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ConvertModal open onOpenChange={() => undefined} runId="run-1" toolKey="visibility_scan" prefill={prefill} />
    </QueryClientProvider>,
  );
}

describe("STORY-095 convert panel", () => {
  it("STORY-095 scenario 11 (FR-SCAN-01f, FR-TL-09): the panel pre-fills the brand, URL, the query as the FIRST prompt and the competitor hints, states the slots it uses, and that tracking afterwards is free", async () => {
    mount();
    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByLabelText(/^Project name/) as HTMLInputElement).value).toBe("Acme");
    expect((within(dialog).getByLabelText(/^Website/) as HTMLInputElement).value).toBe("https://acme.test");
    expect((within(dialog).getByLabelText(/^Competitors/) as HTMLInputElement).value).toBe("Zoho, Pipedrive");
    const prompts = within(dialog).getAllByRole("listitem").map((li) => li.textContent);
    expect(prompts[0]).toBe("best crm for startups");
    expect(prompts).toEqual(["best crm for startups", "acme vs zoho"]);
    expect(within(dialog).getByText(/carried over, not charged again/)).toBeTruthy();
    // The slot consumption is stated against what the workspace has left: 5 - 2 projects, 100 - 30 prompts (the summary read).
    await waitFor(() => expect(dialog.textContent).toMatch(/Uses 1 of your 3 remaining project slots and 15 of your 70 remaining prompt slots/));
    expect(dialog.textContent).toMatch(/Tracking it afterwards costs 0 credits/);
  });

  it("STORY-095 scenario 12 (FR-SCAN-01g): at the project cap the refusal renders the add-on and the upgrade choice in place, and the form is still there to retry", async () => {
    convertRun.mockResolvedValue({ ok: false, status: 403, error: { code: "entitlement_exceeded", message: "Your plan allows 5 projects and all 5 are in use.", request_id: "r" }, wallet: null });
    mount();
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Create project" }));
    const alert = await within(dialog).findByRole("alert");
    expect(alert.textContent).toContain("Your plan allows 5 projects and all 5 are in use.");
    // Both ways out are links in the same dialog, never a bare refusal and never a redirect away from the work.
    expect(within(alert).getByRole("link", { name: /Add a project/ }).getAttribute("href")).toBe("/settings/plan#addons");
    expect(within(alert).getByRole("link", { name: /Upgrade/ }).getAttribute("href")).toBe("/settings/plan");
    expect(screen.getByRole("dialog")).toBe(dialog);
    expect(within(dialog).getByRole("button", { name: "Create project" })).toBeEnabled();
  });

  it("STORY-095 scenario 12 (control): any other refusal is a plain alert, with no purchase choice", async () => {
    convertRun.mockResolvedValue({ ok: false, status: 503, error: { code: "degraded", message: "The service could not be reached.", request_id: "" }, wallet: null });
    mount();
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Create project" }));
    const alert = await within(dialog).findByRole("alert");
    expect(alert.textContent).toContain("The service could not be reached.");
    expect(within(alert).queryByRole("link")).toBeNull();
  });

  it("STORY-095 AC13 (decision 108b): the engines that answered the run are shown as display-only 'Engines in this run', and the create request never carries `engines`", async () => {
    convertRun.mockResolvedValue({ ok: false, status: 503, error: { code: "degraded", message: "x", request_id: "" }, wallet: null });
    mount();
    const dialog = await screen.findByRole("dialog");
    const field = within(dialog).getByLabelText(/^Engines in this run/) as HTMLInputElement;
    expect(field.value).toBe("gemini, chatgpt");
    expect(field.readOnly).toBe(true);
    fireEvent.click(within(dialog).getByRole("button", { name: "Create project" }));
    await waitFor(() => expect(convertRun).toHaveBeenCalled());
    const body = convertRun.mock.calls[0]![1] as Record<string, unknown>;
    expect(body).toEqual({ name: "Acme", root_url: "https://acme.test" });
    expect("engines" in body).toBe(false);
  });
});
