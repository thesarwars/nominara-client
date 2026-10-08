import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Portal } from "@/components/portal/Portal";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

vi.mock("@/lib/api/portal", () => ({ getPortalOverview: vi.fn(), getPortalGrowthMap: vi.fn(), getPortalMatrix: vi.fn(), getPortalSources: vi.fn(), getPortalTasks: vi.fn() }));
import * as portalApi from "@/lib/api/portal";

const p = vi.mocked(portalApi);
const problemBody = (status: number, code: string, message: string, details?: Record<string, unknown>) => new Response(JSON.stringify({ error: { code, message, details, request_id: "r" } }), { status, headers: { "content-type": "application/problem+json" } });
const failOverview = (status: number, code: string) => ({ ok: false, status, error: { code, message: `server says ${code}`, request_id: "r" }, wallet: null }) as never;

beforeEach(() => vi.resetAllMocks());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <Portal secret={"s".repeat(43)} />
    </QueryClientProvider>,
  );
}
async function submit(password = "correct-horse") {
  await userEvent.type(screen.getByLabelText(/password/i), password);
  await userEvent.click(screen.getByRole("button", { name: /view report/i }));
}

describe("NEW-E-FE: the portal gate speaks the real API's refusals", () => {
  it("NEW-E-FE AC12: 401 token_revoked (revoked, expired, over its view cap) shows the neutral page, not a form", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => problemBody(401, "token_revoked", "this link is no longer available")));
    mount();
    await submit();
    expect(await screen.findByText(/this link (has expired|is no longer available)/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/password/i)).toBeNull();
  });

  it("NEW-E-FE AC13: 400 validation_failed on `email` (details.issues) asks for the work email; it is not an error toast", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => problemBody(400, "validation_failed", "an email address is required for this link", { issues: [{ path: ["email"], message: "required for this link" }] })));
    mount();
    await submit();
    expect(await screen.findByLabelText(/work email/i)).toBeInTheDocument();
  });

  it("NEW-E-FE AC14: a wrong password (401 unauthenticated) stays on the gate with the server's neutral message", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => problemBody(401, "unauthenticated", "the link or password is not valid")));
    mount();
    await submit("nope");
    expect(await screen.findByRole("alert")).toHaveTextContent(/link or password is not valid/i);
    expect(screen.getByLabelText(/password/i)).toBeInTheDocument();
  });

  it("NEW-E-FE AC15: 429 says when to try again, from details.retry_after_ms, and keeps the gate", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => problemBody(429, "rate_limited", "too many attempts; try again later", { retry_after_ms: 15 * 60_000 })));
    mount();
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent(/15 minutes/i);
    expect(screen.getByLabelText(/password/i)).toBeInTheDocument();
  });

  it("NEW-E-FE AC16: 503 degraded is an outage, not an expired link — the gate stays with a retryable message", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => problemBody(503, "degraded", "the portal is not available")));
    mount();
    await submit();
    expect(await screen.findByRole("alert")).toHaveTextContent(/try again/i);
    expect(screen.queryByText(/expired|no longer available/i)).toBeNull();
    expect(screen.getByLabelText(/password/i)).toBeInTheDocument();
  });
});

describe("NEW-E-FE: after the gate, reads re-check the link on every request", () => {
  const open = () => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: { expires_at: "2099-01-01T00:00:00.000Z" } }), { status: 200 })));

  it("NEW-E-FE AC17: revoked while open -> the next read (401 token_revoked) shows the neutral page", async () => {
    open();
    p.getPortalOverview.mockResolvedValue(failOverview(401, "token_revoked"));
    mount();
    await submit();
    expect(await screen.findByText(/this link (has expired|is no longer available)/i)).toBeInTheDocument();
  });

  it("NEW-E-FE AC18: an expired portal session (401 unauthenticated) returns to the password gate", async () => {
    open();
    p.getPortalOverview.mockResolvedValue(failOverview(401, "unauthenticated"));
    mount();
    await submit();
    await waitFor(() => expect(screen.getByLabelText(/password/i)).toBeInTheDocument());
    expect(screen.queryByText(/expired|no longer available/i)).toBeNull();
  });

  it("NEW-E-FE AC19: a 503 on the read is an error state with Retry, never the neutral 'expired' page", async () => {
    open();
    p.getPortalOverview.mockResolvedValueOnce(failOverview(503, "degraded"));
    mount();
    await submit();
    expect(await screen.findByRole("button", { name: /retry/i })).toBeInTheDocument();
    expect(screen.queryByText(/expired|no longer available/i)).toBeNull();
  });
});

describe("NEW-E-FE: the demo portal session matches the contract and the real refusals", () => {
  async function call(method: string, path: string, cookie?: string, body?: unknown) {
    const res = await demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
    return { res, json: await res.json() };
  }
  it("NEW-E-FE AC20: 200 {expires_at}; revoked -> 401 token_revoked; unknown -> 401 unauthenticated (no oracle); email required -> 400 with details.issues; reads after revoke -> 401 token_revoked", async () => {
    const login = await call("POST", "/v1/auth/otp/verify", undefined, { email: DEMO_EMAIL, code: "12345678" });
    const cookie = login.res.headers.get("set-cookie")!.split(";")[0]!;
    const hub = (await call("GET", "/v1/projects", cookie)).json.data.find((x: { slug: string }) => x.slug === "hubspot-crm");
    const mint = async (extra: object = {}) => (await call("POST", "/v1/share-tokens", cookie, { label: "L", scope_project_ids: [hub.id], scope_tabs: ["overview"], password: "correct-horse", ...extra })).json.data;

    const a = await mint();
    const ok = await call("POST", "/v1/portal/session", undefined, { secret: a.secret, password: "correct-horse" });
    expect(ok.res.status).toBe(200);
    expect(Object.keys(ok.json.data)).toEqual(["expires_at"]);
    const pc = ok.res.headers.get("set-cookie")!.split(";")[0]!;

    await call("DELETE", `/v1/share-tokens/${a.token.id}`, cookie);
    const read = await call("GET", "/v1/portal/overview", pc);
    expect([read.res.status, read.json.error.code]).toEqual([401, "token_revoked"]);
    const again = await call("POST", "/v1/portal/session", undefined, { secret: a.secret, password: "correct-horse" });
    expect([again.res.status, again.json.error.code]).toEqual([401, "token_revoked"]);

    const unknown = await call("POST", "/v1/portal/session", undefined, { secret: "x".repeat(43), password: "correct-horse" });
    expect([unknown.res.status, unknown.json.error.code]).toEqual([401, "unauthenticated"]);

    const b = await mint({ allowed_email_domains: ["client.com"] });
    const noEmail = await call("POST", "/v1/portal/session", undefined, { secret: b.secret, password: "correct-horse" });
    expect(noEmail.res.status).toBe(400);
    expect(noEmail.json.error.details.issues[0].path).toEqual(["email"]);
    const wrongDomain = await call("POST", "/v1/portal/session", undefined, { secret: b.secret, password: "correct-horse", email: "x@other.com" });
    expect([wrongDomain.res.status, wrongDomain.json.error.code]).toEqual([401, "unauthenticated"]); // same refusal as a wrong password
  });
});
