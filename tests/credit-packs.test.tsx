import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreditPacks } from "@/components/settings/CreditPacks";
import { useToasts } from "@/components/feedback/toast";
import type { ApiResult } from "@/lib/api/contract";
import { packReturnRedirect, settlement } from "@/lib/billing/pack-return";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

vi.mock("@/lib/api/settings", () => ({ listCreditPacks: vi.fn(), purchasePack: vi.fn() }));
vi.mock("@/lib/api/session", () => ({ getWallet: vi.fn() }));
let search = "";
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(search) }));
import * as session from "@/lib/api/session";
import * as settings from "@/lib/api/settings";
// Not a permissions test: the viewer is the owner, so the matrix enables every control here.
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));

const s = vi.mocked(settings);
const sess = vi.mocked(session);
const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null }) as ApiResult<T>;
const fail = (status: number, code: string): ApiResult<never> => ({ ok: false, status, error: { code, message: `server says ${code}`, request_id: "r" }, wallet: null }) as unknown as ApiResult<never>;
const PACKS = [
  { key: "starter_vault", display_name: "Starter Vault", credits: 1000, price_usd: "15.00", currency: "usd", min_plan_key: null },
  { key: "agency_vault", display_name: "Agency Vault", credits: 5000, price_usd: "50.00", currency: "usd", min_plan_key: "growth" },
];
const wallet = (available: number) => ({ available, included_balance: 0, purchased_balance: available, reserved: 0, expiring_soon: null, cycle_end: "2026-11-01", lifetime_granted: 0, lifetime_purchased: 0, lifetime_spent: 0, auto_topup: { enabled: false, pack_key: null, threshold: null, max_per_cycle: null, used_this_cycle: 0, trigger_active: false } });

beforeEach(() => {
  vi.resetAllMocks();
  search = "";
  sessionStorage.clear();
  useToasts.setState({ toasts: [] });
});
afterEach(cleanup);

function mount(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe("STORY-076a: the packs list renders what the server sends", () => {
  it("STORY-076a FE AC1: shows display_name and the price from the catalog, one Buy control per pack", async () => {
    s.listCreditPacks.mockResolvedValue(ok(PACKS));
    mount(<CreditPacks ws="w1" />);
    expect(await screen.findByText("Starter Vault")).toBeInTheDocument();
    expect(screen.getByText("Agency Vault")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^buy/i })).toHaveLength(2);
    expect(screen.getByText(/\$15\.00/)).toBeInTheDocument();
  });
});

describe("STORY-076a: purchase redirects to hosted Checkout and claims nothing", () => {
  it("STORY-076a FE AC2: Buy posts the purchase and navigates to checkout_url; no 'added' toast, wallet untouched", async () => {
    s.listCreditPacks.mockResolvedValue(ok(PACKS));
    s.purchasePack.mockResolvedValue(ok({ purchase_id: "p-1", status: "pending" as const, checkout_url: "https://checkout.stripe.com/c/pay/cs_test_1" }));
    sess.getWallet.mockResolvedValue(ok(wallet(100)));
    const navigate = vi.fn();
    mount(<CreditPacks ws="w1" navigate={navigate} />);
    await userEvent.click((await screen.findAllByRole("button", { name: /^buy/i }))[0]!);
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("https://checkout.stripe.com/c/pay/cs_test_1"));
    expect(s.purchasePack).toHaveBeenCalledWith("starter_vault");
    expect(useToasts.getState().toasts.some((t) => /added/i.test(`${t.title} ${t.body ?? ""}`))).toBe(false);
  });

  it("STORY-076a FE AC2b: a refused purchase (403 feature_not_in_plan) names the reason and does not navigate", async () => {
    s.listCreditPacks.mockResolvedValue(ok(PACKS));
    s.purchasePack.mockResolvedValue(fail(403, "feature_not_in_plan"));
    const navigate = vi.fn();
    mount(<CreditPacks ws="w1" navigate={navigate} />);
    await userEvent.click((await screen.findAllByRole("button", { name: /^buy/i }))[1]!);
    await waitFor(() => expect(useToasts.getState().toasts.some((t) => t.tone === "critical")).toBe(true));
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe("STORY-076a: the return from Checkout waits for the wallet", () => {
  const remember = (baseline: number) => sessionStorage.setItem("nominara.pack-purchase", JSON.stringify({ ws: "w1", purchase_id: "p-1", pack_key: "starter_vault", credits: 1000, baseline, at: Date.now() }));

  it("STORY-076a FE AC3: on return the page says credits arrive when Stripe confirms and shows no 'added' until the wallet rose", async () => {
    search = "credit_pack=success";
    remember(100);
    s.listCreditPacks.mockResolvedValue(ok(PACKS));
    sess.getWallet.mockResolvedValue(ok(wallet(100)));
    mount(<CreditPacks ws="w1" pollMs={10} />);
    const banner = await screen.findByRole("status");
    expect(banner).toHaveTextContent(/arrive when stripe confirms/i);
    expect(banner).not.toHaveTextContent(/credits added/i);
  });

  it("STORY-076a FE AC4: polls the wallet and reports the credits only after the wallet shows them", async () => {
    search = "credit_pack=success";
    remember(100);
    s.listCreditPacks.mockResolvedValue(ok(PACKS));
    sess.getWallet.mockResolvedValueOnce(ok(wallet(100))).mockResolvedValueOnce(ok(wallet(100))).mockResolvedValue(ok(wallet(1100)));
    mount(<CreditPacks ws="w1" pollMs={10} />);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/1,000 credits.*(added|landed|arrived)/i));
    expect(sess.getWallet.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  it("STORY-076a FE AC5: nothing polls the wallet when there is no return in progress (idle session, NFR-UI-09)", async () => {
    s.listCreditPacks.mockResolvedValue(ok(PACKS));
    sess.getWallet.mockResolvedValue(ok(wallet(100)));
    mount(<CreditPacks ws="w1" pollMs={10} />);
    await screen.findByText("Starter Vault");
    await new Promise((r) => setTimeout(r, 120));
    expect(sess.getWallet).not.toHaveBeenCalled();
  });

  it("STORY-076a FE AC6: cancel says no charge was made and does not poll", async () => {
    search = "credit_pack=cancel";
    remember(100);
    s.listCreditPacks.mockResolvedValue(ok(PACKS));
    mount(<CreditPacks ws="w1" pollMs={10} />);
    expect(await screen.findByRole("status")).toHaveTextContent(/no charge/i);
    await new Promise((r) => setTimeout(r, 60));
    expect(sess.getWallet).not.toHaveBeenCalled();
  });

  it("STORY-076a FE AC7: settlement is 'landed' only when available >= baseline + credits", () => {
    const p = { ws: "w1", purchase_id: "p", pack_key: "k", credits: 1000, baseline: 100, at: 0 };
    expect(settlement(p, undefined, 1000)).toBe("confirming");
    expect(settlement(p, 100, 1000)).toBe("confirming");
    expect(settlement(p, 1099, 1000)).toBe("confirming");
    expect(settlement(p, 1100, 1000)).toBe("landed");
    expect(settlement(p, 100, 10 * 60_000)).toBe("slow");
  });

  it("STORY-076a FE AC8: the API's return URL (/settings/plan?credit_pack=) lands on Billing, where the wallet lives", () => {
    expect(packReturnRedirect("plan", { credit_pack: "success" })).toBe("/settings/billing?credit_pack=success");
    expect(packReturnRedirect("plan", { credit_pack: "cancel" })).toBe("/settings/billing?credit_pack=cancel");
    expect(packReturnRedirect("plan", {})).toBeNull();
    expect(packReturnRedirect("billing", { credit_pack: "success" })).toBeNull();
    expect(packReturnRedirect("plan", { credit_pack: "<script>" })).toBeNull();
  });
});

describe("STORY-076a: four async states (NFR-UI-05)", () => {
  it("STORY-076a FE AC9: loading is a skeleton, empty says what to do, error offers retry", async () => {
    s.listCreditPacks.mockReturnValue(new Promise(() => undefined));
    const a = mount(<CreditPacks ws="w1" />);
    expect(a.container.querySelectorAll('[aria-hidden="true"].animate-pulse').length).toBeGreaterThan(0);
    cleanup();

    s.listCreditPacks.mockResolvedValue(ok([]));
    mount(<CreditPacks ws="w1" />);
    expect(await screen.findByText(/no credit packs/i)).toBeInTheDocument();
    cleanup();

    s.listCreditPacks.mockResolvedValueOnce(fail(503, "degraded")).mockResolvedValue(ok(PACKS));
    mount(<CreditPacks ws="w1" />);
    await userEvent.click(await screen.findByRole("button", { name: /retry/i }));
    expect(await screen.findByText("Starter Vault")).toBeInTheDocument();
  });
});

describe("STORY-076a: the demo purchase route matches the contract (pending + stub URL, credits later)", () => {
  async function call(method: string, path: string, cookie: string, body?: unknown) {
    return demoFetch(new Request(`http://demo.nominara.internal${path}`, { method, headers: { cookie, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }));
  }
  it("STORY-076a FE AC10: purchase answers pending with a checkout_url; the wallet does not move until settlement", async () => {
    const login = await demoFetch(new Request("http://demo.nominara.internal/v1/auth/otp/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: DEMO_EMAIL, code: "12345678" }) }));
    const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
    const packs = (await (await call("GET", "/v1/billing/credit-packs", cookie)).json()).data;
    expect(packs[0]).toMatchObject({ key: "starter_vault", display_name: expect.any(String), currency: "usd" });
    const before = (await (await call("GET", "/v1/billing/wallet", cookie)).json()).data.available;
    const res = await call("POST", "/v1/billing/credit-packs/starter_vault/purchase", cookie, {});
    const body = (await res.json()).data;
    expect(body).toMatchObject({ status: "pending", purchase_id: expect.any(String), checkout_url: expect.stringContaining("credit_pack=success") });
    expect(body).not.toHaveProperty("credits");
    expect(Number(res.headers.get("x-nominara-credits-available"))).toBe(before);
    expect((await (await call("GET", "/v1/billing/wallet", cookie)).json()).data.available).toBe(before);
    await new Promise((r) => setTimeout(r, 2200));
    expect((await (await call("GET", "/v1/billing/wallet", cookie)).json()).data.available).toBe(before + 1000);
  });
});
