import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SecuritySettings } from "@/components/settings/SecuritySettings";
import type { ApiResult } from "@/lib/api/contract";

vi.mock("@/lib/env", () => ({ IS_DEMO: false, DATA_SOURCE: "api" }));
vi.mock("@/lib/api/settings", () => ({ listPasskeys: vi.fn(), renamePasskey: vi.fn(), revokePasskey: vi.fn(), listOauthLinks: vi.fn(), unlinkOauth: vi.fn(), revokeOtherSessions: vi.fn(), listMySessions: vi.fn() }));
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({ me: { data: { timezone: "UTC", active_workspace_id: "w1", user: { email: "owner@example.com" } } }, ws: "w1" }),
}));
import * as settings from "@/lib/api/settings";

const s = vi.mocked(settings);
const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null }) as ApiResult<T>;
const fail = (status: number, code: string, details?: Record<string, unknown>): ApiResult<never> =>
  ({ ok: false, status, error: { code, message: `server says ${code}`, details, request_id: "r" }, wallet: null }) as unknown as ApiResult<never>;

const calls: string[] = [];
const assign = vi.fn();
beforeEach(() => {
  vi.resetAllMocks();
  calls.length = 0;
  s.listPasskeys.mockResolvedValue(ok([]));
  s.listOauthLinks.mockResolvedValue(ok([]));
  s.listMySessions.mockResolvedValue(ok([]));
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      calls.push(url);
      return new Response(JSON.stringify({}), { status: 200, headers: { "content-type": "application/json" } });
    }),
  );
  Object.defineProperty(window, "location", { value: { ...window.location, assign }, configurable: true, writable: true });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <SecuritySettings />
    </QueryClientProvider>,
  );
}
const trigger = () => screen.getByRole("button", { name: "Sign out other sessions" });
async function confirm() {
  await userEvent.click(trigger());
  const dialog = await screen.findByRole("dialog", { name: /sign out other sessions\?/i });
  await userEvent.click(within(dialog).getByRole("button", { name: "Sign out other sessions" }));
}

describe("STORY-018: sign out other sessions", () => {
  it("STORY-018 AC-confirm: the action asks first and calls nothing until confirmed; Cancel changes nothing", async () => {
    mount();
    await userEvent.click(trigger());
    const dialog = await screen.findByRole("dialog", { name: /sign out other sessions\?/i });
    expect(dialog).toHaveTextContent(/this browser stays signed in/i);
    expect(s.revokeOtherSessions).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(s.revokeOtherSessions).not.toHaveBeenCalled();
  });

  it("STORY-018 AC-result: N > 0 reads 'Signed out N other sessions'; 1 is singular", async () => {
    s.revokeOtherSessions.mockResolvedValue(ok({ revoked_count: 3 }));
    mount();
    await confirm();
    expect(await screen.findByRole("status")).toHaveTextContent("Signed out 3 other sessions");
    s.revokeOtherSessions.mockResolvedValue(ok({ revoked_count: 1 }));
    await confirm();
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Signed out 1 other session."));
  });

  it("STORY-018 AC-zero: nothing to sign out is said plainly, not as an error", async () => {
    s.revokeOtherSessions.mockResolvedValue(ok({ revoked_count: 0 }));
    mount();
    await confirm();
    expect(await screen.findByRole("status")).toHaveTextContent("No other sessions were signed in");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("STORY-018 AC-step-up: step_up_required opens the step-up dialog; once verified the call is retried exactly once", async () => {
    s.revokeOtherSessions
      .mockResolvedValueOnce(fail(401, "step_up_required", { methods: ["webauthn", "email_otp"] }))
      .mockResolvedValue(ok({ revoked_count: 2 }));
    mount();
    await confirm();
    const dialog = await screen.findByRole("dialog", { name: /confirm it.s you/i });
    expect(s.revokeOtherSessions).toHaveBeenCalledTimes(1);
    await userEvent.click(within(dialog).getByRole("button", { name: /email me a code/i }));
    await userEvent.type(await within(dialog).findByLabelText(/code from the email/i), "12345678");
    await userEvent.click(within(dialog).getByRole("button", { name: "Verify" }));
    expect(await screen.findByText("Signed out 2 other sessions. This browser stays signed in.")).toBeInTheDocument();
    expect(s.revokeOtherSessions).toHaveBeenCalledTimes(2);
    expect(calls).toEqual(["/api/auth/otp/request", "/api/auth/otp/verify", "/api/auth/switch/w1"]);
    expect(assign).not.toHaveBeenCalled();
  });

  it("STORY-018 AC-step-up-loop: a second step_up_required after the retry is not looped on", async () => {
    s.revokeOtherSessions.mockResolvedValue(fail(401, "step_up_required", { methods: ["email_otp"] }));
    mount();
    await confirm();
    const dialog = await screen.findByRole("dialog", { name: /confirm it.s you/i });
    await userEvent.click(within(dialog).getByRole("button", { name: /email me a code/i }));
    await userEvent.type(await within(dialog).findByLabelText(/code from the email/i), "12345678");
    await userEvent.click(within(dialog).getByRole("button", { name: "Verify" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn.t confirm it.s you/i);
    expect(s.revokeOtherSessions).toHaveBeenCalledTimes(2);
  });

  it("STORY-018 AC-unauthenticated: 401 unauthenticated goes to sign-in, never to step-up", async () => {
    s.revokeOtherSessions.mockResolvedValue(fail(401, "unauthenticated"));
    mount();
    await confirm();
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/sign-in"));
    expect(screen.queryByRole("dialog", { name: /confirm it.s you/i })).toBeNull();
  });

  it("STORY-018 AC-error: any other failure says nothing was changed", async () => {
    s.revokeOtherSessions.mockResolvedValue(fail(500, "internal_error"));
    mount();
    await confirm();
    expect(await screen.findByRole("alert")).toHaveTextContent(/nothing was changed/i);
    expect(assign).not.toHaveBeenCalled();
  });
});
