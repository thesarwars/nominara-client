import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TeamSettings } from "@/components/settings/TeamSettings";
import { useToasts } from "@/components/feedback/toast";
import type { ApiResult } from "@/lib/api/contract";

vi.mock("@/lib/env", () => ({ IS_DEMO: false, DATA_SOURCE: "api" }));
vi.mock("@/lib/api/settings", () => ({ changeRole: vi.fn(), listInvitations: vi.fn(), removeMember: vi.fn(), revokeInvitation: vi.fn(), transferOwnership: vi.fn() }));
vi.mock("@/lib/api/workspaces", () => ({ inviteMember: vi.fn(), listMembers: vi.fn() }));
vi.mock("@/components/settings/ApiKeysPanel", () => ({ ApiKeysPanel: () => null }));
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({ me: { data: { timezone: "UTC", user: { user_id: "u1", email: "owner@example.com" } } }, ws: "w1", ents: { data: undefined }, projects: { data: [] } }),
}));
import * as settings from "@/lib/api/settings";
import * as workspaces from "@/lib/api/workspaces";
// Not a permissions test: the viewer is the owner, so the matrix enables every control here.
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));

const s = vi.mocked(settings);
const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null }) as ApiResult<T>;
const fail = (status: number, code: string, details?: Record<string, unknown>): ApiResult<never> =>
  ({ ok: false, status, error: { code, message: `server says ${code}`, details, request_id: "r" }, wallet: null }) as unknown as ApiResult<never>;
const member = (over: object) => ({ id: "m", user_id: "u", name: "N", email: "n@x.test", role: "analyst", joined_at: "2026-01-01T00:00:00.000Z", last_active_at: null, ...over });
const transfer = { workspace_id: "w1", state: "awaiting_acceptance", initiated_by: "u1", recipient_id: "u2", initiated_at: "2026-10-01T00:00:00.000Z", expires_at: "2026-10-08T00:00:00.000Z", resolved_at: null };

beforeEach(() => {
  vi.resetAllMocks();
  useToasts.setState({ toasts: [] });
  vi.mocked(workspaces.listMembers).mockResolvedValue(ok([member({ id: "m1", user_id: "u1", name: "Olive Owner", role: "owner" }), member({ id: "m2", user_id: "u2", name: "Ada Admin", role: "admin" })]) as never);
  s.listInvitations.mockResolvedValue(ok([]) as never);
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200, headers: { "content-type": "application/json" } })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function openAndRequest() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <TeamSettings />
    </QueryClientProvider>,
  );
  await userEvent.click(await screen.findByRole("button", { name: /transfer ownership…/i }));
  const dialog = await screen.findByRole("dialog", { name: /transfer ownership/i });
  await userEvent.selectOptions(within(dialog).getByRole("combobox"), "u2");
  await userEvent.click(within(dialog).getByRole("button", { name: "Request transfer" }));
  return dialog;
}

describe("STORY-021: transfer ownership", () => {
  it("STORY-021 AC-copy: says nothing changes until the recipient accepts, and the 7-day expiry", async () => {
    s.transferOwnership.mockResolvedValue(ok(transfer) as never);
    const dialog = await openAndRequest();
    expect(dialog.textContent).toMatch(/nothing changes until they accept/i);
    await waitFor(() => expect(useToasts.getState().toasts[0]?.body).toMatch(/nothing changes until they accept\. The request expires/i));
    expect(s.transferOwnership).toHaveBeenCalledWith("w1", "u2");
  });

  it("STORY-021 AC-step-up: step_up_required opens the step-up dialog and retries once", async () => {
    s.transferOwnership.mockResolvedValueOnce(fail(401, "step_up_required", { methods: ["email_otp"] })).mockResolvedValue(ok(transfer) as never);
    await openAndRequest();
    const step = await screen.findByRole("dialog", { name: /confirm it.s you/i });
    await userEvent.click(within(step).getByRole("button", { name: /email me a code/i }));
    await userEvent.type(await within(step).findByLabelText(/code from the email/i), "12345678");
    await userEvent.click(within(step).getByRole("button", { name: "Verify" }));
    await waitFor(() => expect(s.transferOwnership).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(useToasts.getState().toasts[0]?.title).toBe("Transfer requested"));
  });

  for (const [reason, text] of [
    ["transfer_already_pending", /already waiting for a reply/i],
    ["recipient_no_strong_authenticator", /needs a passkey/i],
    ["recipient_email_unverified", /verified their email/i],
    ["past_due_invoice", /past due/i],
  ] as const) {
    it(`STORY-021 AC-refusal: ${reason} is named in words inside the dialog`, async () => {
      s.transferOwnership.mockResolvedValue(fail(409, "conflict", { reason }));
      const dialog = await openAndRequest();
      expect(await within(dialog).findByRole("alert")).toHaveTextContent(text);
      expect(useToasts.getState().toasts).toHaveLength(0);
    });
  }
});
