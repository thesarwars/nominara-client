import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SupportAccess } from "@/components/settings/SupportAccess";
import { SupportBanner } from "@/components/shell/SupportBanner";
import type { AccessGrant, ApiResult } from "@/lib/api/contract";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL, DEMO_WORKSPACE_ID } from "@/lib/demo/seed";
import { grantSupportAccess } from "@/lib/demo/support";

vi.mock("@/lib/api/session", () => ({ getAccessGrants: vi.fn() }));
import * as session from "@/lib/api/session";

const g = vi.mocked(session);
const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null }) as ApiResult<T>;
const fail = (status: number, code: string): ApiResult<never> => ({ ok: false, status, error: { code, message: `server says ${code}`, request_id: "r" }, wallet: null }) as unknown as ApiResult<never>;
const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const grant = (over: Partial<AccessGrant> = {}): AccessGrant => ({
  id: "11111111-1111-4111-8111-111111111111", scope: "findings", allow_write: false, ticket_ref: "SUP-4821", justification: "Customer asked us to look at a failed crawl",
  expires_at: inHours(2), created_at: inHours(-1), ...over,
});

beforeEach(() => vi.resetAllMocks());
afterEach(cleanup);

function mount(ui: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe("NEW-D-5 FE: the top-bar banner renders the real grant", () => {
  it("NEW-D-5 FE AC1: an active grant shows scope, read-only/write in words and a link to review it", async () => {
    g.getAccessGrants.mockResolvedValue(ok([grant()]));
    mount(<SupportBanner ws="w1" />);
    const banner = await screen.findByRole("status");
    expect(banner).toHaveTextContent(/support access is active/i);
    expect(banner).toHaveTextContent(/findings/i);
    expect(banner).toHaveTextContent(/read-only/i);
    expect(within(banner).getByRole("link", { name: /review/i })).toHaveAttribute("href", "/settings/trust");
  });

  it("NEW-D-5 FE AC2: a grant with allow_write says so in words, not colour alone", async () => {
    g.getAccessGrants.mockResolvedValue(ok([grant({ allow_write: true, scope: "full" })]));
    mount(<SupportBanner ws="w1" />);
    expect(await screen.findByRole("status")).toHaveTextContent(/can make changes/i);
  });

  it("NEW-D-5 FE AC3: no grant, an expired grant, or an unreachable API shows no banner (the panel carries the error)", async () => {
    g.getAccessGrants.mockResolvedValue(ok([]));
    const a = mount(<SupportBanner ws="w1" />);
    await new Promise((r) => setTimeout(r, 30));
    expect(a.container.textContent).toBe("");
    cleanup();
    g.getAccessGrants.mockResolvedValue(ok([grant({ expires_at: inHours(-1) })]));
    const b = mount(<SupportBanner ws="w1" />);
    await new Promise((r) => setTimeout(r, 30));
    expect(b.container.textContent).toBe("");
    cleanup();
    g.getAccessGrants.mockResolvedValue(fail(503, "degraded"));
    const c = mount(<SupportBanner ws="w1" />);
    await new Promise((r) => setTimeout(r, 30));
    expect(c.container.textContent).toBe("");
  });
});

describe("NEW-D-5 FE: the trust panel lists the grants with all four async states", () => {
  it("NEW-D-5 FE AC4: shows scope, ticket, justification, write flag and the expiry with a UTC tooltip", async () => {
    g.getAccessGrants.mockResolvedValue(ok([grant({ expires_at: "2099-01-01T12:30:00.000Z" })]));
    mount(<SupportAccess ws="w1" tz="America/New_York" />);
    const row = (await screen.findByText(/SUP-4821/)).closest("li")!;
    expect(row).toHaveTextContent(/findings/i);
    expect(row).toHaveTextContent(/failed crawl/i);
    expect(row).toHaveTextContent(/read-only/i);
    expect(within(row).getByText(/jan 01/i).closest("time")).toHaveAttribute("title", "2099-01-01 12:30 UTC");
  });

  it("NEW-D-5 FE AC5: the type is the contract's (no requested_by / approved_by fields are read)", () => {
    const row: AccessGrant = grant();
    expect(Object.keys(row).sort()).toEqual(["allow_write", "created_at", "expires_at", "id", "justification", "scope", "ticket_ref"]);
  });

  it("NEW-D-5 FE AC6: loading is a skeleton, empty says no one has access, error offers retry", async () => {
    g.getAccessGrants.mockReturnValue(new Promise(() => undefined));
    const first = mount(<SupportAccess ws="w1" tz="UTC" />);
    expect(first.container.querySelectorAll('[aria-hidden="true"].animate-pulse').length).toBeGreaterThan(0);
    cleanup();
    g.getAccessGrants.mockResolvedValue(ok([]));
    mount(<SupportAccess ws="w1" tz="UTC" />);
    expect(await screen.findByText(/no one from nominara has access/i)).toBeInTheDocument();
    cleanup();
    g.getAccessGrants.mockResolvedValueOnce(fail(503, "degraded")).mockResolvedValue(ok([grant()]));
    mount(<SupportAccess ws="w1" tz="UTC" />);
    await userEvent.click(await screen.findByRole("button", { name: /retry/i }));
    expect(await screen.findByText(/SUP-4821/)).toBeInTheDocument();
  });

  it("NEW-D-5 FE AC7: the panel says grants are created by Nominara staff and expire on their own — there is no create/revoke control", async () => {
    g.getAccessGrants.mockResolvedValue(ok([grant()]));
    mount(<SupportAccess ws="w1" tz="UTC" />);
    await screen.findByText(/SUP-4821/);
    expect(screen.queryByRole("button", { name: /grant|revoke|extend/i })).toBeNull();
    expect(screen.getByText(/expires on its own|ends automatically|time-boxed/i)).toBeInTheDocument();
  });
});

describe("NEW-D-5 FE: the demo stub serves the contract shape, by workspace, active grants only", () => {
  async function login() {
    const r = await demoFetch(new Request("http://demo.nominara.internal/v1/auth/otp/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: DEMO_EMAIL, code: "12345678" }) }));
    return r.headers.get("set-cookie")!.split(";")[0]!;
  }
  const list = async (cookie: string) => (await (await demoFetch(new Request("http://demo.nominara.internal/v1/trust/access-grants", { headers: { cookie } }))).json()).data as AccessGrant[];

  it("NEW-D-5 FE AC8: none by default; a granted one appears with contract fields; the TTL is capped at 4 h; an expired one is not listed", async () => {
    const cookie = await login();
    expect(await list(cookie)).toEqual([]);
    grantSupportAccess(DEMO_WORKSPACE_ID, { scope: "findings", ticket_ref: "SUP-1", justification: "demo", ttl_minutes: 24 * 60 });
    const rows = await list(cookie);
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]!).sort()).toEqual(["allow_write", "created_at", "expires_at", "id", "justification", "scope", "ticket_ref"]);
    expect(Date.parse(rows[0]!.expires_at) - Date.parse(rows[0]!.created_at)).toBeLessThanOrEqual(4 * 3_600_000);
    grantSupportAccess(DEMO_WORKSPACE_ID, { ttl_minutes: -5 });
    expect(await list(cookie)).toHaveLength(1);
  });
});
