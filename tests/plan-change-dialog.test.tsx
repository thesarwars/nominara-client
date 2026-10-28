import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Tier } from "@/lib/plans/snapshot";
import { DOWNGRADE, fail, ok, PROJECT_EXCESS, PROMPT_EXCESS, QUOTE, SEAT_EXCESS, UPGRADE } from "./helpers/plan-change";

vi.mock("@/lib/api/settings", () => ({ previewPlanChange: vi.fn(), changePlan: vi.fn() }));
vi.mock("@/lib/api/projects", () => ({ listProjects: vi.fn() }));
// STORY-077 review round 3: the Paused list reads project names from the shell's own projects query (useShell), never a
// second query on the same cache key with a different fetcher.
const shell = vi.hoisted(() => ({ projects: { data: undefined as unknown, isPending: true, isError: false } }));
vi.mock("@/components/shell/useShell", () => ({ useShell: () => shell }));
import * as settings from "@/lib/api/settings";
import * as projectsApi from "@/lib/api/projects";
import { PlanChangeDialog } from "@/components/settings/PlanChangeDialog";
import { RETENTION_COPY } from "@/lib/copy/metrics";

const s = vi.mocked(settings);
const onOpenChange = vi.fn();
const onRequested = vi.fn();
const onOpenPortal = vi.fn();
const PENDING = { status: "pending", direction: "upgrade", target_plan_key: "business", effective: "immediate", effective_at: null };

function Harness({ target = "business" as Tier, cancellable = false }: { target?: Tier; cancellable?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open it</button>
      <PlanChangeDialog ws="w1" open={open} target={target} current="growth" timeZone="UTC" onOpenChange={(o) => { onOpenChange(o); setOpen(o); }} onRequested={onRequested} onOpenPortal={onOpenPortal} cancellable={cancellable} />
    </>
  );
}
const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>{ui}</QueryClientProvider>);
async function openDialog(target: Tier = "business", cancellable = false) {
  wrap(<Harness target={target} cancellable={cancellable} />);
  await userEvent.click(screen.getByRole("button", { name: "Open it" }));
  return screen.findByRole("dialog");
}

beforeEach(() => {
  vi.resetAllMocks();
  onOpenChange.mockClear();
  shell.projects = { data: undefined, isPending: true, isError: false };
});
afterEach(cleanup);

describe("STORY-184 dialog: states", () => {
  it("STORY-184 AC1: opening POSTs the preview once and shows a loading status with no confirm while it is out", async () => {
    let release: (v: unknown) => void = () => undefined;
    s.previewPlanChange.mockReturnValue(new Promise((r) => (release = r)) as never);
    const dialog = await openDialog();
    expect(within(dialog).getByRole("status").textContent).toMatch(/price from billing/i);
    expect(within(dialog).queryByRole("button", { name: /pay|schedule/i })).toBeNull();
    expect(s.previewPlanChange).toHaveBeenCalledTimes(1);
    expect(s.previewPlanChange).toHaveBeenCalledWith("business");
    release(ok(UPGRADE));
    await within(dialog).findByRole("button", { name: /pay/i });
    expect(s.previewPlanChange).toHaveBeenCalledTimes(1);
  });

  it("STORY-184 AC1: an upgrade shows Stripe's amount string as 'charged now to your card on file', a labelled credit estimate, and a confirm that echoes the quote", async () => {
    s.previewPlanChange.mockResolvedValue(ok(UPGRADE) as never);
    s.changePlan.mockResolvedValue(ok(PENDING) as never);
    const dialog = await openDialog();
    expect(await within(dialog).findByText(/charged now to your card on file/i)).toBeTruthy();
    expect(dialog.textContent).toContain("$81.25");
    expect(dialog.textContent).toMatch(/about 1,234 credits/i);
    expect(dialog.textContent).toMatch(/estimate/i);
    await userEvent.click(within(dialog).getByRole("button", { name: /pay \$81\.25 now/i }));
    await waitFor(() => expect(s.changePlan).toHaveBeenCalledTimes(1));
    expect(s.changePlan).toHaveBeenCalledWith("business", QUOTE, expect.stringMatching(/^plan-change-/));
    expect(await within(dialog).findByText("Change requested. It applies once billing confirms it.")).toBeTruthy();
    expect(onRequested).toHaveBeenCalledWith(expect.objectContaining({ direction: "upgrade", target_plan_key: "business" }));
  });

  it("STORY-184 AC16: the idempotency key is minted once per opened confirmation and reused on retry; a re-preview mints a new one", async () => {
    s.previewPlanChange.mockResolvedValue(ok(UPGRADE) as never);
    s.changePlan.mockResolvedValueOnce(fail(503, "degraded", undefined, "down") as never).mockResolvedValueOnce(fail(503, "degraded", undefined, "down") as never).mockResolvedValueOnce(ok(PENDING) as never);
    const dialog = await openDialog();
    await userEvent.click(await within(dialog).findByRole("button", { name: /pay/i }));
    await userEvent.click(await within(dialog).findByRole("button", { name: /try again/i }));
    await userEvent.click(await within(dialog).findByRole("button", { name: /try again/i }));
    await waitFor(() => expect(s.changePlan).toHaveBeenCalledTimes(3));
    const keys = s.changePlan.mock.calls.map((c) => c[2]);
    expect(new Set(keys).size).toBe(1);
    // A fresh opening is a fresh confirmation.
    await userEvent.click(within(dialog).getByRole("button", { name: "Done" }));
    await userEvent.click(screen.getByRole("button", { name: "Open it" }));
    s.changePlan.mockResolvedValue(ok(PENDING) as never);
    const again = await screen.findByRole("dialog");
    await userEvent.click(await within(again).findByRole("button", { name: /pay/i }));
    await waitFor(() => expect(s.changePlan).toHaveBeenCalledTimes(4));
    expect(s.changePlan.mock.calls[3]![2]).not.toBe(keys[0]);
  });

  it("STORY-184 AC5: quote_changed offers a re-preview, and the next confirmation carries the new quote under a new key", async () => {
    const fresh = { ...UPGRADE, amount_due_now: "82.00", quote: { ...QUOTE, proration_date: QUOTE.proration_date + 60, amount_due_now: "82.00" } };
    s.previewPlanChange.mockResolvedValueOnce(ok(UPGRADE) as never).mockResolvedValueOnce(ok(fresh) as never);
    s.changePlan.mockResolvedValueOnce(fail(409, "conflict", { reason: "quote_changed" }) as never).mockResolvedValueOnce(ok(PENDING) as never);
    const dialog = await openDialog();
    await userEvent.click(await within(dialog).findByRole("button", { name: /pay \$81\.25/i }));
    expect(await within(dialog).findByText(/price changed/i)).toBeTruthy();
    expect(dialog.textContent).toMatch(/nothing was charged/i);
    await userEvent.click(within(dialog).getByRole("button", { name: /new price/i }));
    await userEvent.click(await within(dialog).findByRole("button", { name: /pay \$82\.00/i }));
    await waitFor(() => expect(s.changePlan).toHaveBeenCalledTimes(2));
    expect(s.changePlan.mock.calls[1]![1]).toEqual(fresh.quote);
    expect(s.changePlan.mock.calls[1]![2]).not.toBe(s.changePlan.mock.calls[0]![2]);
  });

  it("STORY-184 AC2: a downgrade within limits shows the effective date, what is lost, and that purchased credits are never clawed back; it sends no quote", async () => {
    s.previewPlanChange.mockResolvedValue(ok({ ...DOWNGRADE, exceeds: [{ kind: "feature_lost", key: "exports.csv" }, { kind: "addon_dropped", addon: "extra_seat", quantity: 2 }, { kind: "retention_shortened", key: "retention.raw_captures_days", from_days: 180, to_days: 90 }] }) as never);
    s.changePlan.mockResolvedValue(ok({ ...PENDING, direction: "downgrade", target_plan_key: "starter", effective: "period_end" }) as never);
    const dialog = await openDialog("starter");
    expect(await within(dialog).findByText(/Nov 1, 2026/)).toBeTruthy();
    expect(dialog.textContent).toMatch(/purchased credits are never clawed back/i);
    expect(dialog.textContent).toMatch(/2 × extra seat/i);
    expect(dialog.textContent).toMatch(/180 days.*90 days/);
    // The hazard: a downgrade charges nothing, so no amount and no card are shown. (The RED pattern /charged now/ also matched the
    // true sentence "Nothing is charged now"; it is tightened to the hazard, not loosened.)
    expect(dialog.textContent).not.toMatch(/\$\s?\d/);
    expect(dialog.textContent).not.toMatch(/card on file/i);
    expect(dialog.textContent).not.toMatch(/\bpay\b/i);
    await userEvent.click(within(dialog).getByRole("button", { name: /schedule downgrade to starter/i }));
    await waitFor(() => expect(s.changePlan).toHaveBeenCalledWith("starter", null, expect.any(String)));
  });

  it("STORY-184 AC9 / STORY-077: a must_reduce excess (seats) lists the exact excess and REPLACES confirm with 'reduce usage first'; the paused projects are still named", async () => {
    s.previewPlanChange.mockResolvedValue(ok({ ...DOWNGRADE, blocked_by: "exceeds_limits", exceeds: [PROJECT_EXCESS, SEAT_EXCESS] }) as never);
    const dialog = await openDialog("starter");
    await within(dialog).findByText(/reduce your usage/i);
    expect(dialog.textContent).toMatch(/seats.*5 in use.*limit is 3.*2 over/i);
    expect(dialog.textContent).toMatch(/Newest project.*Middle project/);
    expect(within(dialog).queryByRole("button", { name: /schedule downgrade/i })).toBeNull();
    expect(s.changePlan).not.toHaveBeenCalled();
  });

  it("STORY-184 AC9: a must_reduce excess present but blocked_by null is still blocked (the list wins)", async () => {
    s.previewPlanChange.mockResolvedValue(ok({ ...DOWNGRADE, blocked_by: null, exceeds: [SEAT_EXCESS] }) as never);
    const dialog = await openDialog("starter");
    await within(dialog).findByText(/reduce your usage/i);
    expect(within(dialog).queryByRole("button", { name: /schedule downgrade/i })).toBeNull();
  });

  it("STORY-077 scenario 1: projects and prompts over the target are ACCEPTED; the confirmation names them as paused at the period end, never deleted, and confirm schedules the downgrade", async () => {
    s.previewPlanChange.mockResolvedValue(ok({ ...DOWNGRADE, blocked_by: null, exceeds: [PROJECT_EXCESS, PROMPT_EXCESS] }) as never);
    s.changePlan.mockResolvedValue(ok({ ...PENDING, direction: "downgrade", target_plan_key: "starter", effective: "period_end" }) as never);
    const dialog = await openDialog("starter");
    const paused = await within(dialog).findByRole("region", { name: /paused at the end of the period/i });
    expect(paused.textContent).toMatch(/projects.*3 in use.*limit is 1.*2 over/i);
    expect(paused.textContent).toMatch(/Newest project.*Middle project/);
    expect(paused.textContent).toMatch(/prompts.*35 in use.*limit is 30.*5 over/i);
    expect(paused.textContent).toMatch(/never deleted/i);
    expect(paused.textContent).toMatch(/resume automatically/i);
    expect(dialog.textContent).not.toMatch(/reduce your usage/i);
    await userEvent.click(within(dialog).getByRole("button", { name: /schedule downgrade to starter/i }));
    await waitFor(() => expect(s.changePlan).toHaveBeenCalledWith("starter", null, expect.any(String)));
  });

  it("STORY-077 AC1 ('which projects, how many prompts'): a per-project prompts row in the Paused list names its project", async () => {
    shell.projects = { data: [{ id: PROMPT_EXCESS.project_id, name: "Docs site" }], isPending: false, isError: false };
    s.previewPlanChange.mockResolvedValue(ok({ ...DOWNGRADE, blocked_by: null, exceeds: [PROMPT_EXCESS] }) as never);
    const dialog = await openDialog("starter");
    const paused = await within(dialog).findByRole("region", { name: /paused at the end of the period/i });
    await waitFor(() => expect(paused.textContent).toMatch(/Docs site/));
    expect(paused.textContent).toMatch(/prompts.*35 in use.*limit is 30.*5 over/i);
    expect(projectsApi.listProjects, "no second fetcher on qk.projects: the shell's query is the one").not.toHaveBeenCalled();
  });

  it("STORY-077 AC1 (review round 1): while the project name is loading, or its lookup failed, the per-project row still says it is ONE project's prompts", async () => {
    for (const lookup of [{ data: undefined, isPending: true, isError: false }, { data: undefined, isPending: false, isError: true }]) {
      cleanup();
      shell.projects = lookup;
      s.previewPlanChange.mockResolvedValue(ok({ ...DOWNGRADE, blocked_by: null, exceeds: [PROMPT_EXCESS] }) as never);
      const dialog = await openDialog("starter");
      const paused = await within(dialog).findByRole("region", { name: /paused at the end of the period/i });
      await waitFor(() => expect(paused.textContent).toMatch(/In one project\./));
      expect(paused.textContent).toMatch(/prompts.*35 in use.*limit is 30.*5 over/i);
    }
  });

  // STORY-077 review round 3 (major): the slot figures ("35 in use, 5 over") are the guard's, and a project the cut-over
  // pauses takes all its prompts with it, so they can say FEWER than the cut-over pauses. The server now sends the exact
  // counts (`paused`, `items[].prompts`): each is shown, and the total is said only when every figure came back.
  it("STORY-077 review round 3: a paused project is named with the prompts that pause WITH it, each prompt row says how many it pauses, and the total is exact", async () => {
    shell.projects = { data: [{ id: PROMPT_EXCESS.project_id, name: "Docs site" }], isPending: false, isError: false };
    const projects = { ...PROJECT_EXCESS, paused: 2, items: [{ ...PROJECT_EXCESS.items[0]!, prompts: 20 }, { ...PROJECT_EXCESS.items[1]!, prompts: 0 }] };
    const total = { kind: "structural", key: "prompts.max_total", limit: 30, current: 40, excess: 10, effect: "paused_at_period_end", paused: 0 };
    const perProject = { ...PROMPT_EXCESS, paused: 5 };
    s.previewPlanChange.mockResolvedValue(ok({ ...DOWNGRADE, blocked_by: null, exceeds: [projects, total, perProject] }) as never);
    const dialog = await openDialog("starter");
    const paused = await within(dialog).findByRole("region", { name: /paused at the end of the period/i });
    expect(paused.textContent).toMatch(/Newest project \(and its 20 prompts\)/);
    expect(paused.textContent).not.toMatch(/Middle project \(and its 0 prompts\)/);
    expect(paused.textContent).toMatch(/No more prompts are paused for this limit/);
    await waitFor(() => expect(paused.textContent).toMatch(/Docs site: 5 prompts are paused/));
    expect(paused.textContent).toMatch(/In all, 25 prompts are paused/);
    expect(paused.textContent).toMatch(/A paused project's prompts pause with it/);
  });

  it("STORY-077 review round 3: absence is not zero — with no exact counts (an older server) no paused count and no total is invented", async () => {
    s.previewPlanChange.mockResolvedValue(ok({ ...DOWNGRADE, blocked_by: null, exceeds: [PROJECT_EXCESS, PROMPT_EXCESS] }) as never);
    const dialog = await openDialog("starter");
    const paused = await within(dialog).findByRole("region", { name: /paused at the end of the period/i });
    expect(paused.textContent).toMatch(/Newest project.*Middle project/);
    expect(paused.textContent).not.toMatch(/In all,|prompts are paused\.|No more prompts|and its 0/);
  });

  // Round-3 review (minor): the server names at most 100 paused projects (MAX_NAMED_PROJECTS, the contract's .max(100)),
  // but `paused` is the full count. Summing a CUT list states a wrong total as exact; so does a projects entry with no list.
  it("STORY-077 review round 4: when the paused project list is cut short (paused > items), or absent, no total is said", async () => {
    const total = { kind: "structural", key: "prompts.max_total", limit: 30, current: 40, excess: 10, effect: "paused_at_period_end", paused: 0 };
    const cut = { ...PROJECT_EXCESS, paused: 3, items: [{ ...PROJECT_EXCESS.items[0]!, prompts: 20 }, { ...PROJECT_EXCESS.items[1]!, prompts: 4 }] };
    const { items: _none, ...unlisted } = { ...PROJECT_EXCESS, paused: 2 };
    for (const projects of [cut, unlisted]) {
      cleanup();
      s.previewPlanChange.mockResolvedValue(ok({ ...DOWNGRADE, blocked_by: null, exceeds: [projects, total] }) as never);
      const dialog = await openDialog("starter");
      const paused = await within(dialog).findByRole("region", { name: /paused at the end of the period/i });
      expect(paused.textContent).toMatch(/No more prompts are paused for this limit/);
      expect(paused.textContent, "a total over a cut list would undercount").not.toMatch(/In all,/);
    }
  });

  it("STORY-077 hazard: a structural entry with no effect (an older server) fails closed — it blocks, it is never offered as a pause", async () => {
    const { effect: _dropped, ...noEffect } = PROJECT_EXCESS;
    s.previewPlanChange.mockResolvedValue(ok({ ...DOWNGRADE, blocked_by: null, exceeds: [noEffect] }) as never);
    const dialog = await openDialog("starter");
    await within(dialog).findByText(/reduce your usage/i);
    expect(within(dialog).queryByRole("button", { name: /schedule downgrade/i })).toBeNull();
  });

  it("STORY-184 AC2 partial: when the excess counts are unavailable, confirm is disabled and no 0 is shown", async () => {
    for (const bad of [{ ...DOWNGRADE, blocked_by: "exceeds_limits", exceeds: [] }, { ...DOWNGRADE, exceeds: undefined }]) {
      cleanup();
      s.previewPlanChange.mockResolvedValue(ok(bad) as never);
      const dialog = await openDialog("starter");
      await within(dialog).findByText(/couldn.t load the usage figures/i);
      const confirm = within(dialog).queryByRole("button", { name: /schedule downgrade/i });
      expect(confirm === null || (confirm as HTMLButtonElement).disabled).toBe(true);
      expect(dialog.textContent).not.toMatch(/\b0 (projects|seats|prompts|over)/i);
      expect(s.changePlan).not.toHaveBeenCalled();
    }
  });

  it("STORY-184 AC4 partial: an upgrade preview without a quote cannot be confirmed", async () => {
    s.previewPlanChange.mockResolvedValue(ok({ ...UPGRADE, quote: null }) as never);
    const dialog = await openDialog();
    await within(dialog).findByText(/couldn.t get a price/i);
    expect(within(dialog).queryByRole("button", { name: /pay/i })).toBeNull();
  });
});

describe("STORY-184 dialog: refusals map to plain copy", () => {
  const cases: [string, number, string, Record<string, unknown>, RegExp, boolean][] = [
    ["subscription_past_due", 409, "conflict", { reason: "subscription_past_due" }, /update your payment method first/i, true],
    ["cancellation_pending", 409, "conflict", { reason: "cancellation_pending" }, /set to cancel/i, true],
    ["plan_change_pending", 409, "conflict", { reason: "plan_change_pending" }, /being confirmed by billing.*contact support/i, false],
    ["change_scheduled", 409, "conflict", { reason: "change_scheduled" }, /billing change is already scheduled/i, false],
    ["payment_failed", 422, "precondition_unmet", { reason: "payment_failed" }, /declined or needs verification/i, true],
    ["cancel_in_portal", 422, "precondition_unmet", { reason: "cancel_in_portal" }, /cancel at period end in the billing portal/i, true],
  ];
  it.each(cases)("STORY-184 AC12: %s on the preview", async (_r, status, code, details, text, portal) => {
    s.previewPlanChange.mockResolvedValue(fail(status, code, details) as never);
    const dialog = await openDialog();
    expect((await within(dialog).findByRole("alert")).textContent).toMatch(text);
    expect(within(dialog).queryByRole("button", { name: /open billing portal/i }) !== null).toBe(portal);
  });

  it("STORY-184 AC12: plan_change_pending says 'cancel it first' only when a scheduled downgrade is known to be pending", async () => {
    s.previewPlanChange.mockResolvedValue(fail(409, "conflict", { reason: "plan_change_pending" }) as never);
    const dialog = await openDialog("business", true);
    const alert = await within(dialog).findByRole("alert");
    expect(alert.textContent).toMatch(/cancel it first/i);
    expect(alert.textContent).not.toMatch(/contact support/i);
  });

  it("STORY-184 AC12: past-due's portal button opens the portal", async () => {
    s.previewPlanChange.mockResolvedValue(fail(409, "conflict", { reason: "subscription_past_due" }) as never);
    const dialog = await openDialog();
    await userEvent.click(await within(dialog).findByRole("button", { name: /open billing portal/i }));
    expect(onOpenPortal).toHaveBeenCalledTimes(1);
  });

  it("STORY-184 AC16: 429 says too many changes, try again later (on the change as well as the preview)", async () => {
    s.previewPlanChange.mockResolvedValue(ok(UPGRADE) as never);
    s.changePlan.mockResolvedValue(fail(429, "rate_limited") as never);
    const dialog = await openDialog();
    await userEvent.click(await within(dialog).findByRole("button", { name: /pay/i }));
    expect((await within(dialog).findByRole("alert")).textContent).toMatch(/too many plan changes.*try again later/i);
  });

  it("STORY-184 AC9: downgrade_exceeds_limits from the change call (usage rose since the preview) shows the exact excess list", async () => {
    s.previewPlanChange.mockResolvedValue(ok(DOWNGRADE) as never);
    s.changePlan.mockResolvedValue(fail(409, "conflict", { reason: "downgrade_exceeds_limits", excess: [SEAT_EXCESS] }) as never);
    const dialog = await openDialog("starter");
    await userEvent.click(await within(dialog).findByRole("button", { name: /schedule downgrade/i }));
    await within(dialog).findByText(/reduce your usage/i);
    expect(dialog.textContent).toMatch(/seats.*5 in use.*limit is 3/i);
    expect(within(dialog).queryByRole("button", { name: /schedule downgrade/i })).toBeNull();
  });

  it("an unmapped failure shows the server's message with a retry, never a bare 'something went wrong'", async () => {
    s.previewPlanChange.mockResolvedValue(fail(500, "internal_error", undefined, "billing is down") as never);
    const dialog = await openDialog();
    expect((await within(dialog).findByRole("alert")).textContent).toMatch(/billing is down/);
    expect(within(dialog).getByRole("button", { name: /try again/i })).toBeTruthy();
  });
});

describe("STORY-184 dialog: while a change is in flight", () => {
  it("STORY-184 AC4: Cancel is disabled and Esc does not close, so a charge's outcome is never lost; the refusal then shows", async () => {
    s.previewPlanChange.mockResolvedValue(ok(UPGRADE) as never);
    let settle: (v: unknown) => void = () => undefined;
    s.changePlan.mockReturnValue(new Promise((r) => (settle = r)) as never);
    const dialog = await openDialog();
    await userEvent.click(await within(dialog).findByRole("button", { name: /pay/i }));
    await waitFor(() => expect((within(dialog).getByRole("button", { name: "Cancel" }) as HTMLButtonElement).disabled).toBe(true));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeNull();
    settle(fail(422, "precondition_unmet", { reason: "payment_failed" }));
    expect((await within(dialog).findByRole("alert")).textContent).toMatch(/declined or needs verification/i);
    expect((within(dialog).getByRole("button", { name: "Cancel" }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("STORY-184 dialog: keyboard", () => {
  it("STORY-184 NFR-UI-10: initial focus is on Cancel, Esc closes, Tab stays inside, focus returns to the trigger", async () => {
    s.previewPlanChange.mockResolvedValue(ok(UPGRADE) as never);
    const dialog = await openDialog();
    await within(dialog).findByRole("button", { name: /pay/i });
    expect(document.activeElement).toBe(within(dialog).getByRole("button", { name: "Cancel" }));
    for (let i = 0; i < 6; i++) {
      await userEvent.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(onOpenChange).toHaveBeenCalledWith(false);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open it" })));
  });
});

describe("STORY-077 slice B: retention deferral in the downgrade confirmation", () => {
  it("STORY-077 B: a downgrade that shortens retention states the 15-day deferral once, next to the retention row", async () => {
    s.previewPlanChange.mockResolvedValue(ok({ ...DOWNGRADE, exceeds: [{ kind: "retention_shortened", key: "retention.raw_captures_days", from_days: 180, to_days: 90 }] }) as never);
    const dialog = await openDialog("starter");
    await within(dialog).findByText(/180 days.*90 days/);
    expect(dialog.textContent).toContain(RETENTION_COPY.behaviour);
    expect(dialog.textContent!.split(RETENTION_COPY.behaviour).length).toBe(2);
    expect(dialog.textContent).not.toMatch(/export|14 days/i);
  });

  it("STORY-077 B: a downgrade that shortens nothing says nothing about retention purges", async () => {
    s.previewPlanChange.mockResolvedValue(ok({ ...DOWNGRADE, exceeds: [{ kind: "feature_lost", key: "exports.csv" }] }) as never);
    const dialog = await openDialog("starter");
    await within(dialog).findByText(/no longer included/i);
    expect(dialog.textContent).not.toContain(RETENTION_COPY.behaviour);
  });
});
