import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));
vi.mock("@/lib/api/projects", () => ({ getDiscovery: vi.fn(), confirmDiscovery: vi.fn() }));
vi.mock("@/lib/api/tracking", () => ({ retryFirstRun: vi.fn() }));
vi.mock("@/lib/api/categories", () => ({ listBusinessCategories: vi.fn() }));
vi.mock("@/lib/api/prompts", () => ({ listPrompts: vi.fn(), previewPromptActivation: vi.fn(), activatePrompts: vi.fn() }));
vi.mock("@/lib/realtime/live-runs", () => ({ useLiveRunForProject: () => undefined }));
import * as categories from "@/lib/api/categories";
import * as projects from "@/lib/api/projects";
import * as prompts from "@/lib/api/prompts";
import { FirstResults } from "@/components/overview/FirstResults";

const ok = (data: unknown) => ({ ok: true, status: 200, data, wallet: null }) as never;
const disc = (status: string) => ({ discovery_status: status, duration_ms: null, competitors_proposed: [], prompts_generated: [], prompts_free_remaining: 10, credits_charged: 0, fields: {}, low_confidence_fields: [] });
const row = (id: string) => ({ id, status: "archived", is_priority: false, generation_source: "discovery" });

let qc: QueryClient;
const tree = (allowance: number) => (
  <QueryClientProvider client={qc}>
    <FirstResults ws="w1" projectId="p1" engineCount={3} freeAllowance={allowance} onDone={vi.fn()} />
  </QueryClientProvider>
);
beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(categories.listBusinessCategories).mockResolvedValue(ok([]));
  vi.mocked(projects.getDiscovery).mockResolvedValue(ok(disc("completed")));
  vi.mocked(prompts.listPrompts).mockResolvedValue(ok({ prompts: [row("a"), row("b")] }));
  vi.mocked(prompts.previewPromptActivation).mockResolvedValue(ok({ credits: 0, prompts: { requested: 2, already_active: 0, free: 2, charged: 0 }, credits_charged: 0 }));
  vi.mocked(prompts.activatePrompts).mockResolvedValue(ok({}));
});
afterEach(cleanup);

describe("Gap A11 zero-pass free activation", () => {
  it("FR-ONB-02c: a zero-pass project activates the free allowance once discovery has settled", async () => {
    render(tree(10));
    await waitFor(() => expect(prompts.activatePrompts).toHaveBeenCalledWith("p1", ["a", "b"]));
  });

  it("FR-ONB-02c: nothing is activated while discovery is still running", async () => {
    vi.mocked(projects.getDiscovery).mockResolvedValue(ok(disc("running")));
    render(tree(10));
    await waitFor(() => expect(projects.getDiscovery).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(prompts.listPrompts).not.toHaveBeenCalled();
    expect(prompts.activatePrompts).not.toHaveBeenCalled();
  });

  it("FR-ONB-02c: activates exactly once across re-renders and a remount (reload)", async () => {
    const { rerender, unmount } = render(tree(10));
    await waitFor(() => expect(prompts.activatePrompts).toHaveBeenCalledTimes(1));
    rerender(tree(10));
    unmount();
    render(tree(10));
    await new Promise((r) => setTimeout(r, 50));
    expect(prompts.activatePrompts).toHaveBeenCalledTimes(1);
  });

  it("FR-ONB-02c: a zero allowance (the normal passes > 0 path) activates nothing here", async () => {
    render(tree(0));
    await waitFor(() => expect(projects.getDiscovery).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(prompts.listPrompts).not.toHaveBeenCalled();
    expect(prompts.activatePrompts).not.toHaveBeenCalled();
  });

  it("FR-ONB-02c: a failed discovery read activates nothing", async () => {
    vi.mocked(projects.getDiscovery).mockResolvedValue({ ok: false, status: 500, error: { code: "x", message: "down" }, wallet: null } as never);
    render(tree(10));
    await new Promise((r) => setTimeout(r, 80));
    expect(prompts.activatePrompts).not.toHaveBeenCalled();
  });

  it("FR-ONB-02c: nothing free to activate means no activation call", async () => {
    vi.mocked(prompts.previewPromptActivation).mockResolvedValue(ok({ credits: 2, prompts: { requested: 2, already_active: 0, free: 0, charged: 2 }, credits_charged: 0 }));
    render(tree(10));
    await waitFor(() => expect(prompts.previewPromptActivation).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 30));
    expect(prompts.activatePrompts).not.toHaveBeenCalled();
  });
});
