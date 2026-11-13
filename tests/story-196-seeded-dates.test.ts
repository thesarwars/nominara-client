// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * STORY-196 AC1 / AC4. The pixel spec's routes render seeded dates, and the demo derives nearly all of them from its own clock. The baselines
 * are only stable if NO seeded date depends on the real wall clock once NOMINARA_DEMO_NOW pins the server: this test boots the demo at two real
 * wall clocks a month boundary apart, with the same pin, and requires every date the pixel-tested routes read to be identical. The control
 * boots them with no pin and requires the dates to MOVE, so the list below provably holds clock-derived dates (the test can fail).
 */
const PIN = "2026-10-27T12:00:00Z";
const REAL_A = "2026-10-27T12:00:00Z";
const REAL_B = "2026-12-04T12:00:00Z"; // crosses a month boundary, and a year-cycle anchor (the 31st)

/** The data behind each pixel-tested route that renders a seeded date: settings (security, team, trust, billing, integrations, whitelabel), overview, competitors, sources, aux, reports. */
const WS_ENDPOINTS = ["/v1/me/sessions", "/v1/me/passkeys", "/v1/me/oauth", "/v1/api-keys", "/v1/audit-log", "/v1/billing/wallet/ledger", "/v1/billing/invoices", "/v1/billing/subscription", "/v1/billing/usage", "/v1/scheduled-reports", "/v1/share-tokens", "/v1/projects"];
const PROJECT_ENDPOINTS = ["sources", "aux-audits", "aux-findings", "competitors/panel", "tasks", "gsc"];

async function datesAt(real: string, pin: string | null): Promise<Record<string, string[]>> {
  vi.resetModules();
  const g = globalThis as unknown as Record<string | symbol, unknown>;
  delete g.__nominaraDemo;
  delete g[Symbol.for("nominara.demo.clock")];
  if (pin) process.env.NOMINARA_DEMO_NOW = pin;
  else delete process.env.NOMINARA_DEMO_NOW;
  vi.setSystemTime(new Date(real));
  const { demoFetch } = await import("@/lib/demo/backend");
  const { DEMO_EMAIL } = await import("@/lib/demo/seed");
  const call = (path: string, init: RequestInit = {}) => demoFetch(new Request(`http://demo.nominara.internal${path}`, init));
  const login = await call("/v1/auth/otp/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: DEMO_EMAIL, code: "12345678" }) });
  const cookie = login.headers.get("set-cookie")!.split(";")[0]!;
  const get = async (path: string) => (await call(path, { headers: { cookie } })).text();
  const out: Record<string, string[]> = {};
  const scan = (key: string, text: string) => (out[key] = [...text.matchAll(/\d{4}-\d{2}-\d{2}/g)].map((m) => m[0]));
  for (const p of WS_ENDPOINTS) scan(p, await get(p));
  const projects = JSON.parse(await get("/v1/projects")).data as { id: string; slug: string }[];
  const stripe = projects.find((p) => p.slug === "stripe-payments")!;
  for (const e of PROJECT_ENDPOINTS) scan(`/v1/projects/stripe-payments/${e}`, await get(`/v1/projects/${stripe.id}/${e}`));
  return out;
}

afterEach(() => {
  vi.useRealTimers();
  delete process.env.NOMINARA_DEMO_NOW;
});

describe("STORY-196: the dates the pixel-tested routes read do not depend on the real wall clock once the demo is pinned", () => {
  it("STORY-196 AC1: pinned, every seeded date is identical whether the real clock is in October or in December", async () => {
    const a = await datesAt(REAL_A, PIN);
    const b = await datesAt(REAL_B, PIN);
    const moved = Object.keys(a).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
    expect(moved, `endpoints whose seeded dates followed the real clock despite the pin: ${moved.join(", ")}`).toEqual([]);
    expect(Object.values(a).flat().length).toBeGreaterThan(20); // the list reads real dates, not an empty set
  });

  it("STORY-196 AC1 (control): unpinned, the same endpoints' dates DO move, so the test above can fail", async () => {
    const a = await datesAt(REAL_A, null);
    const b = await datesAt(REAL_B, null);
    const moved = Object.keys(a).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
    expect(moved.length).toBeGreaterThanOrEqual(5);
  });
});
