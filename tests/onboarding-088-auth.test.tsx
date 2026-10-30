import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), useSearchParams: () => new URLSearchParams("") }));
vi.mock("@/lib/api/session", () => ({ listWorkspaces: vi.fn(), getMe: vi.fn() }));
import { AuthStep } from "@/components/onboarding/AuthStep";

const assign = vi.fn();
const calls: string[] = [];
beforeEach(() => {
  calls.length = 0;
  assign.mockReset();
  vi.stubGlobal("PublicKeyCredential", class {});
  vi.stubGlobal("location", { ...window.location, assign });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    calls.push(String(url));
    return new Response(JSON.stringify({ data: { authorization_url: "https://idp.example/consent" } }), { status: 200, headers: { "content-type": "application/json" } });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const before = (a: HTMLElement, b: HTMLElement) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("STORY-088 auth step", () => {
  it("FR-ONB-01 / scenario 1: on a passkey-capable browser the passkey is first, then the federated row, then the one-time code", () => {
    render(<AuthStep />);
    const passkey = screen.getByRole("button", { name: /passkey/i });
    const google = screen.getByRole("button", { name: "Google" });
    const code = screen.getByRole("button", { name: /email me a sign-in code/i });
    expect(before(passkey, google)).toBe(true);
    expect(before(google, code)).toBe(true);
  });

  it("FR-ONB-01 / owner decision 25: sign-up leads with the emailed code, offers no passkey button, and says a passkey can be added after the first sign-in", async () => {
    const u = userEvent.setup();
    render(<AuthStep />);
    expect(screen.getByRole("button", { name: /sign in with a passkey/i })).toBeTruthy();
    await u.click(screen.getByRole("tab", { name: /sign up/i }));
    expect(screen.queryByRole("button", { name: /passkey/i })).toBeNull();
    const code = screen.getByRole("button", { name: /email me a sign-in code/i });
    const google = screen.getByRole("button", { name: "Google" });
    expect(before(code, google)).toBe(true);
    expect(screen.getByText(/add a passkey after you sign in/i)).toBeTruthy();
  });

  it("FR-ONB-01 / scenario 1: without WebAuthn the code form leads and the passkey button is not the primary path", () => {
    vi.stubGlobal("PublicKeyCredential", undefined);
    // `"PublicKeyCredential" in window` is what the step tests; remove the property outright.
    delete (window as unknown as Record<string, unknown>).PublicKeyCredential;
    render(<AuthStep />);
    const google = screen.getByRole("button", { name: "Google" });
    const code = screen.getByRole("button", { name: /email me a sign-in code/i });
    expect(before(code, google)).toBe(true);
  });

  it("FR-ONB-01 / scenario 2: a new user on the federated path is handed to the provider in one interaction", async () => {
    const u = userEvent.setup();
    render(<AuthStep />);
    await u.click(screen.getByRole("tab", { name: /sign up/i }));
    await u.click(screen.getByRole("button", { name: "Google" }));
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith("https://idp.example/consent"));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/^\/api\/auth\/oauth\/google\/start(\?|$)/);
  });

  it("FR-ONB-01 / scenario 3: enterprise SSO is reachable by workspace slug", async () => {
    const u = userEvent.setup();
    render(<AuthStep />);
    await u.click(screen.getByRole("button", { name: /enterprise sso/i }));
    await u.type(screen.getByLabelText(/workspace slug/i), "acme");
    await u.click(screen.getByRole("button", { name: /^continue$/i }));
    await vi.waitFor(() => expect(calls).toEqual(["/api/auth/sso/acme/start"]));
  });
});
