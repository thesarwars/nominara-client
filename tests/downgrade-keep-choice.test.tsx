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
 *   * what is sent is not exactly what is ticked.
 */
vi.mock("@/lib/api/settings", () => ({ getDowngradeKeep: vi.fn(), setDowngradeKeep: vi.fn() }));
vi.mock("@/components/shell/useShell", () => ({ useShell: () => ({ ws: "w1" }) }));
import * as settings from "@/lib/api/settings";
import { DowngradeKeepChoice } from "@/components/settings/DowngradeKeepChoice";

const s = vi.mocked(settings);
const onOpenChange = vi.fn();
const wrap = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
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
    expect(screen.getByText(/most recently active/i)).toBeTruthy();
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
    s.getDowngradeKeep.mockResolvedValue(ok({ ...KEEP_VIEW, limits: { projects: 2, prompts_total: 3, prompts_per_project: 2 } }) as never);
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
