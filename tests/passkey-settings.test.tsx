import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SecuritySettings } from "@/components/settings/SecuritySettings";
import { useToasts } from "@/components/feedback/toast";
import type { ApiResult, Passkeys } from "@/lib/api/contract";

const env = vi.hoisted(() => ({ demo: false }));
vi.mock("@/lib/env", () => ({
  get IS_DEMO() {
    return env.demo;
  },
  get DATA_SOURCE() {
    return env.demo ? "demo" : "api";
  },
}));
vi.mock("@/lib/api/settings", () => ({ listPasskeys: vi.fn(), renamePasskey: vi.fn(), revokePasskey: vi.fn(), listOauthLinks: vi.fn(), unlinkOauth: vi.fn(), listMySessions: vi.fn() }));
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({ me: { data: { timezone: "UTC", active_workspace_id: "w1", user: { email: "owner@example.com" } } }, ws: "w1" }),
}));
import * as settings from "@/lib/api/settings";

const s = vi.mocked(settings);
const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null }) as ApiResult<T>;
const fail = (status: number, code: string, details?: Record<string, unknown>): ApiResult<never> =>
  ({ ok: false, status, error: { code, message: `server says ${code}`, details, request_id: "r" }, wallet: null }) as unknown as ApiResult<never>;
const pk = (over: Partial<Passkeys[number]> = {}): Passkeys[number] => ({
  id: "pk1", device_label: "MacBook Touch ID", authenticator_attachment: "platform", transports: ["internal"], last_used_at: null, created_at: "2026-10-01T00:00:00.000Z", ...over,
});

const calls: { url: string; method?: string; body: unknown }[] = [];
let respond: (url: string, body: unknown, n: number) => { status: number; json: unknown };
const create = vi.fn();
const OPTIONS = { ceremony_id: "11111111-1111-4111-8111-111111111111", options: { challenge: "abc", rp: { id: "localhost" } } };
const CRED = { id: "cred", rawId: "cred", type: "public-key", response: {}, clientExtensionResults: {} };

function enableWebAuthn() {
  vi.stubGlobal("PublicKeyCredential", { parseCreationOptionsFromJSON: (o: unknown) => ({ parsed: o }) });
  Object.defineProperty(navigator, "credentials", { value: { create }, configurable: true });
}

beforeEach(() => {
  vi.resetAllMocks();
  env.demo = false;
  useToasts.setState({ toasts: [] });
  calls.length = 0;
  s.listPasskeys.mockResolvedValue(ok([pk()]));
  s.listOauthLinks.mockResolvedValue(ok([]));
  s.listMySessions.mockResolvedValue(ok([]));
  create.mockResolvedValue({ toJSON: () => CRED });
  respond = (url) => (url.endsWith("/options") ? { status: 201, json: { data: OPTIONS } } : { status: 200, json: {} });
  enableWebAuthn();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(init.body as string) : undefined;
      calls.push({ url, method: init?.method, body });
      const r = respond(url, body, calls.length);
      return new Response(JSON.stringify(r.json), { status: r.status, headers: { "content-type": "application/json" } });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "credentials");
});

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <SecuritySettings />
    </QueryClientProvider>,
  );
}
const addBtn = () => screen.getByRole("button", { name: /add a passkey/i });
const toasts = () => useToasts.getState().toasts;

describe("Settings > Your sign-in: add a passkey", () => {
  it("SET-PK-1: the 'not available yet' line is gone and Add a passkey is offered", async () => {
    mount();
    await screen.findByText("MacBook Touch ID");
    expect(document.body.textContent).not.toMatch(/not available yet/i);
    expect(addBtn()).toBeEnabled();
  });

  it("SET-PK-2: options (no body fields) -> create with the returned options -> verify {ceremony_id, response} -> list refreshed -> 'Passkey added'", async () => {
    mount();
    await screen.findByText("MacBook Touch ID");
    s.listPasskeys.mockResolvedValue(ok([pk(), pk({ id: "pk2", device_label: "YubiKey" })]));
    await userEvent.click(addBtn());
    await waitFor(() => expect(toasts().some((t) => t.title === "Passkey added")).toBe(true));
    expect(calls.map((c) => [c.url, c.body])).toEqual([
      ["/api/auth/me/passkeys/options", {}],
      ["/api/auth/me/passkeys/verify", { ceremony_id: OPTIONS.ceremony_id, response: CRED }],
    ]);
    expect(create).toHaveBeenCalledWith({ publicKey: { parsed: OPTIONS.options } });
    expect(await screen.findByText("YubiKey")).toBeInTheDocument();
  });

  it("SET-PK-3: a browser without WebAuthn gets a disabled button that says why", async () => {
    vi.stubGlobal("PublicKeyCredential", undefined);
    mount();
    await screen.findByText("MacBook Touch ID");
    await waitFor(() => expect(addBtn()).toBeDisabled());
    expect(screen.getByText(/this browser can.t create passkeys/i)).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it("SET-PK-4: cancelling the browser prompt is quiet (inline note, no error toast, nothing verified)", async () => {
    create.mockRejectedValue(Object.assign(new Error("x"), { name: "NotAllowedError" }));
    mount();
    await screen.findByText("MacBook Touch ID");
    await userEvent.click(addBtn());
    expect(await screen.findByText(/prompt was closed/i)).toBeInTheDocument();
    expect(toasts()).toHaveLength(0);
    expect(calls.map((c) => c.url)).toEqual(["/api/auth/me/passkeys/options"]);
  });

  it("SET-PK-5: step-up required opens the dialog; once verified the options call is retried exactly once", async () => {
    let optionCalls = 0;
    respond = (url) => {
      if (url.endsWith("/me/passkeys/options")) return ++optionCalls === 1 ? { status: 401, json: { error: { code: "step_up_required", message: "m", details: { methods: ["email_otp"] } } } } : { status: 201, json: { data: OPTIONS } };
      return { status: 200, json: {} };
    };
    mount();
    await screen.findByText("MacBook Touch ID");
    await userEvent.click(addBtn());
    const dialog = await screen.findByRole("dialog", { name: /confirm it.s you/i });
    await userEvent.click(within(dialog).getByRole("button", { name: /email me a code/i }));
    await userEvent.type(await within(dialog).findByLabelText(/code from the email/i), "12345678");
    await userEvent.click(within(dialog).getByRole("button", { name: "Verify" }));
    await waitFor(() => expect(toasts().some((t) => t.title === "Passkey added")).toBe(true));
    expect(calls.map((c) => c.url)).toEqual([
      "/api/auth/me/passkeys/options",
      "/api/auth/otp/request",
      "/api/auth/otp/verify",
      "/api/auth/switch/w1",
      "/api/auth/me/passkeys/options",
      "/api/auth/me/passkeys/verify",
    ]);
  });

  it("SET-PK-6: a second step-up demand after the retry is not looped on", async () => {
    respond = (url) => (url.includes("passkeys/options") ? { status: 401, json: { error: { code: "step_up_required", message: "m", details: { methods: ["email_otp"] } } } } : { status: 200, json: {} });
    mount();
    await screen.findByText("MacBook Touch ID");
    await userEvent.click(addBtn());
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: /email me a code/i }));
    await userEvent.type(await within(dialog).findByLabelText(/code from the email/i), "12345678");
    await userEvent.click(within(dialog).getByRole("button", { name: "Verify" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn.t confirm it.s you/i);
    expect(calls.filter((c) => c.url.endsWith("/me/passkeys/options"))).toHaveLength(2);
    expect(create).not.toHaveBeenCalled();
  });

  it("SET-PK-7: an authenticator the browser says is already registered gets a plain explanation", async () => {
    create.mockRejectedValue(Object.assign(new Error("x"), { name: "InvalidStateError" }));
    mount();
    await screen.findByText("MacBook Touch ID");
    await userEvent.click(addBtn());
    expect(await screen.findByText(/already has a passkey for nominara/i)).toBeInTheDocument();
    expect(calls.map((c) => c.url)).toEqual(["/api/auth/me/passkeys/options"]);
  });

  it("SET-PK-8: a 400 from verify (the API's uniform refusal, incl. a taken credential) shows plain words, never the raw message", async () => {
    respond = (url) => (url.endsWith("/options") ? { status: 201, json: { data: OPTIONS } } : { status: 400, json: { error: { code: "validation_failed", message: "passkey registration could not be verified" } } });
    mount();
    await screen.findByText("MacBook Touch ID");
    await userEvent.click(addBtn());
    expect(await screen.findByText(/couldn.t be added/i)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/could not be verified/);
  });

  it("SET-PK-9: rate limiting from options is mapped to the shared plain message", async () => {
    respond = () => ({ status: 429, json: { error: { code: "rate_limited", message: "x" } } });
    mount();
    await screen.findByText("MacBook Touch ID");
    await userEvent.click(addBtn());
    expect(await screen.findByText(/too many attempts/i)).toBeInTheDocument();
  });
});

describe("Settings > Your sign-in: remove a passkey", () => {
  it("SET-PK-10: each passkey shows name, added and last-used; Remove asks first and does not delete until confirmed", async () => {
    s.listPasskeys.mockResolvedValue(ok([pk({ last_used_at: "2026-10-05T00:00:00.000Z" }), pk({ id: "pk2", device_label: null })]));
    mount();
    const row = (await screen.findByText("MacBook Touch ID")).closest("li")!;
    expect(row.textContent).toMatch(/added/);
    expect(row.textContent).toMatch(/last used (?!never)/);
    expect(screen.getByText("Passkey")).toBeInTheDocument(); // null label falls back
    await userEvent.click(within(row).getByRole("button", { name: /remove/i }));
    expect(await screen.findByRole("dialog", { name: /remove this passkey/i })).toBeInTheDocument();
    expect(s.revokePasskey).not.toHaveBeenCalled();
  });

  it("SET-PK-11: confirming deletes that id and refreshes the list", async () => {
    s.listPasskeys.mockResolvedValue(ok([pk(), pk({ id: "pk2", device_label: "YubiKey" })]));
    s.revokePasskey.mockResolvedValue(ok(null));
    mount();
    const row = (await screen.findByText("YubiKey")).closest("li")!;
    await userEvent.click(within(row).getByRole("button", { name: /remove/i }));
    s.listPasskeys.mockResolvedValue(ok([pk()]));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /^remove passkey$/i }));
    await waitFor(() => expect(s.revokePasskey).toHaveBeenCalledWith("pk2"));
    await waitFor(() => expect(screen.queryByText("YubiKey")).toBeNull());
    expect(toasts().some((t) => t.title === "Passkey removed")).toBe(true);
  });

  it("SET-PK-12: cancelling the confirm deletes nothing", async () => {
    s.listPasskeys.mockResolvedValue(ok([pk(), pk({ id: "pk2", device_label: "YubiKey" })]));
    mount();
    const row = (await screen.findByText("MacBook Touch ID")).closest("li")!;
    await userEvent.click(within(row).getByRole("button", { name: /remove/i }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /cancel/i }));
    expect(s.revokePasskey).not.toHaveBeenCalled();
  });

  it("SET-PK-13: with exactly one passkey, Remove is disabled with the reason; no dialog, no request", async () => {
    mount();
    const row = (await screen.findByText("MacBook Touch ID")).closest("li")!;
    const btn = within(row).getByRole("button", { name: /remove/i });
    expect(btn).toBeDisabled();
    expect(within(row).getByText("Add another passkey before removing this one")).toBeInTheDocument();
    await userEvent.click(btn);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(s.revokePasskey).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toMatch(/still sign in with an emailed code/i);
  });

  it("SET-PK-14: step-up on delete opens the dialog, then the delete is retried once", async () => {
    s.revokePasskey.mockResolvedValueOnce(fail(401, "step_up_required", { methods: ["email_otp"] })).mockResolvedValueOnce(ok(null));
    s.listPasskeys.mockResolvedValue(ok([pk(), pk({ id: "pk2", device_label: "YubiKey" })]));
    mount();
    const row = (await screen.findByText("MacBook Touch ID")).closest("li")!;
    await userEvent.click(within(row).getByRole("button", { name: /remove/i }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /^remove passkey$/i }));
    const dialog = await screen.findByRole("dialog", { name: /confirm it.s you/i });
    await userEvent.click(within(dialog).getByRole("button", { name: /email me a code/i }));
    await userEvent.type(await within(dialog).findByLabelText(/code from the email/i), "12345678");
    await userEvent.click(within(dialog).getByRole("button", { name: "Verify" }));
    await waitFor(() => expect(s.revokePasskey).toHaveBeenCalledTimes(2));
    expect(s.revokePasskey).toHaveBeenLastCalledWith("pk1");
    await waitFor(() => expect(toasts().some((t) => t.title === "Passkey removed")).toBe(true));
  });

  it("SET-PK-15: the API's 409 (cannot remove the last credential) is explained, not shown raw", async () => {
    s.revokePasskey.mockResolvedValue(fail(409, "conflict"));
    s.listPasskeys.mockResolvedValue(ok([pk(), pk({ id: "pk2", device_label: "YubiKey" })]));
    mount();
    const row = (await screen.findByText("MacBook Touch ID")).closest("li")!;
    await userEvent.click(within(row).getByRole("button", { name: /remove/i }));
    await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /^remove passkey$/i }));
    await waitFor(() => expect(toasts()).toHaveLength(1));
    expect(toasts()[0]!.body).toMatch(/only passkey|add another/i);
    expect(toasts()[0]!.body).not.toMatch(/server says/);
  });
});

describe("Settings > Your sign-in: rename a passkey", () => {
  const openRename = async (rowText: string) => {
    const row = (await screen.findByText(rowText)).closest("li")!;
    await userEvent.click(within(row).getByRole("button", { name: /^rename/i }));
    return within(await screen.findByRole("dialog", { name: /rename this passkey/i }));
  };

  it("SET-PK-18: Rename opens a dialog prefilled with the current name; saving sends the trimmed label for that id, refreshes the list and confirms", async () => {
    s.renamePasskey.mockResolvedValue(ok(null));
    mount();
    const dlg = await openRename("MacBook Touch ID");
    const input = dlg.getByLabelText(/passkey name/i);
    expect(input).toHaveValue("MacBook Touch ID");
    await userEvent.clear(input);
    await userEvent.type(input, "  Work laptop ");
    s.listPasskeys.mockResolvedValue(ok([pk({ device_label: "Work laptop" })]));
    await userEvent.click(dlg.getByRole("button", { name: /save name/i }));
    await waitFor(() => expect(s.renamePasskey).toHaveBeenCalledWith("pk1", "Work laptop"));
    expect(await screen.findByText("Work laptop")).toBeInTheDocument();
    expect(toasts().some((t) => t.title === "Passkey renamed")).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("SET-PK-19: an unnamed passkey starts empty, and an empty or blank name cannot be saved", async () => {
    s.listPasskeys.mockResolvedValue(ok([pk({ device_label: null })]));
    mount();
    const dlg = await openRename("Passkey");
    const input = dlg.getByLabelText(/passkey name/i);
    expect(input).toHaveValue("");
    expect(dlg.getByRole("button", { name: /save name/i })).toBeDisabled();
    await userEvent.type(input, "   ");
    expect(dlg.getByRole("button", { name: /save name/i })).toBeDisabled();
    expect(s.renamePasskey).not.toHaveBeenCalled();
  });

  it("SET-PK-20: cancelling renames nothing", async () => {
    mount();
    const dlg = await openRename("MacBook Touch ID");
    await userEvent.type(dlg.getByLabelText(/passkey name/i), " v2");
    await userEvent.click(dlg.getByRole("button", { name: /cancel/i }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(s.renamePasskey).not.toHaveBeenCalled();
  });

  it("SET-PK-21: a 403 (not your passkey) is explained in the dialog, which stays open; the raw server message is not shown", async () => {
    s.renamePasskey.mockResolvedValue(fail(403, "forbidden"));
    mount();
    const dlg = await openRename("MacBook Touch ID");
    await userEvent.type(dlg.getByLabelText(/passkey name/i), "x");
    await userEvent.click(dlg.getByRole("button", { name: /save name/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/isn.t on your account/i);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/server says/);
    expect(toasts().some((t) => t.title === "Passkey renamed")).toBe(false);
  });

  it("SET-PK-22: Enter submits, and the label field enforces the contract's 100-character limit", async () => {
    s.renamePasskey.mockResolvedValue(ok(null));
    mount();
    const dlg = await openRename("MacBook Touch ID");
    const input = dlg.getByLabelText(/passkey name/i);
    expect(input).toHaveAttribute("maxlength", "100");
    await userEvent.type(input, "!{Enter}");
    await waitFor(() => expect(s.renamePasskey).toHaveBeenCalledWith("pk1", "MacBook Touch ID!"));
  });

  it("SET-PK-23: the demo backend renames the caller's own passkey in memory, rejects a bad label, and refuses an unknown id", async () => {
    const { demoFetch } = await import("@/lib/demo/backend");
    const { DEMO_EMAIL } = await import("@/lib/demo/seed");
    const base = "http://demo.nominara.internal";
    const login = await demoFetch(new Request(`${base}/v1/auth/otp/verify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: DEMO_EMAIL, code: "12345678" }) }));
    const cookie = (login.headers.getSetCookie()[0] ?? "").split(";")[0]!;
    const call = (path: string, method = "GET", body?: unknown) => demoFetch(new Request(`${base}${path}`, { method, headers: { cookie, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }));
    const list = async () => ((await (await call("/v1/me/passkeys")).json()) as { data: { id: string; device_label: string | null }[] }).data;
    const first = (await list())[0]!;
    expect((await call(`/v1/me/passkeys/${first.id}`, "PATCH", { device_label: "" })).status).toBe(400);
    expect((await call(`/v1/me/passkeys/${first.id}`, "PATCH", { device_label: "x".repeat(101) })).status).toBe(400);
    expect((await call("/v1/me/passkeys/nope", "PATCH", { device_label: "Work laptop" })).status).toBe(403);
    expect((await call(`/v1/me/passkeys/${first.id}`, "PATCH", { device_label: "Work laptop" })).status).toBe(200);
    expect((await list()).find((k) => k.id === first.id)!.device_label).toBe("Work laptop");
  });
});

describe("Settings > Your sign-in: demo mode", () => {
  it("SET-PK-16: in demo the ceremony is simulated (no browser prompt) but the same options/verify calls are made", async () => {
    env.demo = true;
    vi.stubGlobal("PublicKeyCredential", undefined);
    mount();
    await screen.findByText("MacBook Touch ID");
    expect(addBtn()).toBeEnabled();
    await userEvent.click(addBtn());
    await waitFor(() => expect(toasts().some((t) => t.title === "Passkey added")).toBe(true));
    expect(create).not.toHaveBeenCalled();
    expect(calls.map((c) => c.url)).toEqual(["/api/auth/me/passkeys/options", "/api/auth/me/passkeys/verify"]);
  });
});

describe("Settings > Your sign-in: the demo backend", () => {
  it("SET-PK-17: demo options/verify add a passkey in memory for the caller only; deleting the last one is refused like the API", async () => {
    const { demoFetch } = await import("@/lib/demo/backend");
    const { DEMO_EMAIL } = await import("@/lib/demo/seed");
    const base = "http://demo.nominara.internal";
    const login = await demoFetch(new Request(`${base}/v1/auth/otp/verify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: DEMO_EMAIL, code: "12345678" }) }));
    const cookie = (login.headers.getSetCookie()[0] ?? "").split(";")[0]!;
    const call = (path: string, method = "GET", body?: unknown) => demoFetch(new Request(`${base}${path}`, { method, headers: { cookie, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }));
    const list = async () => ((await (await call("/v1/me/passkeys")).json()) as { data: { id: string }[] }).data;
    const before = await list();
    const o = (await (await call("/v1/me/passkeys/options", "POST", {})).json()) as { data: { ceremony_id: string } };
    expect((await call("/v1/me/passkeys/verify", "POST", { ceremony_id: "00000000-0000-4000-8000-000000000000", response: {} })).status).toBe(400);
    expect((await call("/v1/me/passkeys/verify", "POST", { ceremony_id: o.data.ceremony_id, response: {} })).status).toBe(200);
    const after = await list();
    expect(after).toHaveLength(before.length + 1);
    for (const k of after.slice(0, -1)) expect((await call(`/v1/me/passkeys/${k.id}`, "DELETE")).status).toBe(200);
    expect((await call(`/v1/me/passkeys/${after.at(-1)!.id}`, "DELETE")).status).toBe(409);
  });
});
