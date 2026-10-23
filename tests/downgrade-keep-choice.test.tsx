import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KEEP_VIEW, P, Q } from "./helpers/downgrade-keep";
import { fail, ok } from "./helpers/plan-change";

/**
 * STORY-077 D2 (client): the customer chooses which projects and prompts to keep before a downgrade's cut-over. The hazards:
 *   * the dialog starts empty instead of from what the cut-over would keep (the default) or the recorded choice;
 *   * a choice over the target's limits can be sent (the server refuses it; the customer should never get that far);
 *   * a prompt is sent for a project that is not kept (it would pause with its project);
 *   * what is sent is not exactly what is ticked;
 *   * the project allowance is not `limits.projects_keepable`, so a choice the server refuses can be ticked; and (owner
 *     decision 2026-10-23, replacing review round 1's "held slots") the dialog still tells the customer that archived or
 *     paused projects hold slots, which they no longer do;
 *   * the intro promises that everything unticked is paused, though room left is filled with the most recently active;
 *   * no keepable project leaves an empty box with no explanation; a save answered 409 plan_change_not_pending leaves
 *     the pending-downgrade banner on screen.
 */
vi.mock("@/lib/api/settings", () => ({ getDowngradeKeep: vi.fn(), setDowngradeKeep: vi.fn() }));
vi.mock("@/components/shell/useShell", () => ({ useShell: () => ({ ws: "w1" }) }));
import * as settings from "@/lib/api/settings";
import { DowngradeKeepChoice } from "@/components/settings/DowngradeKeepChoice";

const s = vi.mocked(settings);
const onOpenChange = vi.fn();
const wrap = (qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) =>
  render(
    <QueryClientProvider client={qc}>
      <DowngradeKeepChoice open onOpenChange={onOpenChange} timeZone="UTC" />
    </QueryClientProvider>,
  );
const box = (name: string | RegExp) => screen.getByRole("checkbox", { name }) as HTMLInputElement;

beforeEach(() => {
  vi.resetAllMocks();
  s.getDowngradeKeep.mockResolvedValue(ok(KEEP_VIEW) as never);
});
afterEach(() => cleanup());

describe("STORY-077 D2 · choose what to keep", () => {
  it("starts from the default (the most recently active), says it is the default, and shows the target's limits", async () => {
    wrap();
    await screen.findByRole("checkbox", { name: "Alpha" });
    expect(box("Alpha").checked).toBe(true);
    expect(box("Bravo").checked).toBe(false);
    expect(box("best crm for startups").checked).toBe(true);
    expect(box("crm pricing").checked).toBe(true);
    expect(box("crm alternatives").checked).toBe(false);
    expect(screen.getByText(/1 of 1 project/)).toBeTruthy();
    expect(screen.getByText(/2 of 2 prompts/)).toBeTruthy();
    expect(screen.getByText(/showing the default.*most recently active/i), "the default note (the intro names the rule too)").toBeTruthy();
  });

  it("starts from the recorded choice when there is one", async () => {
    s.getDowngradeKeep.mockResolvedValue(ok({ ...KEEP_VIEW, choice: { project_ids: [P.b], prompt_ids: [Q.b1], chosen_at: "2026-10-21T00:00:00.000Z" } }) as never);
    wrap();
    await screen.findByRole("checkbox", { name: "Bravo" });
    expect(box("Bravo").checked).toBe(true);
    expect(box("Alpha").checked).toBe(false);
    expect(box("help desk tools").checked).toBe(true);
  });

  it("at a limit, nothing more can be ticked: a second project, a third prompt in a project, or a prompt past the workspace total", async () => {
    wrap();
    await screen.findByRole("checkbox", { name: "Alpha" });
    expect(box("Bravo").disabled, "1 project allowed, 1 ticked").toBe(true);
    expect(box("crm alternatives").disabled, "2 prompts per project, 2 ticked").toBe(true);
  });

  it("at the workspace total, a prompt in a kept project with room in it cannot be ticked", async () => {
    // 2 projects, 2 per project, 2 in all: Alpha keeps one prompt, Bravo one. Alpha has room for a second, the workspace has none.
    s.getDowngradeKeep.mockResolvedValue(
      ok({ ...KEEP_VIEW, limits: { projects: 2, projects_keepable: 2, prompts_total: 2, prompts_per_project: 2 }, choice: { project_ids: [P.a, P.b], prompt_ids: [Q.a1, Q.b1], chosen_at: "2026-10-21T00:00:00.000Z" } }) as never,
    );
    wrap();
    await screen.findByRole("checkbox", { name: "Alpha" });
    expect(box("crm pricing").disabled, "1 of 2 in Alpha, but 2 of 2 in all").toBe(true);
    await userEvent.click(box("help desk tools"));
    expect(box("crm pricing").disabled, "room again once one is unticked").toBe(false);
  });

  it("OWNER 2026-10-23 · archived and paused projects use no slot: the allowance is the plan's whole project limit, no slot is said to be held, and the dialog says resuming one needs room", async () => {
    // Replaces review round 1 (the limit less the slots archived and person-paused projects held, and a "held by" note).
    s.getDowngradeKeep.mockResolvedValue(ok({ ...KEEP_VIEW, limits: { projects: 2, projects_keepable: 2, prompts_total: 2, prompts_per_project: 2 } }) as never);
    wrap();
    await screen.findByRole("checkbox", { name: "Alpha" });
    expect(box("Bravo").disabled, "2 project slots, Alpha ticked: Bravo still fits").toBe(false);
    expect(screen.getByText(/1 of 2 projects/)).toBeTruthy();
    expect(screen.queryByText(/held by archived or paused projects/i), "no slot is held").toBeNull();
    expect(screen.getByText(/archived and paused projects don’t use a project slot/i)).toBeTruthy();
    expect(screen.getByText(/resuming one later needs a free slot/i)).toBeTruthy();
  });

  it("review round 1 · the intro says room left by a smaller choice is filled with the most recently active", async () => {
    wrap();
    await screen.findByRole("checkbox", { name: "Alpha" });
    expect(screen.getByText(/unless the new plan still has room, which is filled with your most recently active/i)).toBeTruthy();
  });

  it("review round 1 · with nothing that can be kept, the dialog says so instead of an empty list", async () => {
    s.getDowngradeKeep.mockResolvedValue(ok({ ...KEEP_VIEW, projects: [], default: { project_ids: [], prompt_ids: [] } }) as never);
    wrap();
    expect(await screen.findByText(/no projects are tracking that could be kept/i)).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("review round 1 · a save answered 409 plan_change_not_pending refreshes the subscription, so the pending-downgrade banner goes", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    s.setDowngradeKeep.mockResolvedValue(fail(409, "conflict", { reason: "plan_change_not_pending" }) as never);
    wrap(qc);
    await screen.findByRole("checkbox", { name: "Alpha" });
    await userEvent.click(screen.getByRole("button", { name: /save/i }));
    expect(await screen.findByText(/no downgrade is scheduled/i)).toBeTruthy();
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["ws", "w1", "subscription"] }));
  });

  it("unticking a project unticks its prompts: they would pause with it", async () => {
    wrap();
    await userEvent.click(await screen.findByRole("checkbox", { name: "Alpha" }));
    expect(box("best crm for startups").checked).toBe(false);
    expect(box("best crm for startups").disabled).toBe(true);
    // Room again for another project, and its prompts.
    await userEvent.click(box("Bravo"));
    await userEvent.click(box("help desk tools"));
    await userEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(s.setDowngradeKeep).toHaveBeenCalledWith({ project_ids: [P.b], prompt_ids: [Q.b1] }));
  });

  it("Save sends exactly what is ticked, in the listed order; a project paused by an earlier downgrade can be kept", async () => {
    s.getDowngradeKeep.mockResolvedValue(ok({ ...KEEP_VIEW, limits: { projects: 2, projects_keepable: 2, prompts_total: 3, prompts_per_project: 2 } }) as never);
    s.setDowngradeKeep.mockResolvedValue(ok({ ...KEEP_VIEW, choice: { project_ids: [P.a, P.c], prompt_ids: [Q.a1, Q.a2, Q.c1], chosen_at: "2026-10-22T00:00:00.000Z" } }) as never);
    wrap();
    await userEvent.click(await screen.findByRole("checkbox", { name: "Charlie" }));
    await userEvent.click(box("ticketing"));
    await userEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(s.setDowngradeKeep).toHaveBeenCalledWith({ project_ids: [P.a, P.c], prompt_ids: [Q.a1, Q.a2, Q.c1] }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it("Reset to default puts the default back", async () => {
    wrap();
    await userEvent.click(await screen.findByRole("checkbox", { name: "crm pricing" }));
    expect(box("crm pricing").checked).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: /reset to default/i }));
    expect(box("crm pricing").checked).toBe(true);
  });

  it("a downgrade no longer pending (409 plan_change_not_pending) says so instead of a form", async () => {
    s.getDowngradeKeep.mockResolvedValue(fail(409, "conflict", { reason: "plan_change_not_pending" }) as never);
    wrap();
    expect(await screen.findByText(/no downgrade is scheduled/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /save/i })).toBeNull();
  });

  // Review round 2 · the limits fell after the choice was saved (an add-on removed, a project archived): the dialog opens
  // on the saved choice, which no longer fits. It must say which limit is broken and not offer a Save the server refuses.
  const saved = (project_ids: string[], prompt_ids: string[]) => ({ project_ids, prompt_ids, chosen_at: "2026-10-21T00:00:00.000Z" });
  const saveButton = () => screen.getByRole("button", { name: /save/i }) as HTMLButtonElement;

  it("review round 2 · a saved choice over limits.projects_keepable names the project limit and disables Save until it fits", async () => {
    s.getDowngradeKeep.mockResolvedValue(ok({ ...KEEP_VIEW, choice: saved([P.a, P.b], [Q.a1]) }) as never);
    wrap();
    await screen.findByRole("checkbox", { name: "Alpha" });
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText(/2 projects are ticked.*keeps 1/i)).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
    await userEvent.click(box("Bravo"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(saveButton().disabled).toBe(false);
  });

  it("review round 2 · a saved choice over prompts_per_project names the project and the per-project limit, and disables Save", async () => {
    s.getDowngradeKeep.mockResolvedValue(ok({ ...KEEP_VIEW, limits: { ...KEEP_VIEW.limits, prompts_total: 5 }, choice: saved([P.a], [Q.a1, Q.a2, Q.a3]) }) as never);
    wrap();
    await screen.findByRole("checkbox", { name: "Alpha" });
    expect(within(screen.getByRole("alert")).getByText(/Alpha has 3 prompts ticked.*keeps 2 per project/i)).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
    s.setDowngradeKeep.mockResolvedValue(ok(KEEP_VIEW) as never);
    await userEvent.click(saveButton());
    expect(s.setDowngradeKeep, "an over-limit choice is never sent").not.toHaveBeenCalled();
  });

  it("review round 2 · a saved choice over prompts_total names the workspace total and disables Save", async () => {
    s.getDowngradeKeep.mockResolvedValue(ok({ ...KEEP_VIEW, limits: { ...KEEP_VIEW.limits, prompts_total: 1 }, choice: saved([P.a], [Q.a1, Q.a2]) }) as never);
    wrap();
    await screen.findByRole("checkbox", { name: "Alpha" });
    expect(within(screen.getByRole("alert")).getByText(/2 prompts are ticked.*keeps 1 in all/i)).toBeTruthy();
    expect(saveButton().disabled).toBe(true);
  });

  it("a refused save shows a plain sentence and keeps the dialog open", async () => {
    s.setDowngradeKeep.mockResolvedValue(fail(400, "validation_failed", { issues: [{ path: ["project_ids"], message: "the target plan keeps at most 1 projects" }] }) as never);
    wrap();
    await screen.findByRole("checkbox", { name: "Alpha" });
    await userEvent.click(screen.getByRole("button", { name: /save/i }));
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(/doesn.t fit/i)).toBeTruthy();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });
});
