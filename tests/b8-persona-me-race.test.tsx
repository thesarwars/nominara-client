import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn(), back: vi.fn() }) }));
vi.mock("@/lib/api/session", () => ({ getMe: vi.fn(), savePersona: vi.fn() }));
vi.mock("@/lib/api/notifications", () => ({ updateSentimentAlerts: vi.fn() }));
import * as session from "@/lib/api/session";
import { PersonaStep } from "@/components/onboarding/PersonaStep";

const ok = (data: unknown) => ({ ok: true, status: 200, data, wallet: null }) as never;

beforeEach(() => {
  vi.resetAllMocks();
  push.mockReset();
  sessionStorage.clear();
  vi.mocked(session.savePersona).mockResolvedValue(ok({}));
});
afterEach(() => cleanup());

describe("batch 8 e2e finding: turning sentiment alerts off before the account has loaded", () => {
  it("waits for the account, keeps the 'off' for that user, and moves on instead of showing an error", async () => {
    let release!: () => void;
    const loaded = new Promise<void>((r) => (release = r));
    vi.mocked(session.getMe).mockImplementation(async () => {
      await loaded;
      return ok({ persona: null, active_workspace_id: null, user: { user_id: "u9" } });
    });
    const u = userEvent.setup();
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PersonaStep /></QueryClientProvider>);
    await u.click(screen.getByRole("checkbox", { name: /sentiment alerts/i }));
    await u.click(screen.getByRole("button", { name: "Skip — use mixed defaults" }));
    release();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/onboarding/workspace"));
    expect(screen.queryByText(/could not be kept/i)).toBeNull();
    expect(JSON.stringify(Object.values(sessionStorage))).toContain("u9");
  });
});
