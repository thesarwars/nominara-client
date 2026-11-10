import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(mockQuery),
}));
vi.mock("@/lib/api/session", () => ({ listWorkspaces: vi.fn(), getMe: vi.fn() }));
import * as session from "@/lib/api/session";
import { useWorkspaceStore } from "@/lib/stores/useWorkspaceStore";
let mockQuery = "";

import { AuthStep } from "@/components/onboarding/AuthStep";
import { friendlyAuthError } from "@/components/onboarding/authClient";

const calls: { url: string; body: unknown }[] = [];
let respond: (url: string, body: unknown) => { status: number; json: unknown };

const wsRow = (workspace_id: string) => ({ workspace_id, name: workspace_id, slug: workspace_id, role: "owner", plan_key: "growth", status: "active", relationship: "owned" });
function signedInAs(list: string[], active: string | null) {
  vi.mocked(session.listWorkspaces).mockResolvedValue({ ok: true, data: list.map(wsRow) } as never);
  vi.mocked(session.getMe).mockResolvedValue({ ok: true, data: { user: { user_id: "u1" }, active_workspace_id: active } } as never);
}
beforeEach(() => {
  signedInAs(["w1"], "w1");
  useWorkspaceStore.setState({ activeWorkspaceId: null });
  calls.length = 0;
  push.mockReset();
  respond = () => ({ status: 200, json: { data: {} } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(init.body as string) : undefined;
      calls.push({ url, body });
      const r = respond(url, body);
      return new Response(JSON.stringify(r.json), { status: r.status, headers: { "content-type": "application/json" } });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AuthStep sign-up screen", () => {
  it("shows exactly one email input and no anonymous passkey path", () => {
    mockQuery = "mode=sign_up";
    render(<AuthStep />);
    expect(screen.getAllByRole("textbox").filter((el) => (el as HTMLInputElement).type === "email")).toHaveLength(1);
    expect(screen.queryByText(/create an account with a passkey/i)).toBeNull();
    expect(screen.getByRole("button", { name: /email me a sign-in code/i })).toBeTruthy();
    expect(screen.getByText(/add a passkey after you sign in/i)).toBeTruthy();
  });

  it("sign-in tab also has one email input and a passkey button", () => {
    mockQuery = "mode=sign_in";
    render(<AuthStep />);
    expect(document.querySelectorAll('input[type="email"]')).toHaveLength(1);
    expect(screen.getByRole("button", { name: /sign in with a passkey/i })).toBeTruthy();
  });

  it("code flow still works: request, then verify", async () => {
    mockQuery = "mode=sign_up";
    const u = userEvent.setup();
    render(<AuthStep />);
    await u.type(screen.getByLabelText("Work email"), "new@acme.test");
    await u.click(screen.getByRole("button", { name: /email me a sign-in code/i }));
    await u.type(await screen.findByLabelText(/8-digit code/), "12345678");
    await u.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(calls.map((c) => [c.url, c.body])).toEqual([
      ["/api/auth/otp/request", { email: "new@acme.test" }],
      ["/api/auth/otp/verify", { email: "new@acme.test", code: "12345678" }],
    ]);
  });

  it("passkey sign-in posts only purpose=assertion, never an email or registration", async () => {
    mockQuery = "mode=sign_in";
    const u = userEvent.setup();
    render(<AuthStep />);
    await u.type(document.querySelector('input[type="email"]') as HTMLInputElement, "x@acme.test");
    await u.click(screen.getByRole("button", { name: /sign in with a passkey/i }));
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    const opts = calls.filter((c) => c.url.endsWith("passkey/options"));
    expect(opts).toEqual([{ url: "/api/auth/passkey/options", body: { purpose: "assertion" } }]);
  });

  it("an unexpected 400 shows a plain message, not the validation text", async () => {
    mockQuery = "mode=sign_up";
    respond = () => ({ status: 400, json: { error: { code: "validation_failed", message: 'purpose: Invalid input: expected "assertion"; (root): Unrecognized key: "email"' } } });
    const u = userEvent.setup();
    render(<AuthStep />);
    await u.type(screen.getByLabelText("Work email"), "new@acme.test");
    await u.click(screen.getByRole("button", { name: /email me a sign-in code/i }));
    expect(await screen.findByText("Something went wrong, try again.")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Unrecognized key|Invalid input/);
  });
});

describe("friendlyAuthError", () => {
  it("maps known conditions and collapses the rest", () => {
    expect(friendlyAuthError({ code: "validation_failed", message: "x: bad", details: { reason: "otp_invalid" } }, 400).message).toMatch(/incorrect or has expired/);
    expect(friendlyAuthError({ code: "rate_limited", message: "raw" }, 429).message).toMatch(/Too many attempts/);
    expect(friendlyAuthError({ code: "validation_failed", message: "raw zod" }, 400).message).toBe("Something went wrong, try again.");
    expect(friendlyAuthError(null, 500).message).toBe("Something went wrong, try again.");
  });
});

describe("E2E-B1: sign-in lands on an active workspace", () => {
  async function signIn() {
    mockQuery = "mode=sign_in";
    const u = userEvent.setup();
    render(<AuthStep />);
    await u.type(document.querySelector('input[type="email"]') as HTMLInputElement, "owner@acme.test");
    await u.click(screen.getByRole("button", { name: /email me a sign-in code/i }));
    await u.type(await screen.findByLabelText(/8-digit code/), "12345678");
    await u.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(push).toHaveBeenCalled());
  }
  const switches = () => calls.filter((c) => c.url.startsWith("/api/auth/switch/")).map((c) => c.url);

  it("E2E-B1: an existing user with one workspace and none active is switched to it before landing", async () => {
    signedInAs(["w1"], null);
    await signIn();
    expect(switches()).toEqual(["/api/auth/switch/w1"]);
    expect(push).toHaveBeenCalledWith("/");
  });
  it("E2E-B1: with several workspaces the last-used one is selected", async () => {
    signedInAs(["w1", "w2", "w3"], null);
    useWorkspaceStore.setState({ activeWorkspaceId: "w2" });
    await signIn();
    expect(switches()).toEqual(["/api/auth/switch/w2"]);
  });
  it("E2E-B1: with several workspaces and no last-used one the first is selected", async () => {
    signedInAs(["w1", "w2"], null);
    await signIn();
    expect(switches()).toEqual(["/api/auth/switch/w1"]);
  });
  it("E2E-B1: a stale last-used id that is no longer a workspace falls back to the first", async () => {
    signedInAs(["w1", "w2"], null);
    useWorkspaceStore.setState({ activeWorkspaceId: "gone" });
    await signIn();
    expect(switches()).toEqual(["/api/auth/switch/w1"]);
  });
  it("E2E-B1: when the API already selected a workspace server-side nothing is switched", async () => {
    signedInAs(["w1", "w2"], "w2");
    await signIn();
    expect(switches()).toEqual([]);
  });
  it("E2E-B1: a user with no workspace goes to onboarding and is not switched", async () => {
    signedInAs([], null);
    await signIn();
    expect(switches()).toEqual([]);
    expect(push).toHaveBeenCalledWith("/onboarding/persona");
  });
  it("E2E-B1: a failed switch still lands, the switcher remains the fallback", async () => {
    signedInAs(["w1"], null);
    respond = (url) => (url.startsWith("/api/auth/switch/") ? { status: 500, json: {} } : { status: 200, json: { data: {} } });
    await signIn();
    expect(push).toHaveBeenCalledWith("/");
  });
});
