import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));
vi.mock("@/lib/api/projects", () => ({ getDiscovery: vi.fn(), confirmDiscovery: vi.fn() }));
vi.mock("@/lib/api/tracking", () => ({ retryFirstRun: vi.fn() }));
vi.mock("@/lib/api/categories", () => ({ listBusinessCategories: vi.fn() }));
let run: unknown;
vi.mock("@/lib/realtime/live-runs", () => ({ useLiveRunForProject: () => run }));
import * as categories from "@/lib/api/categories";
import * as projects from "@/lib/api/projects";
import { FirstResults } from "@/components/overview/FirstResults";

const ok = (data: unknown) => ({ ok: true, status: 200, data, wallet: null }) as never;
const discovery = (over: object = {}) => ({
  discovery_status: "running", duration_ms: null, competitors_proposed: [], prompts_generated: [], prompts_free_remaining: 10, credits_charged: 0,
  fields: { brand_name: { value: "Acme", confidence: 0.97 }, category: { value: "crm", confidence: 0.41 } },
  low_confidence_fields: ["category"], ...over,
});
beforeEach(() => {
  vi.resetAllMocks();
  run = undefined;
  vi.mocked(categories.listBusinessCategories).mockResolvedValue(ok([
    { slug: "crm", name: "CRM software", parent_slug: "software", parent_name: "Software", description: "Customer relationship tools." },
    { slug: "payments", name: "Payment processing", parent_slug: "finance", parent_name: "Finance", description: "Gateways." },
  ]));
  vi.mocked(projects.getDiscovery).mockResolvedValue(ok(discovery()));
  vi.mocked(projects.confirmDiscovery).mockResolvedValue(ok(discovery({ low_confidence_fields: [] })));
});
afterEach(cleanup);
const mount = (engineCount = 3) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><FirstResults ws="w1" projectId="p1" engineCount={engineCount} onDone={vi.fn()} /></QueryClientProvider>);

describe("STORY-088 first results", () => {
  it("FR-ONB-05 / scenario 15: the progress panel reflects the run.progress event, not a timer", async () => {
    run = { run_id: "r1", project_id: "p1", planned: 30, captured: 12, pct: 40, eta_seconds: 20, state: "running" };
    mount();
    expect(await screen.findByText("12 of 30 answers captured")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: /first scan progress/i })).toHaveAttribute("aria-valuenow", "40");
  });

  it("FR-ONB-05 / scenario 16: when every engine is degraded the panel says so and offers a retry, never an empty dashboard", async () => {
    run = { run_id: "r1", project_id: "p1", planned: 30, captured: 0, pct: 0, eta_seconds: null, state: "failed", failed_engines: ["gemini", "openai", "claude"] };
    mount(3);
    expect(await screen.findByRole("heading", { name: /every engine is unavailable/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /try again — free/i })).toBeEnabled();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("FR-ONB-05 / scenario 16: a partial failure (one engine down of three) is not reported as every engine degraded", async () => {
    run = { run_id: "r1", project_id: "p1", planned: 30, captured: 10, pct: 33, eta_seconds: 10, state: "failed", failed_engines: ["gemini"] };
    mount(3);
    expect(screen.queryByRole("heading", { name: /every engine is unavailable/i })).toBeNull();
  });

  it("FR-ONB-05 / scenario 17: while discovery still runs, fields that have arrived stream in with their confidence", async () => {
    mount();
    const brand = (await screen.findByText("Acme")).closest("li")!;
    expect(within(brand).getByText(/97%/)).toBeInTheDocument();
    expect(screen.getByText(/discovering your brand/i)).toBeInTheDocument();
  });

  it("FR-ONB-05 / scenario 18: a low-confidence field is flagged for confirmation and is only accepted when the operator confirms", async () => {
    const u = userEvent.setup();
    mount();
    const item = (await screen.findByText(/41% · confirm/)).closest("li")!; // the category is named, not shown as its slug
    expect(await within(item).findByText("CRM software")).toBeInTheDocument();
    expect(within(item).getByText(/41% · confirm/)).toBeInTheDocument();
    expect(projects.confirmDiscovery).not.toHaveBeenCalled(); // nothing is applied silently
    // A confident field offers no confirm control.
    expect(within(screen.getByText("Acme").closest("li")!).queryByRole("button")).toBeNull();
    vi.mocked(projects.getDiscovery).mockResolvedValue(ok(discovery({ low_confidence_fields: [] })));
    await u.click(within(item).getByRole("button", { name: /confirm category/i }));
    await waitFor(() => expect(projects.confirmDiscovery).toHaveBeenCalledWith("p1", { category: { decision: "accept" } }));
    // The outcome: after the refetch the flag and the control are gone.
    await waitFor(() => expect(screen.queryByRole("button", { name: /confirm category/i })).toBeNull());
    expect(screen.queryByText(/· confirm/)).toBeNull();
  });

  it("FR-ONB-05 / scenario 18: a refused confirmation shows the server's reason, not a generic retry line", async () => {
    const u = userEvent.setup();
    vi.mocked(projects.confirmDiscovery).mockResolvedValue({ ok: false, status: 403, error: { code: "forbidden", message: "You need project:update to confirm this." }, wallet: null } as never);
    mount();
    await u.click(await screen.findByRole("button", { name: /confirm category/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("You need project:update to confirm this.");
  });

  it("FR-ONB-05 / scenario 18: a low-confidence field the API does not accept for confirmation offers no confirm control", async () => {
    vi.mocked(projects.getDiscovery).mockResolvedValue(ok(discovery({ fields: { cms: { value: "custom", confidence: 0.4 } }, low_confidence_fields: ["cms"] })));
    mount();
    await screen.findByText("custom");
    expect(screen.queryByRole("button", { name: /confirm/i })).toBeNull();
  });

  it("STORY-189 (91): a low-confidence category is named and marked as needing confirmation, with the picker one click away", async () => {
    const u = userEvent.setup();
    mount();
    const item = (await screen.findByText(/41% · confirm/)).closest("li")!;
    expect(within(item).getByText(/needs confirmation/i)).toBeInTheDocument();
    expect(await within(item).findByText("CRM software")).toBeInTheDocument();
    await u.click(within(item).getByRole("button", { name: /change category/i }));
    expect(within(item).getByText(/next nightly update/i)).toBeInTheDocument();
    await u.click(await within(item).findByRole("radio", { name: /payment processing/i }));
    await u.click(within(item).getByRole("button", { name: /save category/i }));
    await waitFor(() => expect(projects.confirmDiscovery).toHaveBeenCalledWith("p1", { category: { decision: "override", value: "payments" } }));
  });

  it("STORY-189 AC2: a 422 from the category change names the field in the alert", async () => {
    const u = userEvent.setup();
    vi.mocked(projects.confirmDiscovery).mockResolvedValue({ ok: false, status: 422, error: { code: "validation_failed", message: "category is not one of the business categories", details: { issues: [{ path: ["fields", "category", "value"], message: "unknown business category" }] }, request_id: "r" }, wallet: null } as never);
    mount();
    const item = (await screen.findByText(/41% · confirm/)).closest("li")!;
    await u.click(within(item).getByRole("button", { name: /change category/i }));
    await u.click(await within(item).findByRole("radio", { name: /payment processing/i }));
    await u.click(within(item).getByRole("button", { name: /save category/i }));
    expect(await within(item).findByRole("alert")).toHaveTextContent(/category was not accepted: unknown business category/i);
  });

  it("STORY-190 / scenario 17: a proposed competitor found on a comparison page says which page; one without a page names only its basis", async () => {
    vi.mocked(projects.getDiscovery).mockResolvedValue(ok(discovery({
      discovery_status: "completed",
      competitors_proposed: [
        { name: "Rival One", confidence: 0.6, basis: "own comparison page", basis_url: "https://acme.test/compare/rival-one" },
        { name: "Category Peer", confidence: 0.7, basis: "category peers" },
      ],
    })));
    mount();
    const found = (await screen.findByText("Rival One")).closest("li")!;
    const link = within(found).getByRole("link", { name: /acme\.test\/compare\/rival-one/ });
    expect(found.textContent).toMatch(/found on acme\.test\/compare\/rival-one/);
    expect(link).toHaveAttribute("href", "https://acme.test/compare/rival-one");
    const peer = screen.getByText("Category Peer").closest("li")!;
    expect(peer.textContent).not.toMatch(/found on/i);
    expect(within(peer).queryByRole("link")).toBeNull();
  });

  it("STORY-190: a basis_url that is not an http(s) address is never made a link", async () => {
    vi.mocked(projects.getDiscovery).mockResolvedValue(ok(discovery({
      discovery_status: "completed",
      competitors_proposed: [{ name: "Odd", confidence: 0.6, basis: "own comparison page", basis_url: "javascript:alert(1)" }],
    })));
    mount();
    const li = (await screen.findByText("Odd")).closest("li")!;
    expect(within(li).queryByRole("link")).toBeNull();
    expect(li.textContent).not.toMatch(/javascript/);
  });
});
