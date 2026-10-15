import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RunStatus } from "@/components/overview/RunStatus";
import { SchedulePanel } from "@/components/overview/SchedulePanel";
import { useToasts } from "@/components/feedback/toast";
import type { ApiResult, Run, RunEstimate, Scorecards } from "@/lib/api/contract";
import { demoFetch } from "@/lib/demo/backend";
import { DEMO_EMAIL } from "@/lib/demo/seed";

vi.mock("@/lib/api/tracking", () => ({ estimateRun: vi.fn(), triggerDeepScan: vi.fn(), undoRun: vi.fn(), cancelRun: vi.fn(), getRun: vi.fn() }));
import * as tracking from "@/lib/api/tracking";
// Not a permissions test: the viewer is the owner, so the matrix enables every control here.
vi.mock("@/lib/permissions/useCan", async () => (await import("./helpers/can-as")).canAs("owner"));

const t = vi.mocked(tracking);
afterEach(cleanup);
beforeEach(() => {
  vi.resetAllMocks();
  useToasts.setState({ toasts: [] });
});

const ok = <T,>(data: T): ApiResult<T> => ({ ok: true, status: 200, data, wallet: null }) as ApiResult<T>;
const fail = (status: number, code: string, details?: Record<string, unknown>): ApiResult<never> =>
  ({ ok: false, status, error: { code, message: `server says ${code}`, details, request_id: "r" }, wallet: null }) as unknown as ApiResult<never>;

const est = (over: Partial<RunEstimate> = {}, confirm = false): RunEstimate => ({
  credits: 10, forecast: { planned_cells: 10, live_cells: 8, cached_cells: 2, cached_by_layer: { l1: 2, l2: 0 } }, prompt_count: 5, engine_keys: ["gemini", "chatgpt"], capturable: true, credits_charged: 0,
  wallet: { available: 500, after: 490, shortfall: null, cycle_end: "2026-11-01" }, scans_affordable: 50, confirmation: { required: confirm, reasons: confirm ? ["credits_above_threshold"] : [] }, ...over,
});
const run = (over: Partial<Run> = {}): Run => ({
  run_id: "r1", project_id: "p1", trigger: "manual", status: "queued", engine_keys: ["gemini"], planned: 10, captured: 0, skipped: 0, failed: 0, pct: 0, eta_ms: null, started_at: null, finished_at: null, charge: null,
  forecast: { planned_cells: 10, live_cells: 8, cached_cells: 2, cached_by_layer: { l1: 2, l2: 0 } }, ...over,
});

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}
const panel = () =>
  wrap(<SchedulePanel ws="w1" project={{ id: "p1", name: "Acme", prompts_active: 5 }} sc={{ engines: [] } as unknown as Scorecards} price={10} available={500} prioritySubset={null} timeZone="UTC" />);
const trigger = () => screen.getByRole("button", { name: /run deep scan now/i });

describe("NEW-A-9: capturable=false disables the trigger with the honest reason", () => {
  it("NEW-A-9 AC1: estimate.capturable=false never reaches confirm, names the reason, offers no purchase", async () => {
    t.estimateRun.mockResolvedValue(ok(est({ capturable: false })));
    panel();
    await userEvent.click(trigger());
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/no engine|nothing.*capture|capturable/i));
    expect(t.triggerDeepScan).not.toHaveBeenCalled();
    expect(trigger()).toBeDisabled();
    expect(screen.queryByRole("link", { name: /buy|top up/i })).toBeNull();
  });
});

describe("NEW-A-9: 422 precondition_unmet reasons are distinct and never a purchase prompt", () => {
  for (const reason of ["no_capturable_scope", "price_not_agreed"] as const) {
    it(`NEW-A-9 AC4: ${reason}`, async () => {
      t.estimateRun.mockResolvedValue(ok(est()));
      t.triggerDeepScan.mockResolvedValue(fail(422, "precondition_unmet", { reason }));
      panel();
      await userEvent.click(trigger());
      const msg = await screen.findByRole("alert");
      expect(screen.queryByRole("link", { name: /buy|top up/i })).toBeNull();
      expect(msg.textContent).not.toMatch(/buy credits|insufficient/i);
    });
  }
  it("NEW-A-9 AC4: the two reasons read differently", async () => {
    const texts: string[] = [];
    for (const reason of ["no_capturable_scope", "price_not_agreed"]) {
      cleanup();
      t.estimateRun.mockResolvedValue(ok(est()));
      t.triggerDeepScan.mockResolvedValue(fail(422, "precondition_unmet", { reason }));
      panel();
      await userEvent.click(trigger());
      texts.push((await screen.findByRole("alert")).textContent ?? "");
    }
    expect(texts[0]).not.toEqual(texts[1]);
  });
  it("NEW-A-9 AC4: 402 keeps its own purchase state", async () => {
    t.estimateRun.mockResolvedValue(ok(est()));
    t.triggerDeepScan.mockResolvedValue(fail(402, "insufficient_credits", { required: 10, available: 3, packs: [{ key: "starter_vault", credits: 1000, price_usd: "15" }] }));
    panel();
    await userEvent.click(trigger());
    expect(await screen.findByText(/short by/i)).toBeInTheDocument();
  });
});

describe("NEW-A-9: undo", () => {
  async function started() {
    t.estimateRun.mockResolvedValue(ok(est()));
    t.triggerDeepScan.mockResolvedValue(ok(run()));
    panel();
    await userEvent.click(trigger());
    await waitFor(() => expect(useToasts.getState().toasts.length).toBe(1));
  }
  it("NEW-A-9 AC2: undo is offered only when confirmation is not required", async () => {
    await started();
    expect(useToasts.getState().toasts[0]!.action?.label).toBe("Undo");
  });
  it("NEW-A-9 AC2: a confirmation-required scan (above threshold) shows the modal, not undo", async () => {
    t.estimateRun.mockResolvedValue(ok(est({ credits: 100 }, true)));
    panel();
    await userEvent.click(trigger());
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(t.triggerDeepScan).not.toHaveBeenCalled();
    expect(useToasts.getState().toasts).toHaveLength(0);
  });
  for (const refusal of ["action_was_confirmed", "work_started", "window_closed"] as const) {
    it(`NEW-A-9 AC4: undo refusal ${refusal} is reported, never assumed to have succeeded`, async () => {
      await started();
      t.undoRun.mockResolvedValue(ok({ run: run({ status: "running" }), credits_refunded: 0, refusal }));
      await act(async () => useToasts.getState().toasts[0]!.action!.run());
      await waitFor(() => expect(useToasts.getState().toasts.some((x) => x.tone === "critical" && /not undone|could not be undone|can.t be undone/i.test(x.title))).toBe(true));
      expect(useToasts.getState().toasts.some((x) => /refunded|released/i.test(`${x.title} ${x.body}`))).toBe(false);
    });
  }
  it("NEW-A-9: a successful undo states the refunded figure", async () => {
    await started();
    t.undoRun.mockResolvedValue(ok({ run: run({ status: "canceled" }), credits_refunded: 10, refusal: null }));
    await act(async () => useToasts.getState().toasts[0]!.action!.run());
    await waitFor(() => expect(useToasts.getState().toasts.some((x) => /10/.test(`${x.title} ${x.body}`) && /refund|released/i.test(`${x.title} ${x.body}`))).toBe(true));
  });
});

describe("NEW-A-9: cancel", () => {
  it("NEW-A-9 AC3: a running scan has a Cancel button that calls cancelRun and shows canceled", async () => {
    t.getRun.mockResolvedValue(ok(run({ status: "running", pct: 30, captured: 3 })));
    t.cancelRun.mockResolvedValue(ok(run({ status: "canceled", pct: 30, captured: 3 })));
    wrap(<RunStatus ws="w1" runId="r1" onClose={() => undefined} />);
    await userEvent.click(await screen.findByRole("button", { name: /cancel scan/i }));
    expect(t.cancelRun).toHaveBeenCalledWith("r1");
    expect(await screen.findByText(/scan cancelled/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /cancel scan/i })).toBeNull();
  });
  it("NEW-A-9 AC4: a refused cancel (409) is reported, the run stays as it was", async () => {
    t.getRun.mockResolvedValue(ok(run({ status: "running" })));
    t.cancelRun.mockResolvedValue(fail(409, "conflict"));
    wrap(<RunStatus ws="w1" runId="r1" onClose={() => undefined} />);
    await userEvent.click(await screen.findByRole("button", { name: /cancel scan/i }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText(/scan cancelled/i)).toBeNull();
  });
  it("NEW-A-9: a finished scan has no cancel button", async () => {
    t.getRun.mockResolvedValue(ok(run({ status: "completed", pct: 100 })));
    wrap(<RunStatus ws="w1" runId="r1" onClose={() => undefined} />);
    await screen.findByText(/complete/i);
    expect(screen.queryByRole("button", { name: /cancel scan/i })).toBeNull();
  });
});

describe("NEW-A-9: the demo backend keeps undo and cancel in step with the API shapes", () => {
  const B = "http://demo.nominara.internal";
  async function session() {
    const r = await demoFetch(new Request(`${B}/v1/auth/otp/verify`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: DEMO_EMAIL, code: "12345678" }) }));
    return r.headers.get("set-cookie")!.split(";")[0]!;
  }
  async function call(cookie: string, method: string, path: string, headers: Record<string, string> = {}) {
    const res = await demoFetch(new Request(`${B}${path}`, { method, headers: { cookie, "content-type": "application/json", ...headers }, body: method === "POST" ? "{}" : undefined }));
    return { res, json: await res.json() };
  }
  async function start(cookie: string) {
    const { json: list } = await call(cookie, "GET", "/v1/projects");
    const p = list.data[0];
    const { json: e } = await call(cookie, "POST", `/v1/projects/${p.id}/runs/estimate`);
    const { json } = await call(cookie, "POST", `/v1/projects/${p.id}/runs`, { "idempotency-key": crypto.randomUUID(), "x-nominara-confirmed-credits": String(e.data.credits) });
    return json.data.run_id as string;
  }
  it("NEW-A-9: cancel returns the run with status canceled", async () => {
    const c = await session();
    const id = await start(c);
    const { res, json } = await call(c, "POST", `/v1/runs/${id}/cancel`);
    expect(res.status).toBe(200);
    expect(json.data.status).toBe("canceled");
    expect((await call(c, "POST", `/v1/runs/${id}/cancel`)).res.status).toBe(409);
  });
  it("NEW-A-9 AC2/AC4: a seeded deep scan above the threshold refuses undo with a 200 {run, credits_refunded:0, refusal}, then cancel still works", async () => {
    const c = await session();
    const id = await start(c);
    const refused = await call(c, "POST", `/v1/runs/${id}/undo`);
    expect(refused.res.status).toBe(200);
    expect(Object.keys(refused.json.data).sort()).toEqual(["credits_refunded", "refusal", "run"]);
    expect(refused.json.data.refusal).toBe("action_was_confirmed");
    expect(refused.json.data.credits_refunded).toBe(0);
    expect(refused.json.data.run.status).not.toBe("canceled");
    expect((await call(c, "POST", `/v1/runs/${id}/cancel`)).json.data.status).toBe("canceled");
  });
});
