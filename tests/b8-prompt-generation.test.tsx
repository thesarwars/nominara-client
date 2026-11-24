import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, back: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/api/projects", () => ({ createProject: vi.fn(), fingerprintUrl: vi.fn(), generatePrompts: vi.fn(), listProjects: vi.fn() }));
vi.mock("@/lib/api/categories", () => ({ listBusinessCategories: vi.fn() }));
vi.mock("@/lib/api/prompts", () => ({ listPrompts: vi.fn(), generateBatch: vi.fn(), getPromptGeneration: vi.fn(), previewPromptActivation: vi.fn(), activatePrompts: vi.fn(), updatePrompt: vi.fn() }));
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));
vi.mock("@/lib/session", async (orig) => {
  const real = await orig<typeof import("@/lib/session")>();
  return { ...real, useWorkspaceId: () => "w1", useWalletSink: () => () => {}, useEntitlements: () => ({ isLoading: false, data: { plan_key: "business", entitlements: Object.fromEntries(Object.entries({ "prompts.max_per_project": 50, "prompts.max_total": 100, "prompts.free_at_creation": 10, "competitors.max_per_project": 10, "projects.max": 5 }).map(([k, value]) => [k, { value, live: true }])) } }) };
});
vi.mock("@/components/shell/useShell", () => ({ useShell: () => ({ projects: { isLoading: false, data: [] } }) }));
import * as projects from "@/lib/api/projects";
import * as prompts from "@/lib/api/prompts";
import * as categories from "@/lib/api/categories";
import type { ApiResult } from "@/lib/api/contract";
import { GENERATION_CEILING_MS, GENERATION_POLL_MS, usePromptGeneration } from "@/lib/prompts/use-prompt-generation";
import { ProjectStep } from "@/components/onboarding/ProjectStep";
import { GenerateDialog } from "@/components/prompts/GenerateDialog";

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null }) as ApiResult<T>;
const fail = (status: number, code: string, message = `server says ${code}`): ApiResult<never> => ({ ok: false, status, error: { code, message, request_id: "r" }, wallet: null }) as unknown as ApiResult<never>;
const accepted = (id = "g1") => ok({ generation_batch_id: id, status: "pending", poll_url: `/v1/projects/p1/prompts/generations/${id}` }) as never;
const variant = (id: string, a: string) => ({ prompt_id: id, text: `prompt ${id}`, intent_archetype: a, funnel_stage: "decision", novelty: { max_cosine_to_existing: null, nearest_prompt_id: null } });
const result = { generation_batch_id: "g1", variants: [variant("a", "x"), variant("b", "y")], rejected: [], coverage: [], summary: { requested: 15, generated: 2, accepted: 2, rejected_duplicate: 0, activated: 0, priority_flagged: 0 }, cached: false };
const generation = (status: string, over: object = {}) => ok({ generation_batch_id: "g1", project_id: "p1", status, result: null, failure_code: null, requested_at: "2026-11-10T10:00:00Z", completed_at: null, ...over }) as never;
const succeeded = () => generation("succeeded", { result, completed_at: "2026-11-10T10:00:03Z" });
const failed = (failure_code: string) => generation("failed", { failure_code, completed_at: "2026-11-10T10:00:03Z" });

const read = vi.mocked(prompts.getPromptGeneration);
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;

beforeEach(() => {
  vi.resetAllMocks();
  push.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("STORY-045 decision 95(a): the generation hook", () => {
  const setup = () => {
    vi.useFakeTimers();
    return renderHook(() => usePromptGeneration("w1"), { wrapper });
  };
  const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

  it("STORY-045 95(a): a 202 is answered with a generating state, polled until it succeeds, then the result is read (novelty null stays null)", async () => {
    read.mockResolvedValueOnce(generation("pending")).mockResolvedValueOnce(generation("running")).mockResolvedValue(succeeded());
    const { result: h } = setup();
    await act(async () => void h.current.start("p1", async () => accepted()));
    await advance(0);
    expect(h.current.state.phase).toBe("generating");
    await advance(GENERATION_POLL_MS * 3);
    expect(h.current.state.phase).toBe("succeeded");
    const state = h.current.state as unknown as { phase: "succeeded"; result: typeof result };
    expect(state.result.variants).toHaveLength(2);
    expect(state.result.variants[0]!.novelty.max_cosine_to_existing).toBeNull();
    expect(read).toHaveBeenCalledWith("p1", "g1");
  });

  it("STORY-045 95(a): polling stops once the generation settles", async () => {
    read.mockResolvedValue(succeeded());
    const { result: h } = setup();
    await act(async () => void h.current.start("p1", async () => accepted()));
    await advance(0);
    const settledCalls = read.mock.calls.length;
    await advance(GENERATION_POLL_MS * 10);
    expect(read).toHaveBeenCalledTimes(settledCalls);
  });

  it("STORY-045 95(a): polling stops when the screen unmounts mid-generation", async () => {
    read.mockResolvedValue(generation("running"));
    const { result: h, unmount } = setup();
    await act(async () => void h.current.start("p1", async () => accepted()));
    await advance(GENERATION_POLL_MS * 2);
    const before = read.mock.calls.length;
    expect(before).toBeGreaterThan(1);
    unmount();
    await advance(GENERATION_POLL_MS * 10);
    expect(read).toHaveBeenCalledTimes(before);
  });

  it("STORY-045 95(a): polling has a ceiling; past it the state is 'slow', polling stops, and checking again reads once more", async () => {
    read.mockResolvedValue(generation("running"));
    const { result: h } = setup();
    await act(async () => void h.current.start("p1", async () => accepted()));
    await advance(GENERATION_CEILING_MS + GENERATION_POLL_MS);
    expect(h.current.state.phase).toBe("slow");
    const atCeiling = read.mock.calls.length;
    await advance(GENERATION_POLL_MS * 10);
    expect(read).toHaveBeenCalledTimes(atCeiling);
    read.mockResolvedValue(succeeded());
    await act(async () => h.current.checkAgain());
    await advance(0);
    expect(h.current.state.phase).toBe("succeeded");
  });

  it.each([
    ["dispatch_failed", /couldn.t start/i],
    ["project_not_found", /no longer exists/i],
    ["generation_failed", /didn.t finish/i],
  ])("STORY-045 95(a): failure_code %s is said in plain words, charges nothing, and retry starts a fresh generation", async (code, words) => {
    read.mockImplementation((async (_p: string, id: string) => (id === "g1" ? failed(code) : succeeded())) as never);
    const start = vi.fn().mockResolvedValueOnce(accepted("g1")).mockResolvedValueOnce(accepted("g2"));
    const { result: h } = setup();
    await act(async () => void h.current.start("p1", start));
    await advance(0);
    const s = h.current.state as { phase: "failed"; message: string; code: string };
    expect(s.phase).toBe("failed");
    expect(s.code).toBe(code);
    expect(s.message).toMatch(words);
    expect(s.message).toMatch(/nothing was charged/i);
    await act(async () => h.current.retry());
    await advance(0);
    expect(start).toHaveBeenCalledTimes(2);
    expect(h.current.state.phase).toBe("succeeded");
  });

  it("STORY-045 95(a): a start the API refuses shows its own reason and can be retried; no poll is made", async () => {
    const { result: h } = setup();
    await act(async () => void h.current.start("p1", async () => fail(403, "forbidden", "You need prompt:write.")));
    expect(h.current.state).toMatchObject({ phase: "error", message: "You need prompt:write." });
    expect(read).not.toHaveBeenCalled();
  });

  it("STORY-045 95(a): a poll that errors stops polling and says so, with a way to check again", async () => {
    read.mockResolvedValue(fail(503, "degraded", "The service could not be reached."));
    const { result: h } = setup();
    await act(async () => void h.current.start("p1", async () => accepted()));
    await advance(GENERATION_POLL_MS * 5);
    expect(h.current.state).toMatchObject({ phase: "error" });
    const calls = read.mock.calls.length;
    await advance(GENERATION_POLL_MS * 5);
    expect(read).toHaveBeenCalledTimes(calls);
  });
});

describe("STORY-045 95(a): the prompts screen", () => {
  const open = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><GenerateDialog open onOpenChange={() => {}} ws="w1" projectId="p1" slots={5} cap={10} available={500} /></QueryClientProvider>);

  it("STORY-045 95(a): Generate shows a generating state (not a blank dialog), then the candidates from `result`", async () => {
    let settle!: (v: ApiResult<unknown>) => void;
    vi.mocked(prompts.generateBatch).mockResolvedValue(accepted() as never);
    read.mockImplementationOnce(() => new Promise((r) => (settle = r as never)) as never);
    vi.mocked(prompts.previewPromptActivation).mockResolvedValue(ok({ credits: 0, prompts: { requested: 2, already_active: 0, free: 2, charged: 0 }, credits_charged: 0 }) as never);
    open();
    await userEvent.click(screen.getByRole("button", { name: /generate 15 prompts/i }));
    expect(await screen.findByRole("status")).toHaveTextContent(/writing your prompts/i);
    expect(screen.queryByText("prompt a")).toBeNull();
    await act(async () => settle(succeeded()));
    expect(await screen.findByText("prompt a")).toBeInTheDocument();
    expect(screen.getByText("prompt b")).toBeInTheDocument();
  });

  it("STORY-045 95(a): a failed generation says why in words and Try again asks for a new one", async () => {
    vi.mocked(prompts.generateBatch).mockResolvedValue(accepted() as never);
    read.mockResolvedValueOnce(failed("generation_failed") as never).mockResolvedValue(succeeded() as never);
    vi.mocked(prompts.previewPromptActivation).mockResolvedValue(ok({ credits: 0, prompts: { requested: 2, already_active: 0, free: 2, charged: 0 }, credits_charged: 0 }) as never);
    open();
    await userEvent.click(screen.getByRole("button", { name: /generate 15 prompts/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/didn.t finish/i);
    await userEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByText("prompt a")).toBeInTheDocument();
    expect(prompts.generateBatch).toHaveBeenCalledTimes(2);
  });
});

describe("STORY-045 95(a) / STORY-088: onboarding's project step", () => {
  const mount = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ProjectStep /></QueryClientProvider>);
  beforeEach(() => {
    vi.mocked(projects.fingerprintUrl).mockResolvedValue(fail(501, "not_found") as never);
    vi.mocked(categories.listBusinessCategories).mockResolvedValue(ok([]) as never);
    vi.mocked(projects.createProject).mockResolvedValue(ok({ project_id: "p1" }) as never);
    vi.mocked(projects.generatePrompts).mockResolvedValue(accepted() as never);
    vi.mocked(projects.listProjects).mockResolvedValue(ok([{ id: "p1", slug: "acme" }]) as never);
  });
  const create = async () => {
    await userEvent.type(screen.getByLabelText(/website url/i), "https://acme.com");
    await userEvent.click(screen.getByRole("button", { name: /create project/i }));
  };

  it("STORY-045 95(a): after the project is created the step shows the generating state and moves on only when the prompts exist", async () => {
    let settle!: (v: unknown) => void;
    read.mockImplementationOnce(() => new Promise((r) => (settle = r)) as never);
    mount();
    await create();
    expect(await screen.findByRole("status")).toHaveTextContent(/writing your first prompts/i);
    expect(push).not.toHaveBeenCalled();
    await act(async () => settle(succeeded()));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/p/acme/overview?onboarding=first-results"));
    expect(projects.generatePrompts).toHaveBeenCalledWith("p1", 1);
  });

  it("STORY-088: once the prompts exist, the free allowance is activated before the project opens ('the first 10 start tracking now')", async () => {
    const row = (id: string, is_priority = false) => ({ id, status: "archived", is_priority, generation_source: "generated" });
    vi.mocked(prompts.listPrompts).mockResolvedValue({ ok: true, status: 200, data: { prompts: [row("q1"), row("q2", true)] }, wallet: null } as never);
    vi.mocked(prompts.previewPromptActivation).mockResolvedValue({ ok: true, status: 200, data: { credits: 0, prompts: { requested: 2, already_active: 0, free: 2, charged: 0 }, credits_charged: 0 }, wallet: null } as never);
    vi.mocked(prompts.activatePrompts).mockResolvedValue({ ok: true, status: 200, data: {}, wallet: null } as never);
    read.mockResolvedValueOnce(succeeded() as never);
    mount();
    await create();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/p/acme/overview?onboarding=first-results"));
    expect(prompts.activatePrompts).toHaveBeenCalledWith("p1", ["q2", "q1"]);
    expect(vi.mocked(prompts.activatePrompts).mock.invocationCallOrder[0]!).toBeLessThan(push.mock.invocationCallOrder[0]!);
  });

  it("STORY-045 95(a): a failed generation does not strand the new project: say so, offer Try again, and a way on without the prompts", async () => {
    read.mockResolvedValueOnce(failed("dispatch_failed") as never);
    mount();
    await create();
    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn.t start/i);
    expect(push).not.toHaveBeenCalled();
    read.mockResolvedValue(succeeded() as never);
    await userEvent.click(screen.getByRole("button", { name: /try again/i }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/p/acme/overview?onboarding=first-results"));
    expect(projects.generatePrompts).toHaveBeenCalledTimes(2);
    expect(projects.createProject).toHaveBeenCalledTimes(1);
  });

  it("STORY-045 95(a): 'Continue without these prompts' opens the project", async () => {
    read.mockResolvedValueOnce(failed("generation_failed") as never);
    mount();
    await create();
    await userEvent.click(await screen.findByRole("button", { name: /continue without these prompts/i }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/p/acme/overview?onboarding=first-results"));
  });
});
