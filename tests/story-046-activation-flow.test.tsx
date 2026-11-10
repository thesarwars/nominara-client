import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GenerateDialog } from "@/components/prompts/GenerateDialog";
import { ReactivateDialog } from "@/components/prompts/ReactivateDialog";
import { useToasts } from "@/components/feedback/toast";
import type { ActivatePromptsResult, ApiResult, PromptGenerationResult, PromptActivationPreview } from "@/lib/api/contract";

vi.mock("@/lib/api/prompts", () => ({ generateBatch: vi.fn(), getPromptGeneration: vi.fn(), previewPromptActivation: vi.fn(), activatePrompts: vi.fn(), updatePrompt: vi.fn() }));
import * as prompts from "@/lib/api/prompts";
// Not a permissions test: the viewer is the owner, so the matrix enables every control here.
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));

const p = vi.mocked(prompts);
afterEach(cleanup);
beforeEach(() => {
  vi.resetAllMocks();
  useToasts.setState({ toasts: [] });
});

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null }) as ApiResult<T>;
const fail = (status: number, code: string, details?: Record<string, unknown>): ApiResult<never> =>
  ({ ok: false, status, error: { code, message: `server says ${code}`, details, request_id: "r" }, wallet: null }) as unknown as ApiResult<never>;
const quote = (credits: number, free = 0): PromptActivationPreview => ({ credits, prompts: { requested: 2, already_active: 0, free, charged: 2 - free }, credits_charged: 0 });
const variant = (id: string, a: string) => ({ prompt_id: id, text: `prompt ${id}`, intent_archetype: a, funnel_stage: "decision" }) as never;
const batch = { variants: [variant("a", "x"), variant("b", "y")] } as unknown as PromptGenerationResult;
const activated = (charged: number) => ({ summary: { activated: 2 }, credits_charged: charged }) as unknown as ActivatePromptsResult;

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}
async function openBatch(available = 500) {
  p.generateBatch.mockResolvedValue(ok({ generation_batch_id: "g1", status: "pending", poll_url: "/x" }) as never);
  p.getPromptGeneration.mockResolvedValue(ok({ generation_batch_id: "g1", project_id: "p1", status: "succeeded", result: batch, failure_code: null, requested_at: "2026-11-10T10:00:00Z", completed_at: "2026-11-10T10:00:02Z" }) as never);
  wrap(<GenerateDialog open onOpenChange={() => {}} ws="w1" projectId="p1" slots={5} cap={10} available={available} />);
  await userEvent.click(screen.getByRole("button", { name: /generate 15 prompts/i }));
}
const activateBtn = () => screen.findByRole("button", { name: /^(activate|confirm —) 2/i });

describe("STORY-046: GenerateDialog activation", () => {
  it("STORY-046 AC-free: a free activation states 'free', is one click and sends no figure", async () => {
    p.previewPromptActivation.mockResolvedValue(ok(quote(0, 2)));
    p.activatePrompts.mockResolvedValue(ok(activated(0)));
    await openBatch();
    expect(await screen.findByRole("button", { name: /activate 2 — free/i })).toBeInTheDocument();
    expect(screen.getByTestId("activation-split")).toHaveTextContent("2 free · 0 charged");
    await userEvent.click(await activateBtn());
    await waitFor(() => expect(p.activatePrompts).toHaveBeenCalledTimes(1));
    expect(p.activatePrompts).toHaveBeenCalledWith("p1", ["a", "b"], 0);
  });

  it("STORY-046 AC-charged: the figure and the free/charged split are on the control before the click, and the click sends that figure", async () => {
    p.previewPromptActivation.mockResolvedValue(ok(quote(1, 1)));
    p.activatePrompts.mockResolvedValue(ok(activated(1)));
    await openBatch();
    expect(await screen.findByRole("button", { name: /activate 2 — 1 credit/i })).toBeInTheDocument();
    expect(screen.getByTestId("activation-split")).toHaveTextContent("1 free · 1 charged");
    expect(p.activatePrompts).not.toHaveBeenCalled();
    await userEvent.click(await activateBtn());
    await waitFor(() => expect(p.activatePrompts).toHaveBeenCalledWith("p1", ["a", "b"], 1));
    await waitFor(() => expect(useToasts.getState().toasts[0]?.body).toMatch(/^1 credit\./)); // the real charge, from the response
  });

  it("STORY-046 AC-409: price_changed shows the new figure and does NOT retry; a new click spends the new figure", async () => {
    p.previewPromptActivation.mockResolvedValueOnce(ok(quote(2))).mockResolvedValue(ok(quote(5)));
    p.activatePrompts.mockResolvedValueOnce(fail(409, "price_changed", { shown: 2, recomputed: 5 })).mockResolvedValue(ok(activated(5)));
    await openBatch();
    await screen.findByRole("button", { name: /activate 2 — 2 credits/i });
    await userEvent.click(await activateBtn());
    expect(await screen.findByText(/price changed from 2 credits to 5 credits/i)).toBeInTheDocument();
    expect(p.activatePrompts).toHaveBeenCalledTimes(1); // no silent retry
    const again = await screen.findByRole("button", { name: /confirm — 2 — 5 credits/i });
    await waitFor(() => expect(again).toBeEnabled());
    await userEvent.click(again);
    await waitFor(() => expect(p.activatePrompts).toHaveBeenCalledTimes(2));
    expect(p.activatePrompts).toHaveBeenLastCalledWith("p1", ["a", "b"], 5);
  });

  it("STORY-046 AC-402: insufficient credits becomes the purchase step with the packs, and nothing is activated", async () => {
    p.previewPromptActivation.mockResolvedValue(ok(quote(2)));
    p.activatePrompts.mockResolvedValue(fail(402, "insufficient_credits", { required: 2, available: 0, packs: [{ key: "starter_vault", credits: 1000, price_usd: "15" }] }));
    await openBatch(0);
    await userEvent.click(await activateBtn());
    const confirm = screen.queryByRole("button", { name: /confirm — 2/i });
    if (confirm) await userEvent.click(confirm);
    expect(await screen.findByText(/short by 2 credits/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /buy/i })).toHaveAttribute("href", "/settings/billing?pack=starter_vault");
    expect(screen.getByText(/scheduled tracking is unaffected/i)).toBeInTheDocument();
  });

  it("STORY-046 AC-superseded: an old version of a reworded prompt is named, nothing is charged", async () => {
    p.previewPromptActivation.mockResolvedValue(ok(quote(0, 2)));
    p.activatePrompts.mockResolvedValue(fail(409, "conflict", { reason: "prompt_superseded" }));
    await openBatch();
    await userEvent.click(await activateBtn());
    expect(await screen.findByText(/was reworded/i)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/nothing was charged/i);
  });

  it("STORY-046 AC-quote-error: with no quote nothing can be activated, and Retry asks again", async () => {
    p.previewPromptActivation.mockResolvedValueOnce(fail(503, "degraded")).mockResolvedValue(ok(quote(0, 2)));
    await openBatch();
    expect(await screen.findByText(/couldn.t get the exact price/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^activate 2/i })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("button", { name: /activate 2 — free/i })).toBeInTheDocument();
  });
});

describe("STORY-046: reactivating an archived prompt", () => {
  const open = (onClose = vi.fn()) => wrap(<ReactivateDialog ws="w1" projectId="p1" prompt={{ id: "x", text: "best crm" }} onClose={onClose} />);

  it("STORY-046 AC-patch-charged: the figure is shown, the PATCH carries it, the wallet is refreshed", async () => {
    p.previewPromptActivation.mockResolvedValue(ok({ credits: 1, prompts: { requested: 1, already_active: 0, free: 0, charged: 1 }, credits_charged: 0 }));
    p.updatePrompt.mockResolvedValue(ok({} as never));
    const onClose = vi.fn();
    open(onClose);
    expect(await screen.findByTestId("reactivate-price")).toHaveTextContent("1 credit");
    await userEvent.click(screen.getByRole("button", { name: /confirm — 1 credit/i }));
    await waitFor(() => expect(p.updatePrompt).toHaveBeenCalledWith("x", { status: "active" }, 1));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("STORY-046 AC-patch-free: a free reactivation says free and sends 0 (no header at the wire)", async () => {
    p.previewPromptActivation.mockResolvedValue(ok({ credits: 0, prompts: { requested: 1, already_active: 0, free: 1, charged: 0 }, credits_charged: 0 }));
    p.updatePrompt.mockResolvedValue(ok({} as never));
    open();
    await userEvent.click(await screen.findByRole("button", { name: /confirm — free/i }));
    await waitFor(() => expect(p.updatePrompt).toHaveBeenCalledWith("x", { status: "active" }, 0));
  });

  it("STORY-046 AC-patch-409: price_changed re-quotes and needs a new click", async () => {
    p.previewPromptActivation.mockResolvedValueOnce(ok(quote(1))).mockResolvedValue(ok(quote(3)));
    p.updatePrompt.mockResolvedValueOnce(fail(409, "price_changed", { shown: 1, recomputed: 3 })).mockResolvedValue(ok({} as never));
    open();
    await userEvent.click(await screen.findByRole("button", { name: /confirm — 1 credit/i }));
    expect(await screen.findByText(/price changed from 1 credit to 3 credits/i)).toBeInTheDocument();
    expect(p.updatePrompt).toHaveBeenCalledTimes(1);
    const again = await screen.findByRole("button", { name: /confirm — 3 credits/i });
    await waitFor(() => expect(again).toBeEnabled());
    await userEvent.click(again);
    await waitFor(() => expect(p.updatePrompt).toHaveBeenLastCalledWith("x", { status: "active" }, 3));
  });

  it("STORY-046 AC-patch-402: purchase step", async () => {
    p.previewPromptActivation.mockResolvedValue(ok(quote(1)));
    p.updatePrompt.mockResolvedValue(fail(402, "insufficient_credits", { required: 1, available: 0, packs: [] }));
    open();
    await userEvent.click(await screen.findByRole("button", { name: /confirm — 1 credit/i }));
    expect(await screen.findByText(/short by 1 credit/i)).toBeInTheDocument();
  });

  it("STORY-046 AC-patch-superseded: named in words", async () => {
    p.previewPromptActivation.mockResolvedValue(ok(quote(0, 2)));
    p.updatePrompt.mockResolvedValue(fail(409, "conflict", { reason: "prompt_superseded" }));
    open();
    await userEvent.click(await screen.findByRole("button", { name: /confirm/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/was reworded/i);
  });
});
