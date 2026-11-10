import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/api/projects", () => ({ createProject: vi.fn(), fingerprintUrl: vi.fn(), generatePrompts: vi.fn(), listProjects: vi.fn() }));
vi.mock("@/lib/api/categories", () => ({ listBusinessCategories: vi.fn() }));
vi.mock("@/lib/api/prompts", () => ({ getPromptGeneration: vi.fn() }));
vi.mock("@/lib/session", async (orig) => {
  const real = await orig<typeof import("@/lib/session")>();
  return { ...real, useWorkspaceId: () => "w1", useEntitlements: () => ({ isLoading: false, data: { plan_key: "business", entitlements: Object.fromEntries(Object.entries({ "prompts.max_per_project": 50, "prompts.max_total": 100, "prompts.free_at_creation": 10, "competitors.max_per_project": 10, "projects.max": 5 }).map(([k, value]) => [k, { value, live: true }])) } }) };
});
vi.mock("@/components/shell/useShell", () => ({ useShell: () => ({ projects: { isLoading: false, data: [] } }) }));
import * as categories from "@/lib/api/categories";
import * as projects from "@/lib/api/projects";
import { ProjectStep } from "@/components/onboarding/ProjectStep";

const ok = (data: unknown) => ({ ok: true, status: 200, data, wallet: null }) as never;
const reading = { root_url: "https://acme.com", status: "complete", reason: null, category: { value: "crm", confidence: 0.82 }, verticals: [], platform: null, not_derived: [], duration_ms: 900, credits_charged: 0 };
const after = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(categories.listBusinessCategories).mockResolvedValue(ok([]));
});
afterEach(cleanup);
const mount = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ProjectStep /></QueryClientProvider>);

describe("review B8 item 4: typing a URL and clicking Create immediately must not move the button", () => {
  it("the reading status lives in the URL field's own hint line (aria-live polite), replacing the hint rather than adding a line", async () => {
    vi.mocked(projects.fingerprintUrl).mockReturnValue(new Promise(() => {}));
    mount();
    const url = screen.getByLabelText(/website url/i);
    const hint = screen.getByText(/the site root we crawl/i);
    await userEvent.type(url, "https://acme.com");
    await userEvent.tab();
    const status = await screen.findByText(/looking at the site/i);
    expect(status).toBe(hint);
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status.tagName).toBe("P");
    expect(url.parentElement!.querySelectorAll("p")).toHaveLength(1);
  });

  it("the suggestions arrive below the Name and Competitors fields, so nothing above them moves", async () => {
    vi.mocked(projects.fingerprintUrl).mockResolvedValue(ok(reading));
    mount();
    await userEvent.type(screen.getByLabelText(/website url/i), "https://acme.com");
    await userEvent.tab();
    const heading = await screen.findByText(/suggestions from your site/i);
    expect(after(screen.getByLabelText(/^name/i), heading)).toBe(true);
    expect(after(screen.getByLabelText(/competitors/i), heading)).toBe(true);
    expect(after(heading, screen.getByRole("button", { name: /create project/i }))).toBe(true);
  });

  it("the unavailable note is also below the fields", async () => {
    vi.mocked(projects.fingerprintUrl).mockResolvedValue({ ok: false, status: 501, error: { code: "x", message: "x", request_id: "" }, wallet: null } as never);
    mount();
    await userEvent.type(screen.getByLabelText(/website url/i), "https://acme.com");
    await userEvent.tab();
    const note = await screen.findByText(/suggestions are not available right now/i);
    expect(after(screen.getByLabelText(/competitors/i), note)).toBe(true);
  });
});
