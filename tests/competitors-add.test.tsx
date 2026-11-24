import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api/competitors", () => ({ trackCompetitor: vi.fn() }));
vi.mock("@/lib/api/projects", () => ({ getDiscovery: vi.fn(), confirmProposedCompetitors: vi.fn() }));
import * as competitors from "@/lib/api/competitors";
import * as projects from "@/lib/api/projects";
import { AddCompetitor } from "@/components/competitors/AddCompetitor";

const ok = (data: unknown) => ({ ok: true, status: 200, data, wallet: null }) as never;
const refused = (status: number, code: string, message: string, details?: unknown) => ({ ok: false, status, error: { code, message, request_id: "r", ...(details ? { details } : {}) }, wallet: null }) as never;
const discovery = (proposed: { name: string; basis: string; confidence: number }[]) => ok({ discovery_status: "completed", fields: {}, competitors_proposed: proposed, prompts_generated: [], prompts_free_remaining: 0, credits_charged: 0, low_confidence_fields: [], duration_ms: 1 });

function mount(tracked: string[] = [], onTracked = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <AddCompetitor ws="w1" projectId="p1" tracked={tracked} onTracked={onTracked} />
    </QueryClientProvider>,
  );
  return onTracked;
}

afterEach(cleanup);
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(projects.getDiscovery).mockResolvedValue(discovery([]));
});

describe("Competitors · add by name (owner gap, decision 112c)", () => {
  it("tracks a competitor by name and optional domain", async () => {
    vi.mocked(competitors.trackCompetitor).mockResolvedValue(ok({ entity_id: "e1", name: "Profound", backfilled_days: 90, credits_charged: 0 }));
    const onTracked = mount();
    await userEvent.type(screen.getByLabelText("Competitor name"), "Profound");
    await userEvent.type(screen.getByLabelText("Website (optional)"), "tryprofound.com");
    await userEvent.click(screen.getByRole("button", { name: "Add competitor" }));
    await waitFor(() => expect(competitors.trackCompetitor).toHaveBeenCalledWith("p1", "Profound", "tryprofound.com"));
    expect(onTracked).toHaveBeenCalledWith("Profound");
    expect(screen.getByLabelText("Competitor name")).toHaveValue("");
  });

  it("an empty name sends nothing", async () => {
    mount();
    await userEvent.click(screen.getByRole("button", { name: "Add competitor" }));
    expect(competitors.trackCompetitor).not.toHaveBeenCalled();
  });

  it("says a duplicate plainly", async () => {
    vi.mocked(competitors.trackCompetitor).mockResolvedValue(refused(409, "conflict", "this competitor is already tracked"));
    mount();
    await userEvent.type(screen.getByLabelText("Competitor name"), "Profound");
    await userEvent.click(screen.getByRole("button", { name: "Add competitor" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Profound is already tracked.");
  });

  it("shows the API's cap refusal in its own words", async () => {
    vi.mocked(competitors.trackCompetitor).mockResolvedValue(refused(403, "entitlement_exceeded", "This project already tracks 10 competitors."));
    mount();
    await userEvent.type(screen.getByLabelText("Competitor name"), "Eleventh");
    await userEvent.click(screen.getByRole("button", { name: "Add competitor" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/10 competitors/);
  });
});

describe("Competitors · discovery's suggestions", () => {
  it("lists proposals not yet tracked, and Accept confirms through discovery (STORY-044 AC5)", async () => {
    vi.mocked(projects.getDiscovery).mockResolvedValue(discovery([{ name: "Peec AI", basis: "own comparison page", confidence: 0.8 }, { name: "Semrush", basis: "own comparison page", confidence: 0.8 }]));
    vi.mocked(projects.confirmProposedCompetitors).mockResolvedValue(discovery([]));
    const onTracked = mount(["semrush"]);
    const item = await screen.findByText("Peec AI");
    expect(screen.queryByText("Semrush")).toBeNull();
    expect(item.closest("li")).toHaveTextContent(/own comparison page/);
    await userEvent.click(screen.getByRole("button", { name: "Accept Peec AI" }));
    await waitFor(() => expect(projects.confirmProposedCompetitors).toHaveBeenCalledWith("p1", [{ name: "Peec AI" }]));
    expect(onTracked).toHaveBeenCalledWith("Peec AI");
  });

  it("an Accept refused at the cap says so", async () => {
    vi.mocked(projects.getDiscovery).mockResolvedValue(discovery([{ name: "Peec AI", basis: "category peers", confidence: 0.7 }]));
    vi.mocked(projects.confirmProposedCompetitors).mockResolvedValue(refused(403, "entitlement_exceeded", "This project already tracks 10 competitors."));
    mount();
    await userEvent.click(await screen.findByRole("button", { name: "Accept Peec AI" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/10 competitors/);
  });
});
