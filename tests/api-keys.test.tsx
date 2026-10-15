import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiKeysPanel } from "@/components/settings/ApiKeysPanel";
import { useToasts } from "@/components/feedback/toast";
import type { ApiResult } from "@/lib/api/contract";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";
import { state } from "@/lib/demo/state";

// The role is read from the REAL permission matrix; `mount({ role })` picks who is looking.
const who = vi.hoisted(() => ({ role: "owner" as string | undefined }));
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs(undefined, null, () => who.role));
vi.mock("@/lib/api/settings", () => ({ listApiKeys: vi.fn(), createApiKey: vi.fn(), revokeApiKey: vi.fn() }));
vi.mock("@/components/onboarding/authClient", () => ({ authPost: vi.fn(), passkeyCeremony: vi.fn(), DEMO: false }));
import * as auth from "@/components/onboarding/authClient";
import * as settings from "@/lib/api/settings";

const s = vi.mocked(settings);
const a = vi.mocked(auth);
const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null }) as ApiResult<T>;
const fail = (status: number, code: string, details?: Record<string, unknown>): ApiResult<never> =>
  ({ ok: false, status, error: { code, message: `server says ${code}`, details, request_id: "r" }, wallet: null }) as unknown as ApiResult<never>;

const key = (over: Record<string, unknown> = {}) => ({
  id: "k1", name: "Reporting pipeline", key_prefix: "nk_live_7Q2c", permissions: ["workspace:read", "project:read", "tracking:read"], project_scope: null, created_by: "u1",
  last_used_at: null, expires_at: null, revoked_at: null, created_at: "2026-10-01T00:00:00.000Z", ...over,
});
const SECRET = "nk_live_7Q2cSECRETSECRETSECRETSECRETSECRET1234";

beforeEach(() => {
  vi.resetAllMocks();
  useToasts.setState({ toasts: [] });
});
afterEach(cleanup);

function mount(props: Partial<Parameters<typeof ApiKeysPanel>[0]> & { role?: string } = {}) {
  const { role = "owner", ...rest } = props;
  who.role = role;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ApiKeysPanel ws="w1" tz="UTC" keysMax={3} email="owner@example.com" {...rest} />
    </QueryClientProvider>,
  );
}
const nameField = () => screen.getByRole("textbox", { name: /key name/i });
const createBtn = () => screen.getByRole("button", { name: /create key/i });

describe("NEW-D-4 FE: the list renders the contract fields", () => {
  it("NEW-D-4 FE AC1: shows name and key_prefix (never the old label/prefix) and what the key may do", async () => {
    s.listApiKeys.mockResolvedValue(ok([key()]));
    mount();
    const row = (await screen.findByText("Reporting pipeline")).closest("li")!;
    expect(within(row).getByText(/nk_live_7Q2c/)).toBeInTheDocument();
    expect(within(row).getByText(/read-only/i)).toBeInTheDocument(); // scoped to the row: the Access select also offers "Read-only"
  });

  it("NEW-D-4 FE AC2: a revoked key says Revoked in words with its date, and cannot be revoked again", async () => {
    s.listApiKeys.mockResolvedValue(ok([key({ id: "k2", name: "Old CI", revoked_at: "2026-10-02T00:00:00.000Z" })]));
    mount();
    const row = (await screen.findByText("Old CI")).closest("li")!;
    expect(within(row).getByText(/revoked/i)).toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: /revoke/i })).toBeNull();
  });
});

describe("NEW-D-4 FE: create sends the contract body", () => {
  it("NEW-D-4 FE AC3: POST body is {name, permissions}, least privilege by default; the secret appears once with the never-again notice", async () => {
    s.listApiKeys.mockResolvedValue(ok([]));
    s.createApiKey.mockResolvedValue(ok({ key: key({ id: "k9", name: "CI" }), secret: SECRET }));
    mount();
    await userEvent.type(await screen.findByRole("textbox", { name: /key name/i }), "CI");
    await userEvent.click(createBtn());
    await waitFor(() => expect(s.createApiKey).toHaveBeenCalledWith({ name: "CI", permissions: ["workspace:read", "project:read", "tracking:read"] }));
    const dialog = await screen.findByRole("dialog", { name: /your new api key/i });
    expect(within(dialog).getByText(SECRET)).toBeInTheDocument();
    expect(dialog).toHaveTextContent(/never be shown again|won.t be shown again/i);
    await userEvent.click(within(dialog).getByRole("button", { name: /done/i }));
    expect(screen.queryByText(SECRET)).toBeNull();
  });

  it("NEW-D-4 FE AC4: choosing the scan preset adds tracking:trigger and nothing step-up-gated", async () => {
    s.listApiKeys.mockResolvedValue(ok([]));
    s.createApiKey.mockResolvedValue(ok({ key: key(), secret: SECRET }));
    mount();
    await userEvent.type(await screen.findByRole("textbox", { name: /key name/i }), "Scanner");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: /access/i }), "read_and_scan");
    await userEvent.click(createBtn());
    await waitFor(() => expect(s.createApiKey).toHaveBeenCalled());
    const body = s.createApiKey.mock.calls[0]![0] as unknown as { permissions: string[] };
    expect(body.permissions).toContain("tracking:trigger");
    expect(body.permissions.some((p) => /^(billing|member|workspace:delete|apikey)/.test(p))).toBe(false);
  });
});

describe("NEW-D-4 FE: 401 step_up_required runs a step-up and retries", () => {
  it("NEW-D-4 FE AC5: the dialog names the methods, a verified code retries the create once, and the secret then shows", async () => {
    s.listApiKeys.mockResolvedValue(ok([]));
    s.createApiKey.mockResolvedValueOnce(fail(401, "step_up_required", { methods: ["webauthn", "email_otp"] })).mockResolvedValueOnce(ok({ key: key({ name: "CI" }), secret: SECRET }));
    a.authPost.mockResolvedValue({ ok: true, data: undefined });
    mount();
    await userEvent.type(await screen.findByRole("textbox", { name: /key name/i }), "CI");
    await userEvent.click(createBtn());
    const step = await screen.findByRole("dialog", { name: /confirm it.s you/i });
    expect(s.createApiKey).toHaveBeenCalledTimes(1);
    expect(useToasts.getState().toasts).toHaveLength(0); // not a generic error toast
    await userEvent.click(within(step).getByRole("button", { name: /email me a code/i }));
    expect(a.authPost).toHaveBeenCalledWith("otp/request", { email: "owner@example.com" });
    await userEvent.type(within(step).getByRole("textbox", { name: /code/i }), "12345678");
    await userEvent.click(within(step).getByRole("button", { name: /^verify/i }));
    await waitFor(() => expect(s.createApiKey).toHaveBeenCalledTimes(2));
    expect(a.authPost).toHaveBeenCalledWith("otp/verify", { email: "owner@example.com", code: "12345678" });
    expect(a.authPost).toHaveBeenCalledWith("switch/w1"); // the fresh session is put back on this workspace
    expect(await screen.findByRole("dialog", { name: /your new api key/i })).toHaveTextContent(SECRET);
  });

  it("NEW-D-4 FE AC6: a wrong code keeps the dialog open with the server's reason and does not retry the create", async () => {
    s.listApiKeys.mockResolvedValue(ok([]));
    s.createApiKey.mockResolvedValue(fail(401, "step_up_required", { methods: ["email_otp"] }));
    a.authPost.mockImplementation(async (path) => (path === "otp/verify" ? { ok: false, error: { code: "unauthenticated", message: "That code is wrong or expired." } } : { ok: true, data: undefined }));
    mount();
    await userEvent.type(await screen.findByRole("textbox", { name: /key name/i }), "CI");
    await userEvent.click(createBtn());
    const step = await screen.findByRole("dialog", { name: /confirm it.s you/i });
    await userEvent.click(within(step).getByRole("button", { name: /email me a code/i }));
    await userEvent.type(within(step).getByRole("textbox", { name: /code/i }), "00000000");
    await userEvent.click(within(step).getByRole("button", { name: /^verify/i }));
    expect(await within(step).findByRole("alert")).toHaveTextContent(/wrong or expired/i);
    expect(s.createApiKey).toHaveBeenCalledTimes(1);
  });
});

describe("NEW-D-4 FE: roles that cannot arm the controls see them disabled, with the reason", () => {
  it.each(["manager", "analyst", "viewer"])("NEW-D-4 FE AC7: %s sees Create and Revoke disabled, naming Owner or Admin", async (role) => {
    s.listApiKeys.mockResolvedValue(ok([key()]));
    mount({ role });
    await screen.findByText("Reporting pipeline");
    expect(createBtn()).toBeDisabled();
    expect(screen.getByRole("button", { name: /revoke/i })).toBeDisabled();
    expect(screen.getByText("Requires Owner or Admin access")).toBeInTheDocument(); // granted_to["apikey:create"]
    expect(createBtn()).toHaveAccessibleDescription("Requires Owner or Admin access");
  });

  it("NEW-D-4 FE AC8: an admin has both armed", async () => {
    s.listApiKeys.mockResolvedValue(ok([key()]));
    mount({ role: "admin" });
    await screen.findByText("Reporting pipeline");
    await userEvent.type(nameField(), "x");
    expect(createBtn()).toBeEnabled();
    expect(screen.getByRole("button", { name: /revoke/i })).toBeEnabled();
  });
});

describe("NEW-D-4 FE: the plan limit and the four async states", () => {
  it("NEW-D-4 FE AC9: at the limit Create is disabled and the count excludes revoked keys", async () => {
    s.listApiKeys.mockResolvedValue(ok([key({ id: "a" }), key({ id: "b", name: "B" }), key({ id: "c", name: "C" }), key({ id: "d", name: "D", revoked_at: "2026-10-02T00:00:00.000Z" })]));
    mount({ keysMax: 3 });
    await screen.findByText("B");
    await userEvent.type(nameField(), "x");
    expect(createBtn()).toBeDisabled();
    expect(screen.getByText(/3 of 3 keys/)).toBeInTheDocument();
  });

  it("NEW-D-4 FE AC10: a plan without API keys gets a disabled control naming the plan, never a hidden one", () => {
    mount({ keysMax: 0 });
    expect(screen.getByRole("button", { name: /create api key/i })).toBeDisabled();
    expect(screen.getByText(/requires the .* plan/i)).toBeInTheDocument();
  });

  it("NEW-D-4 FE AC11: loading is a skeleton, empty says so, error offers retry", async () => {
    s.listApiKeys.mockReturnValue(new Promise(() => undefined));
    const first = mount();
    expect(first.container.querySelectorAll('[aria-hidden="true"].animate-pulse').length).toBeGreaterThan(0);
    cleanup();
    s.listApiKeys.mockResolvedValue(ok([]));
    mount();
    expect(await screen.findByText(/no api keys yet/i)).toBeInTheDocument();
    cleanup();
    s.listApiKeys.mockResolvedValueOnce(fail(503, "degraded")).mockResolvedValue(ok([key()]));
    mount();
    await userEvent.click(await screen.findByRole("button", { name: /retry/i }));
    expect(await screen.findByText("Reporting pipeline")).toBeInTheDocument();
  });
});

describe("NEW-D-4 FE: the demo backend honours the contract", () => {
  async function call(method: string, path: string, cookie: string, body?: unknown) {
    return demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { cookie, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
  }
  async function login() {
    const r = await demoFetch(new Request("http://demo.nominara.internal/v1/auth/otp/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: DEMO_EMAIL, code: "12345678" }) }));
    return r.headers.get("set-cookie")!.split(";")[0]!;
  }

  it("NEW-D-4 FE AC12: rows use name/key_prefix/permissions; the secret is returned once and never listed; .strict() refuses a stray field", async () => {
    const cookie = await login();
    const bad = await call("POST", "/v1/api-keys", cookie, { label: "old shape", permissions: ["workspace:read"] });
    expect(bad.status).toBe(400);
    const res = await call("POST", "/v1/api-keys", cookie, { name: "Demo CI", permissions: ["workspace:read"] });
    expect(res.status).toBe(201);
    const created = (await res.json()).data;
    expect(created.key).toMatchObject({ name: "Demo CI", key_prefix: expect.stringMatching(/^nk_live_/), permissions: ["workspace:read"], revoked_at: null });
    expect(created.secret.startsWith(created.key.key_prefix)).toBe(true);
    const listed = (await (await call("GET", "/v1/api-keys", cookie)).json()).data;
    expect(JSON.stringify(listed)).not.toContain(created.secret);
    const revoked = await call("DELETE", `/v1/api-keys/${created.key.id}`, cookie);
    expect(revoked.status).toBe(200);
    expect((await revoked.json()).data.revoked_at).not.toBeNull();
  });

  it("NEW-D-4 FE AC13: without a fresh step-up the demo answers 401 step_up_required with details.methods", async () => {
    const cookie = await login();
    const sid = cookie.split("=")[1]!;
    state().sessions.get(sid)!.strongAt = Date.now() - 10 * 60_000;
    const res = await call("POST", "/v1/api-keys", cookie, { name: "late", permissions: ["workspace:read"] });
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error.code).toBe("step_up_required");
    expect(body.error.details.methods).toEqual(expect.arrayContaining(["email_otp"]));
  });
});
