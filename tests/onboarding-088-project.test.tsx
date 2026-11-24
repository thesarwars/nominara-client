import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, back: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/api/projects", () => ({ createProject: vi.fn(), fingerprintUrl: vi.fn(), generatePrompts: vi.fn(), listProjects: vi.fn() }));
vi.mock("@/lib/api/categories", () => ({ listBusinessCategories: vi.fn() }));
vi.mock("@/lib/api/prompts", () => ({ getPromptGeneration: vi.fn(), listPrompts: vi.fn(), previewPromptActivation: vi.fn(), activatePrompts: vi.fn() }));
const state = { perProject: 50, total: 100 as number | null, used: 0, free: 10 };
vi.mock("@/lib/session", async (orig) => {
  const real = await orig<typeof import("@/lib/session")>();
  return { ...real, useWorkspaceId: () => "w1", useEntitlements: () => ({ isLoading: false, data: { plan_key: "business", entitlements: Object.fromEntries(Object.entries({ "prompts.max_per_project": state.perProject, "prompts.max_total": state.total, "prompts.free_at_creation": state.free, "competitors.max_per_project": 10, "projects.max": 5 }).map(([k, value]) => [k, { value, live: true }])) } }) };
});
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({ projects: { isLoading: false, data: state.used ? [{ id: "p0", slug: "p0", prompts_active: state.used }] : [] } }),
}));
import * as categories from "@/lib/api/categories";
import * as projects from "@/lib/api/projects";
import * as promptsApi from "@/lib/api/prompts";
import { ProjectStep } from "@/components/onboarding/ProjectStep";

const ok = (data: unknown) => ({ ok: true, status: 200, data, wallet: null }) as never;
/** The served shape (contracts/projects/fingerprint.schema.ts). */
const fp = (over: Record<string, unknown> = {}) => ({ root_url: "https://acme.com", status: "complete", reason: null, category: { value: "crm", confidence: 0.82 }, verticals: [], platform: null, not_derived: ["verticals"], duration_ms: 900, credits_charged: 0, ...over });
beforeEach(() => {
  vi.resetAllMocks();
  push.mockReset();
  Object.assign(state, { perProject: 50, total: 100, used: 0, free: 10 });
  vi.mocked(projects.fingerprintUrl).mockResolvedValue({ ok: false, status: 501, error: { code: "not_available_yet", message: "x" } } as never);
  vi.mocked(categories.listBusinessCategories).mockResolvedValue(ok([
    { slug: "crm", name: "CRM software", parent_slug: "software", parent_name: "Software", description: "Customer relationship tools." },
    { slug: "payments", name: "Payment processing", parent_slug: "finance", parent_name: "Finance", description: "Gateways." },
  ]));
  vi.mocked(projects.createProject).mockResolvedValue(ok({ project_id: "p1" }));
  vi.mocked(projects.generatePrompts).mockResolvedValue(ok({ generation_batch_id: "g1", status: "pending", poll_url: "/v1/projects/p1/prompts/generations/g1" }));
  vi.mocked(promptsApi.getPromptGeneration).mockResolvedValue(ok({ generation_batch_id: "g1", project_id: "p1", status: "succeeded", result: { variants: [] }, failure_code: null, requested_at: "2026-11-10T10:00:00Z", completed_at: "2026-11-10T10:00:02Z" }));
  vi.mocked(projects.listProjects).mockResolvedValue(ok([{ id: "p1", slug: "acme" }]));
});
afterEach(cleanup);
const mount = () => render(<QueryClientProvider client={new QueryClient()}><ProjectStep /></QueryClientProvider>);

describe("STORY-088 project step", () => {
  it("FR-ONB-04: a fingerprint answered late for an address that has since changed is dropped, not shown for the new one", async () => {
    const u = userEvent.setup();
    let late!: (v: never) => void;
    vi.mocked(projects.fingerprintUrl).mockImplementation((url: string) => (url.includes("old.com") ? new Promise((r) => (late = r as never)) : Promise.resolve(ok(fp({ root_url: "https://new.com", category: { value: "payments", confidence: 0.9 } })))));
    mount();
    const box = screen.getByLabelText(/website url/i);
    await u.type(box, "https://old.com");
    await u.tab();
    await u.clear(box);
    await u.type(box, "https://new.com");
    await u.tab();
    expect(await screen.findByText(/payment processing/i)).toBeInTheDocument();
    late(ok(fp({ root_url: "https://old.com", category: { value: "crm", confidence: 0.9 } })));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(/crm software/i)).toBeNull();
    expect(screen.getByText(/payment processing/i)).toBeInTheDocument();
  });

  it("FR-ONB-04 / scenario 10: passes are capped at the remaining slots and the arithmetic is shown", () => {
    state.used = 70; // 100 total - 70 used = 30 slots left -> two passes of 15
    mount();
    expect(screen.getByRole("button", { name: "1 pass" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "2 passes" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "3 passes" })).toBeNull();
    expect(screen.getByText(/1 pass × 15 prompts = 15 of your 30 slots/)).toBeInTheDocument();
  });

  it("FR-ONB-04 / scenario 11: an over-cap pass count is not offerable, and the submitted batch never exceeds the slots", async () => {
    const u = userEvent.setup();
    state.used = 80; // 20 slots left -> exactly one pass
    mount();
    expect(screen.queryByRole("button", { name: "2 passes" })).toBeNull();
    await u.type(screen.getByLabelText(/website url/i), "https://acme.com");
    await u.click(screen.getByRole("button", { name: /create project/i }));
    await waitFor(() => expect(projects.generatePrompts).toHaveBeenCalledWith("p1", 1));
    // The second argument is PASSES (the API's batch_size, 1-4 variants per archetype), never a prompt count.
    const passes = vi.mocked(projects.generatePrompts).mock.calls[0]![1];
    expect(passes * 15).toBeLessThanOrEqual(20);
  });

  it("FR-ONB-04 / scenario 11: with fewer slots than one pass, no pass control and no generate call; creation still succeeds", async () => {
    const u = userEvent.setup();
    state.used = 92; // 8 slots
    mount();
    expect(screen.queryByRole("button", { name: /pass/i })).toBeNull();
    expect(screen.getByText(/not enough free slots for a full pass/i)).toBeInTheDocument();
    await u.type(screen.getByLabelText(/website url/i), "https://acme.com");
    await u.click(screen.getByRole("button", { name: /create project/i }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(projects.generatePrompts).not.toHaveBeenCalled();
  });

  it("FR-ONB-04 / scenario 12: submission does not wait for fingerprinting", async () => {
    const u = userEvent.setup();
    vi.mocked(projects.fingerprintUrl).mockReturnValue(new Promise(() => {}));
    mount();
    const url = screen.getByLabelText(/website url/i);
    await u.type(url, "https://acme.com");
    await u.tab();
    expect(await screen.findByText(/looking at the site/i)).toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: /create project/i }));
    await waitFor(() => expect(projects.createProject).toHaveBeenCalledWith(expect.objectContaining({ root_url: "https://acme.com" })));
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringContaining("/p/acme/overview")));
  });

  it("FR-ONB-04 / scenario 13: suggested verticals arrive pre-checked and an unchecked one is not submitted", async () => {
    const u = userEvent.setup();
    vi.mocked(projects.fingerprintUrl).mockResolvedValue(ok(fp({ verticals: [{ value: "saas", confidence: 0.7 }, { value: "fintech", confidence: 0.6 }] })));
    mount();
    await u.type(screen.getByLabelText(/website url/i), "https://acme.com");
    await u.tab();
    const saas = await screen.findByRole("checkbox", { name: "saas" });
    expect(saas).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "fintech" })).toBeChecked();
    await u.click(saas);
    expect(saas).not.toBeChecked();
    await u.click(screen.getByRole("button", { name: /create project/i }));
    await waitFor(() => expect(projects.createProject).toHaveBeenCalledWith(expect.objectContaining({ verticals: ["fintech"] })));
  });

  it("FR-ONB-04 / scenario 14: a detected platform offers connect-later and never gates submission", async () => {
    const u = userEvent.setup();
    vi.mocked(projects.fingerprintUrl).mockResolvedValue(ok(fp({ platform: { value: "wordpress", confidence: 0.9 } })));
    mount();
    await u.type(screen.getByLabelText(/website url/i), "https://acme.com");
    await u.tab();
    expect(await screen.findByText(/connect later/i)).toBeInTheDocument();
    expect(screen.getByText("WordPress")).toBeInTheDocument();
    expect(screen.getByText(/detected platform/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /create project/i })).toBeEnabled();
  });

  it("FR-ONB-04: an unavailable fingerprint (api mode) leaves the form fully usable", async () => {
    const u = userEvent.setup();
    vi.mocked(projects.fingerprintUrl).mockResolvedValue({ ok: false, status: 501, error: { code: "not_available_yet", message: "x" } } as never);
    mount();
    await u.type(screen.getByLabelText(/website url/i), "https://acme.com");
    await u.tab();
    await u.click(screen.getByRole("button", { name: /create project/i }));
    await waitFor(() => expect(projects.createProject).toHaveBeenCalled());
  });

  it("STORY-195 (87): the suggested category is a suggestion: nothing is submitted until the user accepts it", async () => {
    const u = userEvent.setup();
    vi.mocked(projects.fingerprintUrl).mockResolvedValue(ok(fp()));
    mount();
    await u.type(screen.getByLabelText(/website url/i), "https://acme.com");
    await u.tab();
    await screen.findByText(/82%/);
    await u.click(screen.getByRole("button", { name: /create project/i }));
    await waitFor(() => expect(projects.createProject).toHaveBeenCalled());
    expect(vi.mocked(projects.createProject).mock.calls[0]![0]).not.toHaveProperty("category_slug");
  });

  it("STORY-195 (87): accepting the suggested category submits it as category_slug, and it can be taken back", async () => {
    const u = userEvent.setup();
    vi.mocked(projects.fingerprintUrl).mockResolvedValue(ok(fp()));
    mount();
    await u.type(screen.getByLabelText(/website url/i), "https://acme.com");
    await u.tab();
    const accept = await screen.findByRole("button", { name: /use this category/i });
    await u.click(accept);
    expect(screen.getByRole("button", { name: /use this category/i })).toHaveAttribute("aria-pressed", "true");
    await u.click(screen.getByRole("button", { name: /create project/i }));
    await waitFor(() => expect(projects.createProject).toHaveBeenCalledWith(expect.objectContaining({ category_slug: "crm" })));
  });

  it("STORY-195 (87b): status unavailable says so in plain words and never blocks creation", async () => {
    const u = userEvent.setup();
    vi.mocked(projects.fingerprintUrl).mockResolvedValue(ok(fp({ status: "unavailable", reason: "unreachable", category: null, not_derived: ["category", "verticals"] })));
    mount();
    await u.type(screen.getByLabelText(/website url/i), "https://acme.com");
    await u.tab();
    expect(await screen.findByText(/couldn.t read the site/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /use this category/i })).toBeNull();
    expect(screen.getByRole("button", { name: /create project/i })).toBeEnabled();
    await u.click(screen.getByRole("button", { name: /create project/i }));
    await waitFor(() => expect(projects.createProject).toHaveBeenCalled());
  });

  it("STORY-195 (87b): a complete read that derived nothing says so, and creation is not blocked", async () => {
    const u = userEvent.setup();
    vi.mocked(projects.fingerprintUrl).mockResolvedValue(ok(fp({ category: null, not_derived: [] })));
    mount();
    await u.type(screen.getByLabelText(/website url/i), "https://acme.com");
    await u.tab();
    expect(await screen.findByText(/nothing sure enough to suggest/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /create project/i })).toBeEnabled();
  });

  it("STORY-189 (91): the suggested category is shown by its name, and a different one can be chosen from the picker", async () => {
    const u = userEvent.setup();
    vi.mocked(projects.fingerprintUrl).mockResolvedValue(ok(fp()));
    mount();
    await u.type(screen.getByLabelText(/website url/i), "https://acme.com");
    await u.tab();
    expect(await screen.findByText("CRM software")).toBeInTheDocument();
    await u.click(screen.getByRole("button", { name: /choose a different category/i }));
    await u.click(await screen.findByRole("radio", { name: /payment processing/i }));
    await u.click(screen.getByRole("button", { name: /create project/i }));
    await waitFor(() => expect(projects.createProject).toHaveBeenCalledWith(expect.objectContaining({ category_slug: "payments" })));
  });

  it("STORY-189 (91): with no suggestion the operator can still choose a category, and nothing is required", async () => {
    const u = userEvent.setup();
    vi.mocked(projects.fingerprintUrl).mockResolvedValue(ok(fp({ status: "unavailable", reason: "unreachable", category: null })));
    mount();
    await u.type(screen.getByLabelText(/website url/i), "https://acme.com");
    await u.tab();
    await screen.findByText(/couldn.t read the site/i);
    await u.click(screen.getByRole("button", { name: /choose a category/i }));
    await u.click(await screen.findByRole("radio", { name: /crm software/i }));
    await u.click(screen.getByRole("button", { name: /create project/i }));
    await waitFor(() => expect(projects.createProject).toHaveBeenCalledWith(expect.objectContaining({ category_slug: "crm" })));
  });

  it("STORY-189 AC2: a 422 on creation names the field it refused", async () => {
    const u = userEvent.setup();
    vi.mocked(projects.createProject).mockResolvedValue({ ok: false, status: 422, error: { code: "validation_failed", message: "category is not one of the business categories", details: { issues: [{ path: ["category_slug"], message: "unknown business category" }] }, request_id: "r" }, wallet: null } as never);
    mount();
    await u.type(screen.getByLabelText(/website url/i), "https://acme.com");
    await u.click(screen.getByRole("button", { name: /create project/i }));
    expect(await screen.findByText(/category was not accepted: unknown business category/i)).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });
});
