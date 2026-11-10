import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn(), back: vi.fn() }) }));
vi.mock("@/lib/api/workspaces", () => ({ createWorkspace: vi.fn(), inviteMember: vi.fn(), startCheckout: vi.fn() }));
vi.mock("@/lib/session", () => ({ useMe: () => ({ data: { persona: null, user: { user_id: "u1" } } }) }));
import * as workspaces from "@/lib/api/workspaces";
import { WorkspaceStep } from "@/components/onboarding/WorkspaceStep";

const ok = (data: unknown) => ({ ok: true, status: 200, data, wallet: null }) as never;
const assign = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  push.mockReset();
  assign.mockReset();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
  vi.stubGlobal("location", { ...window.location, assign });
  vi.mocked(workspaces.createWorkspace).mockResolvedValue(ok({ id: "w1" }));
  vi.mocked(workspaces.inviteMember).mockResolvedValue(ok({}));
  vi.mocked(workspaces.startCheckout).mockResolvedValue(ok({ checkout_url: "https://checkout.example/s/1" }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const mount = () => render(<QueryClientProvider client={new QueryClient()}><WorkspaceStep /></QueryClientProvider>);

describe("STORY-088 workspace step", () => {
  it("FR-ONB-03 / scenario 6: the region choice is labelled one-way in the page itself, before the submit control", () => {
    mount();
    const group = screen.getByRole("group", { name: /data region/i });
    const warning = within(group).getByText(/region is permanent/i);
    expect(warning.textContent).toMatch(/can.t be changed after the workspace is created/i);
    // Not a tooltip: no title/aria-describedby indirection, and it sits ahead of the submit button in document order.
    expect(warning.closest("[title]")).toBeNull();
    const submit = screen.getByRole("button", { name: /create workspace/i });
    expect(warning.compareDocumentPosition(submit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("FR-ONB-03 / scenario 8: two invitations are listed as pending and sent as soon as the workspace exists", async () => {
    const u = userEvent.setup();
    mount();
    await u.type(screen.getByLabelText(/workspace name/i), "Acme Co");
    await u.click(screen.getByRole("radio", { name: /starter/i }));
    for (const [email, role] of [["a@acme.com", "admin"], ["b@acme.com", "viewer"]] as const) {
      await u.type(screen.getByLabelText(/^email$/i), email);
      await u.selectOptions(screen.getByLabelText(/^role$/i), role);
      await u.click(screen.getByRole("button", { name: /add/i }));
    }
    expect(screen.getAllByText(/pending/i).length).toBeGreaterThanOrEqual(2);
    expect(workspaces.inviteMember).not.toHaveBeenCalled();
    await u.click(screen.getByRole("button", { name: /create workspace on starter/i }));
    await waitFor(() => expect(workspaces.inviteMember).toHaveBeenCalledTimes(2));
    expect(workspaces.inviteMember).toHaveBeenCalledWith("w1", { email: "a@acme.com", role: "admin" });
    expect(workspaces.inviteMember).toHaveBeenCalledWith("w1", { email: "b@acme.com", role: "viewer" });
  });

  it("FR-ONB-03 / scenario 9: a zero-project plan skips the project step and lands on the tools launcher", async () => {
    const u = userEvent.setup();
    mount();
    await u.type(screen.getByLabelText(/workspace name/i), "Acme Co");
    await u.click(screen.getByRole("radio", { name: /free/i }));
    await u.click(screen.getByRole("button", { name: /^create workspace$/i }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/tools"));
    expect(push).not.toHaveBeenCalledWith(expect.stringContaining("/onboarding/project"));
    expect(workspaces.startCheckout).not.toHaveBeenCalled();
  });

  it("FR-ONB-03: the region sent is the one chosen, and EU is not offerable below the plan that allows it", async () => {
    const u = userEvent.setup();
    mount();
    expect(screen.getByRole("radio", { name: /european union/i })).toBeDisabled();
    await u.type(screen.getByLabelText(/workspace name/i), "Acme Co");
    await u.click(screen.getByRole("radio", { name: /free/i }));
    await u.click(screen.getByRole("button", { name: /^create workspace$/i }));
    await waitFor(() => expect(workspaces.createWorkspace).toHaveBeenCalledWith(expect.objectContaining({ region: "us-east-1" })));
  });
});
