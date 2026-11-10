import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api/prompts", () => ({ getPromptGeneration: vi.fn() }));
import type { ApiResult } from "@/lib/api/contract";
import { GenerationStatus } from "@/components/prompts/GenerationStatus";
import { GENERATION_FAILURE_COPY, usePromptGeneration, type GenerationState } from "@/lib/prompts/use-prompt-generation";

afterEach(cleanup);
const noop = () => {};
const show = (state: GenerationState) => render(<GenerationStatus state={state} subject="x" onRetry={noop} onCheckAgain={noop} />);
const fail = (status: number, code: string) => ({ ok: false, status, error: { code, message: `says ${code}`, request_id: "r" }, wallet: null }) as unknown as ApiResult<never>;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;

describe("review B8 item 2: Try again is offered only where trying again can help", () => {
  it("a project that no longer exists offers no Try again", () => {
    show({ phase: "failed", code: "project_not_found", message: GENERATION_FAILURE_COPY.project_not_found });
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /try again/i })).toBeNull();
  });

  it("the other failure codes still do", () => {
    show({ phase: "failed", code: "dispatch_failed", message: "m" });
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
  });

  it.each([
    [403, "forbidden", false],
    [422, "validation_failed", false],
    [402, "insufficient_credits", false],
    [500, "internal_error", true],
    [503, "degraded", true],
  ])("a start refused with %i %s: retryable=%s", async (status, code, retryable) => {
    const { result: h } = renderHook(() => usePromptGeneration("w1"), { wrapper });
    await act(async () => void h.current.start("p1", async () => fail(status, code)));
    expect(h.current.state).toMatchObject({ phase: "error", polling: false, retryable });
    cleanup();
    show(h.current.state);
    expect(screen.queryByRole("button", { name: /try again/i }) !== null).toBe(retryable);
  });
});
