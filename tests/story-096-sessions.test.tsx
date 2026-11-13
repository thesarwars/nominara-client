import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SecuritySettings } from "@/components/settings/SecuritySettings";
import type { ApiResult, MySession } from "@/lib/api/contract";

vi.mock("@/lib/env", () => ({ IS_DEMO: false, DATA_SOURCE: "api" }));
vi.mock("@/lib/api/settings", () => ({ listPasskeys: vi.fn(), renamePasskey: vi.fn(), revokePasskey: vi.fn(), listOauthLinks: vi.fn(), unlinkOauth: vi.fn(), revokeOtherSessions: vi.fn(), listMySessions: vi.fn(), revokeMySession: vi.fn() }));
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({ me: { data: { timezone: "UTC", active_workspace_id: "w1", user: { email: "owner@example.com" } } }, ws: "w1" }),
}));
import * as settings from "@/lib/api/settings";

const s = vi.mocked(settings);
const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null }) as ApiResult<T>;
const fail = (status: number, code: string, details?: Record<string, unknown>): ApiResult<never> =>
  ({ ok: false, status, error: { code, message: `server says ${code}`, details, request_id: "r" }, wallet: null }) as unknown as ApiResult<never>;

const here: MySession = { id: "s-here", browser: "Chrome", os: "macOS", device_type: "desktop", created_at: "2026-11-10T09:00:00Z", last_active_at: "2026-11-13T08:00:00Z", current: true };
const phone: MySession = { id: "s-phone", browser: "Safari", os: "iOS", device_type: "mobile", created_at: "2026-11-05T09:00:00Z", last_active_at: "2026-11-12T08:00:00Z", current: false };
const unknown: MySession = { id: "s-x", browser: null, os: null, device_type: null, created_at: "2026-11-01T09:00:00Z", last_active_at: "2026-11-01T09:00:00Z", current: false };

const assign = vi.fn();
beforeEach(() => {
  vi.resetAllMocks();
  s.listPasskeys.mockResolvedValue(ok([]));
  s.listOauthLinks.mockResolvedValue(ok([]));
  s.listMySessions.mockResolvedValue(ok([here, phone, unknown]));
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200, headers: { "content-type": "application/json" } })));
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
const row = async (name: RegExp) => within(await screen.findByRole("list", { name: "Your sessions" })).getByText(name).closest("li") as HTMLElement;

describe("STORY-096 AC4: sessions list", () => {
  it("STORY-096 AC4: each session shows browser, OS, device type and both times; the current one is marked in words", async () => {
    mount();
    const mine = await row(/Chrome on macOS/);
    expect(mine).toHaveTextContent("Desktop");
    expect(mine).toHaveTextContent("This session");
    expect(mine).toHaveTextContent(/signed in Nov 10/i);
    expect(mine).toHaveTextContent(/last active Nov 13/i);
    const other = await row(/Safari on iOS/);
    expect(other).toHaveTextContent("Mobile");
    expect(other).not.toHaveTextContent("This session");
  });

  it("STORY-096 AC4: an unrecognised user agent reads 'Unknown device', never a blank or an IP", async () => {
    mount();
    expect(await row(/Unknown device/)).toBeInTheDocument();
  });

  it("STORY-096 AC4: a failed list says so with a retry, and Retry loads it again", async () => {
    s.listMySessions.mockResolvedValueOnce(fail(500, "internal_error"));
    mount();
    const retry = await screen.findByRole("button", { name: /retry/i });
    await userEvent.click(retry);
    expect(await row(/Chrome on macOS/)).toBeInTheDocument();
    expect(s.listMySessions).toHaveBeenCalledTimes(2);
  });
});

describe("STORY-096 AC7: revoke one session", () => {
  const revokeBtn = async (name: RegExp) => within(await row(name)).getByRole("button", { name: /sign out/i });

  it("STORY-096 AC7: Sign out on another session asks nothing of the API until confirmed, then removes that row", async () => {
    s.revokeMySession.mockResolvedValue(ok(null));
    mount();
    await userEvent.click(await revokeBtn(/Safari on iOS/));
    expect(s.revokeMySession).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog", { name: /sign out this session\?/i });
    s.listMySessions.mockResolvedValue(ok([here, unknown]));
    await userEvent.click(within(dialog).getByRole("button", { name: "Sign out session" }));
    await waitFor(() => expect(s.revokeMySession).toHaveBeenCalledWith("s-phone"));
    await waitFor(() => expect(screen.queryByText(/Safari on iOS/)).toBeNull());
    expect(assign).not.toHaveBeenCalled();
  });

  it("STORY-096 AC7: step_up_required runs the step-up dialog, then retries the same session id exactly once", async () => {
    s.revokeMySession.mockResolvedValueOnce(fail(401, "step_up_required", { methods: ["webauthn", "email_otp"] })).mockResolvedValue(ok(null));
    mount();
    await userEvent.click(await revokeBtn(/Safari on iOS/));
    await userEvent.click(within(await screen.findByRole("dialog", { name: /sign out this session\?/i })).getByRole("button", { name: "Sign out session" }));
    const step = await screen.findByRole("dialog", { name: /confirm it.s you/i });
    expect(s.revokeMySession).toHaveBeenCalledTimes(1);
    await userEvent.click(within(step).getByRole("button", { name: /email me a code/i }));
    await userEvent.type(await within(step).findByLabelText(/code from the email/i), "12345678");
    await userEvent.click(within(step).getByRole("button", { name: "Verify" }));
    await waitFor(() => expect(s.revokeMySession).toHaveBeenCalledTimes(2));
    expect(s.revokeMySession).toHaveBeenNthCalledWith(2, "s-phone");
  });

  it("STORY-096 AC7: revoking the CURRENT session warns it signs this browser out, and then goes to sign-in", async () => {
    s.revokeMySession.mockResolvedValue(ok(null));
    mount();
    await userEvent.click(await revokeBtn(/Chrome on macOS/));
    const dialog = await screen.findByRole("dialog", { name: /sign out this browser\?/i });
    expect(dialog).toHaveTextContent(/signs you out here/i);
    await userEvent.click(within(dialog).getByRole("button", { name: "Sign out and go to sign-in" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/sign-in"));
    expect(s.revokeMySession).toHaveBeenCalledWith("s-here");
    // the browser's own cookies are cleared through the app's logout before it lands on sign-in
    expect(vi.mocked(fetch)).toHaveBeenCalledWith("/api/auth/logout", { method: "POST" });
  });

  it("STORY-096 AC7: a 404 (already gone) refreshes the list instead of showing a dead error", async () => {
    s.revokeMySession.mockResolvedValue(fail(404, "not_found"));
    mount();
    await userEvent.click(await revokeBtn(/Safari on iOS/));
    s.listMySessions.mockResolvedValue(ok([here]));
    await userEvent.click(within(await screen.findByRole("dialog", { name: /sign out this session\?/i })).getByRole("button", { name: "Sign out session" }));
    await waitFor(() => expect(screen.queryByText(/Safari on iOS/)).toBeNull());
  });

  it("STORY-096 AC7: any other failure says nothing was changed", async () => {
    s.revokeMySession.mockResolvedValue(fail(500, "internal_error"));
    mount();
    await userEvent.click(await revokeBtn(/Safari on iOS/));
    await userEvent.click(within(await screen.findByRole("dialog", { name: /sign out this session\?/i })).getByRole("button", { name: "Sign out session" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/nothing was changed/i);
  });
});
