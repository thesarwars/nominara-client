import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Portal } from "@/components/portal/Portal";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

vi.mock("@/lib/api/portal", () => ({ getPortalOverview: vi.fn(async () => ({ ok: false, status: 503, error: { code: "degraded", message: "x", request_id: "r" }, wallet: null })), getPortalGrowthMap: vi.fn(), getPortalMatrix: vi.fn(), getPortalSources: vi.fn(), getPortalTasks: vi.fn() }));

const problem = (status: number, code: string, message: string, details?: Record<string, unknown>) => new Response(JSON.stringify({ error: { code, message, details, request_id: "r" } }), { status, headers: { "content-type": "application/problem+json" } });
const codeSent = () => new Response(JSON.stringify({ data: { code_sent: true } }), { status: 202, headers: { "content-type": "application/json" } });
const opened = () => new Response(JSON.stringify({ data: { expires_at: "2099-01-01T00:00:00.000Z" } }), { status: 200 });
const SECRET = "s".repeat(43);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
beforeEach(() => vi.clearAllMocks());

function mount() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <Portal secret={SECRET} />
    </QueryClientProvider>,
  );
}
/** Password, then the work email the API asked for, landing on the code step. */
async function toCodeStep(fetchMock: ReturnType<typeof vi.fn>) {
  mount();
  await userEvent.type(screen.getByLabelText(/password/i), "correct-horse");
  await userEvent.click(screen.getByRole("button", { name: /view report/i }));
  await userEvent.type(await screen.findByLabelText(/work email/i), "me@client.com");
  await userEvent.click(screen.getByRole("button", { name: /view report|send code/i }));
  await screen.findByLabelText(/code/i);
  return fetchMock;
}
const emailRequired = () => problem(400, "validation_failed", "an email address is required for this link", { issues: [{ path: ["email"], message: "required" }] });

describe("STORY-098 client: the emailed-code step of the portal gate", () => {
  it("STORY-098 s7: a 202 code_sent moves to a code step that names the address; it is not an open session", async () => {
    const f = vi.fn().mockResolvedValueOnce(emailRequired()).mockResolvedValueOnce(codeSent());
    vi.stubGlobal("fetch", f);
    await toCodeStep(f);
    expect(screen.getByText(/me@client\.com/)).toBeInTheDocument();
    expect(screen.getByLabelText(/code/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^password/i)).toBeNull();
  });

  it("STORY-098 s7: the code is posted (to be forwarded to /portal/session/verify) with secret, password, email and code, and opens the report", async () => {
    const f = vi.fn().mockResolvedValueOnce(emailRequired()).mockResolvedValueOnce(codeSent()).mockResolvedValueOnce(opened());
    vi.stubGlobal("fetch", f);
    await toCodeStep(f);
    await userEvent.type(screen.getByLabelText(/code/i), "123456");
    await userEvent.click(screen.getByRole("button", { name: /verify/i }));
    const [url, init] = f.mock.calls[2]!;
    expect(url).toBe("/api/auth/portal-session"); // the route forwards a body carrying `code` to /portal/session/verify
    expect(JSON.parse(init.body)).toEqual({ secret: SECRET, password: "correct-horse", email: "me@client.com", code: "123456" });
    expect(await screen.findByRole("button", { name: /retry/i })).toBeInTheDocument(); // past the gate: the (mocked) read ran
  });

  it("STORY-098 s7: a wrong code (401) stays on the code step with the server's neutral message", async () => {
    const f = vi.fn().mockResolvedValueOnce(emailRequired()).mockResolvedValueOnce(codeSent()).mockResolvedValueOnce(problem(401, "unauthenticated", "the link or code is not valid"));
    vi.stubGlobal("fetch", f);
    await toCodeStep(f);
    await userEvent.type(screen.getByLabelText(/code/i), "000000");
    await userEvent.click(screen.getByRole("button", { name: /verify/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/code is not valid/i);
    expect(screen.getByLabelText(/code/i)).toBeInTheDocument();
  });

  it("STORY-098 s16: a revoked or expired link on the code step shows the neutral page", async () => {
    const f = vi.fn().mockResolvedValueOnce(emailRequired()).mockResolvedValueOnce(codeSent()).mockResolvedValueOnce(problem(401, "token_revoked", "gone"));
    vi.stubGlobal("fetch", f);
    await toCodeStep(f);
    await userEvent.type(screen.getByLabelText(/code/i), "123456");
    await userEvent.click(screen.getByRole("button", { name: /verify/i }));
    expect(await screen.findByText(/this link has expired/i)).toBeInTheDocument();
  });

  it("STORY-098 daily cap: 429 when requesting a code says plainly how long until a new one can be requested, in hours when over an hour", async () => {
    const f = vi.fn().mockResolvedValueOnce(emailRequired()).mockResolvedValueOnce(problem(429, "rate_limited", "too many codes requested; try again later", { retry_after_ms: 5 * 3_600_000 }));
    vi.stubGlobal("fetch", f);
    mount();
    await userEvent.type(screen.getByLabelText(/password/i), "correct-horse");
    await userEvent.click(screen.getByRole("button", { name: /view report/i }));
    await userEvent.type(await screen.findByLabelText(/work email/i), "me@client.com");
    await userEvent.click(screen.getByRole("button", { name: /view report|send code/i }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/too many codes/i);
    expect(alert).toHaveTextContent(/5 hours/i);
    expect(screen.getByLabelText(/work email/i)).toBeInTheDocument();
  });

  it("STORY-098 s6: 429 on the code step is shown with its wait and keeps the code field", async () => {
    const f = vi.fn().mockResolvedValueOnce(emailRequired()).mockResolvedValueOnce(codeSent()).mockResolvedValueOnce(problem(429, "rate_limited", "too many attempts", { retry_after_ms: 15 * 60_000 }));
    vi.stubGlobal("fetch", f);
    await toCodeStep(f);
    await userEvent.type(screen.getByLabelText(/code/i), "123456");
    await userEvent.click(screen.getByRole("button", { name: /verify/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/15 minutes/i);
    expect(screen.getByLabelText(/code/i)).toBeInTheDocument();
  });

  it("STORY-098: 'Use a different address' returns to the email field", async () => {
    const f = vi.fn().mockResolvedValueOnce(emailRequired()).mockResolvedValueOnce(codeSent());
    vi.stubGlobal("fetch", f);
    await toCodeStep(f);
    await userEvent.click(screen.getByRole("button", { name: /different address/i }));
    expect(screen.getByLabelText(/work email/i)).toBeInTheDocument();
  });
});

describe("STORY-098 client: the demo portal speaks the 202 + verify contract", () => {
  async function call(method: string, path: string, cookie?: string, body?: unknown) {
    const res = await demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
    return { res, json: await res.json() };
  }
  it("STORY-098 s7: an allowed domain gets 202 {code_sent:true} and NO cookie; the code opens the session; a wrong code is 401", async () => {
    const login = await call("POST", "/v1/auth/otp/verify", undefined, { email: DEMO_EMAIL, code: "12345678" });
    const cookie = login.res.headers.get("set-cookie")!.split(";")[0]!;
    const hub = (await call("GET", "/v1/projects", cookie)).json.data.find((x: { slug: string }) => x.slug === "hubspot-crm");
    const t = (await call("POST", "/v1/share-tokens", cookie, { label: "L", scope_project_ids: [hub.id], scope_tabs: ["overview"], password: "correct-horse", allowed_email_domains: ["client.com"] })).json.data;
    const sent = await call("POST", "/v1/portal/session", undefined, { secret: t.secret, password: "correct-horse", email: "me@client.com" });
    expect(sent.res.status).toBe(202);
    expect(sent.json.data).toEqual({ code_sent: true });
    expect(sent.res.headers.get("set-cookie")).toBeNull();
    const bad = await call("POST", "/v1/portal/session/verify", undefined, { secret: t.secret, password: "correct-horse", email: "me@client.com", code: "000000" });
    expect([bad.res.status, bad.json.error.code]).toEqual([401, "unauthenticated"]);
    const ok = await call("POST", "/v1/portal/session/verify", undefined, { secret: t.secret, password: "correct-horse", email: "me@client.com", code: "123456" });
    expect(ok.res.status).toBe(200);
    expect(Object.keys(ok.json.data)).toEqual(["expires_at"]);
    expect(ok.res.headers.get("set-cookie")).toMatch(/nominara_portal=/);
  });
});
