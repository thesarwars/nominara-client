import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** STORY-094 Action Plan: the Test scenarios table over the served Task / Goal shapes. */
vi.mock("@/lib/env", () => ({ DATA_SOURCE: "api", IS_DEMO: false }));
const project = { id: "p1", slug: "acme", name: "Acme", prompts_active: 5, status: "active" };
const q = (data: unknown) => ({ data, isLoading: false, isError: false });
vi.mock("@/components/shell/useShell", () => ({
  useShell: () => ({ me: q({ active_workspace_id: "w1", timezone: "UTC" }), ws: "w1", ents: q({ plan_key: "business", entitlements: {} }), wallet: q({ available: 100 }), projects: q([project]), zeroProjectTier: false, projectsMax: 10 }),
}));
const nav = vi.hoisted(() => ({ search: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => "/p/acme/plan",
  useSearchParams: () => new URLSearchParams(nav.search),
  useParams: () => ({ project: "acme" }),
}));
const data = vi.hoisted(() => ({ tasks: [] as unknown[], goals: [] as unknown[], completed: [] as string[] }));
vi.mock("@/lib/api/tasks", async (orig) => ({
  ...(await orig<object>()),
  listTasks: async () => ({ ok: true, data: data.tasks, wallet: null }),
  listGoals: async () => ({ ok: true, data: data.goals, wallet: null }),
  completeTask: async (id: string) => {
    data.completed.push(id);
    data.tasks = (data.tasks as { task_id: string }[]).map((t) => (t.task_id === id ? { ...t, status: "done", completed_at: "2026-10-20T00:00:00Z" } : t));
    return { ok: true, data: { task: data.tasks[0], verification: { at_48h: "2026-10-22T00:00:00Z", at_14d: "2026-11-03T00:00:00Z" } }, wallet: null };
  },
  getTaskEvents: async () => ({ ok: true, data: [], wallet: null }),
}));
vi.mock("@/lib/api/workspaces", async (orig) => ({ ...(await orig<object>()), listMembers: async () => ({ ok: true, data: [{ user_id: "u1", name: "Ada", email: "a@x.test", role: "editor" }], wallet: null }) }));
vi.mock("@/lib/api/projects", async (orig) => ({ ...(await orig<object>()), getTopics: async () => ({ ok: true, data: [], wallet: null }) }));

import { PlanSection } from "@/components/plan/PlanSection";
import { evidenceHref, taskFromServed } from "@/lib/api/task-model";
import type { ServedTask } from "@/lib/api/contract";

const served = (over: Partial<ServedTask> = {}): ServedTask => ({
  id: "t1", short_ref: "T-1", project_id: "p1", goal_id: null, title: "Allow GPTBot", description: "", kind: "technical", origin: "auto", status: "todo", severity: "high", source: "aux", rule_code: "AUX-R-001",
  priority: 1, impact_score: 50, effort: "s", assignee_id: null, due_at: null, dismissed_reason: null, resurface_at: null, completed_at: null, affected_url: null, seeding: false, review: null, evidence: null, measured_impact: null, patch: null, playbook_slug: null, created_at: "2026-09-01T00:00:00Z", updated_at: "2026-09-01T00:00:00Z", ...over,
});
const SERVED_PATCH: NonNullable<ServedTask["patch"]> = {
  patch_id: "00000000-0000-4000-8000-000000000001", finding_id: "f1", project_id: "00000000-0000-4000-8000-000000000002", rule_code: "AUX-R-001", kind: "robots", target_url: "https://acme.test/robots.txt", content_before_hash: "abc123",
  content_after: "User-agent: GPTBot\nAllow: /", unified_diff: null, jsonld_blocks: null, reversal: null, preconditions: [{ kind: "file_hash", value: "abc123" }], explanation: "Lets GPTBot crawl.", derivation: null,
  requires_human_review: false, review_reason: null, risk_flags: [], page_matches: null, earlier_patch_ids: [], free: true, credits_charged: 0, created_at: "2026-09-01T00:00:00Z",
};
const IMPACT: NonNullable<ServedTask["measured_impact"]> = {
  visibility_before: 40, visibility_after_14d: 46.4, delta: 6.4, window_days: 14, confidence: "medium", method: "before_after", scoring_version: "v1", caveat: "Observational; concurrent changes are not controlled for.", n_before: 60, n_after: 62, other_milestones_nearby: 0,
};
const goal = (over: Record<string, unknown> = {}) => ({
  id: "g1", project_id: "p1", title: "Reach 60", kind: "engine_score", target: { metric: "visibility_score", target_value: 60 }, baseline: { value: 40, cells: 120, at: "2026-09-01T00:00:00Z" }, current: { value: 48, cells: 140, at: "2026-10-01T00:00:00Z" },
  progress_pct: 40, sample_state: "sufficient", status: "active", target_date: null, achieved_at: null, tasks_done: 1, tasks_total: 3, created_at: "2026-09-01T00:00:00Z", ...over,
});
const wrap = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PlanSection /></QueryClientProvider>);

beforeEach(() => {
  nav.search = "";
  nav.replace.mockClear();
  data.tasks = [];
  data.goals = [];
  data.completed = [];
});
afterEach(cleanup);

describe("STORY-094 Action Plan", () => {
  it("STORY-094-P12 FR-AP-UI-01: the plan lists open tasks by impact by default and offers priority, age and goal sorts", async () => {
    data.tasks = [served({ id: "a", title: "Low", impact_score: 10 }), served({ id: "b", title: "High", impact_score: 90 }), served({ id: "c", title: "Mid", impact_score: 50 })].map(taskFromServed);
    wrap();
    await screen.findByText("High");
    const order = screen.getAllByRole("button").map((b) => b.textContent).filter((t) => ["Low", "High", "Mid"].includes(t ?? ""));
    expect(order).toEqual(["High", "Mid", "Low"]);
    const sort = screen.getByLabelText("Sort") as HTMLSelectElement;
    expect([...sort.options].map((o) => o.value)).toEqual(expect.arrayContaining(["impact", "priority", "age"]));
    expect(sort.value).toBe("impact");
  });

  it("STORY-094-P14 FR-AP-UI-02: an auto task shows the rule that created it and links to its analytic record", async () => {
    data.tasks = [taskFromServed(served({ rule_code: "AUX-R-001", source: "aux" }))];
    wrap();
    await screen.findByText("Allow GPTBot");
    const link = screen.getByRole("link", { name: "AUX finding" });
    expect(link.getAttribute("href")).toBe("/p/acme/aux?finding=AUX-R-001");
  });

  it("STORY-094-P19 FR-AP-UI-05: completing a task calls complete, then the row shows the pinned milestone and that it is re-measured at +48 h and +14 d", async () => {
    nav.search = "status=all";
    data.tasks = [taskFromServed(served({ status: "in_progress" }))];
    wrap();
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    await screen.findByText(/re-measured at \+48 h and \+14 d/);
    expect(data.completed).toEqual(["t1"]);
    expect(screen.getByText(/pinned/)).toBeTruthy();
  });

  it("STORY-094-P14b: a manual task has no analytic record, so no evidence link is invented", async () => {
    data.tasks = [taskFromServed(served({ origin: "manual", rule_code: null }))];
    wrap();
    await screen.findByText("Allow GPTBot");
    expect(screen.queryByRole("link", { name: /added by hand/i })).toBeNull();
  });

  it("STORY-094-P15 FR-AP-UI-03: the goal panel orders its tasks by contribution and shows the component metrics, not only a percentage", async () => {
    data.goals = [goal()];
    data.tasks = [served({ id: "a", title: "Small", goal_id: "g1", impact_score: 5 }), served({ id: "b", title: "Big", goal_id: "g1", impact_score: 80 })].map(taskFromServed);
    wrap();
    await screen.findByText(/Reach 60/);
    expect(screen.getByText("40%")).toBeTruthy();
    const panel = screen.getByText(/Reach 60/).closest("div.rounded-xl")! as HTMLElement;
    expect(panel.textContent).toMatch(/40 → 48/);
    expect(panel.textContent).toMatch(/target 60/);
    expect(panel.textContent).toMatch(/based on 120 answers at baseline and 140 now/);
    const items = within(panel).getAllByRole("listitem").map((li) => li.textContent ?? "");
    expect(items[0]).toMatch(/Big/);
    expect(items[1]).toMatch(/Small/);
  });

  it("STORY-094-P16 FR-AP-UI-04: two goals both exist and one panel shows at a time", async () => {
    data.goals = [goal(), goal({ id: "g2", title: "Own the pricing topic" })];
    wrap();
    await screen.findByLabelText("Goal");
    const sel = screen.getByLabelText("Goal") as HTMLSelectElement;
    expect([...sel.options].map((o) => o.textContent)).toEqual(["Reach 60", "Own the pricing topic"]);
    expect(screen.getAllByText("Goal", { selector: "span" })).toHaveLength(1);
  });

  it("STORY-094-P16b: ?goal= picks which of the two goals the panel shows", async () => {
    nav.search = "goal=g2";
    data.goals = [goal(), goal({ id: "g2", title: "Own the pricing topic", progress_pct: 10 })];
    wrap();
    await screen.findByLabelText("Goal");
    expect((screen.getByLabelText("Goal") as HTMLSelectElement).value).toBe("g2");
    expect(screen.getByText("10%")).toBeTruthy();
  });

  it("STORY-094-P17 FR-AP-UI-07: dismissal without a reason is refused", async () => {
    nav.search = "task=t1";
    data.tasks = [taskFromServed(served())];
    wrap();
    fireEvent.click(await screen.findByRole("button", { name: /^dismiss/i }));
    const buttons = screen.getAllByRole("button", { name: /dismiss/i });
    const submit = buttons[buttons.length - 1] as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
  });

  it("STORY-094-P18 FR-AP-UI-05: a dismissed task shows its re-surface date and leaves the open count", async () => {
    data.tasks = [taskFromServed(served({ id: "o", title: "Open one" })), taskFromServed(served({ id: "d", title: "Parked", status: "dismissed", dismissed_reason: "not now", resurface_at: "2026-12-01T00:00:00Z" }))];
    wrap();
    await screen.findByText("Open one");
    expect(screen.getByText(/1 open/)).toBeTruthy();
    cleanup();
    nav.search = "status=dismissed";
    wrap();
    expect(await screen.findByText(/back for review/)).toBeTruthy();
    expect(screen.getByText(/1 open/)).toBeTruthy(); // the dismissed task is not counted
  });

  it("STORY-094-P20 FR-AP-UI-05: a completed task with a measured delta shows the delta, its confidence and the observational caveat", async () => {
    data.tasks = [{ ...taskFromServed(served({ status: "done", completed_at: "2026-10-01T00:00:00Z" })), measured: { delta: 6.4, confidence: "medium", window_days: 14, caveat: "Observational" } }];
    nav.search = "status=done";
    wrap();
    const row = (await screen.findByText("Allow GPTBot")).closest("li")!;
    expect(row.textContent).toMatch(/\+6\.4/);
    expect(row.textContent).toMatch(/medium confidence/);
    expect(within(row).getByText("observational").getAttribute("title")).toMatch(/Observational; concurrent changes are not controlled for/);
  });

  it("STORY-094-P20b: a completed task with no served measurement shows no delta at all", async () => {
    data.tasks = [taskFromServed(served({ status: "done", completed_at: "2026-10-01T00:00:00Z" }))];
    nav.search = "status=done";
    wrap();
    const row = (await screen.findByText("Allow GPTBot")).closest("li")!;
    expect(row.textContent).not.toMatch(/visibility over|confidence/);
    expect(row.textContent).toMatch(/re-measured at \+48 h and \+14 d/);
  });

  it("STORY-094-P22 FR-AP-UI-06: there is no deploy control on the plan", async () => {
    data.tasks = [taskFromServed(served())];
    wrap();
    await screen.findByText("Allow GPTBot");
    expect(screen.queryByRole("button", { name: /deploy|publish|push live/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /deploy|publish/i })).toBeNull();
  });

  it("STORY-094-P23 FR-AP-UI-07: status, type and assignee filters are written to the URL, and the URL restores them", async () => {
    data.tasks = [taskFromServed(served({ id: "a", title: "Tech one", kind: "technical" })), taskFromServed(served({ id: "b", title: "Authority one", kind: "authority" }))];
    wrap();
    await screen.findByText("Tech one");
    fireEvent.change(screen.getByLabelText("Type"), { target: { value: "authority" } });
    expect(nav.replace).toHaveBeenLastCalledWith(expect.stringContaining("type=authority"), expect.anything());
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "done" } });
    expect(nav.replace).toHaveBeenLastCalledWith(expect.stringContaining("status=done"), expect.anything());
    fireEvent.change(screen.getByLabelText("Assignee"), { target: { value: "u1" } });
    expect(nav.replace).toHaveBeenLastCalledWith(expect.stringContaining("assignee=u1"), expect.anything());
    cleanup();
    nav.search = "type=authority&status=todo";
    wrap();
    await screen.findByText("Authority one");
    expect(screen.queryByText("Tech one")).toBeNull();
    expect((screen.getByLabelText("Type") as HTMLSelectElement).value).toBe("authority");
    expect((screen.getByLabelText("Status") as HTMLSelectElement).value).toBe("todo");
  });

  it("STORY-094-P23b: the default filter leaves the URL clean (no status=open)", async () => {
    data.tasks = [taskFromServed(served())];
    wrap();
    await screen.findByText("Allow GPTBot");
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "done" } });
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "open" } });
    expect(String(nav.replace.mock.calls[nav.replace.mock.calls.length - 1]![0])).not.toMatch(/status=/);
  });

  it("STORY-094-AC10: the served evidence record decides the link: finding by id, source gap by domain id, geo analysis by slug, displacement to its screen", () => {
    const href = (evidence: ServedTask["evidence"], over: Partial<ServedTask> = {}) => evidenceHref(taskFromServed(served({ evidence, ...over })), "/p/acme");
    expect(href({ kind: "finding", id: "f-9" }, { rule_code: "AUX-R-001" })).toBe("/p/acme/aux?finding=f-9");
    expect(href({ kind: "source_gap", id: "d-3" }, { source: "source", rule_code: null })).toBe("/p/acme/sources?domain=d-3");
    expect(href({ kind: "geo_analysis", id: "alignment" }, { source: "content" })).toBe("/p/acme/geo?analysis=alignment");
    expect(href({ kind: "displacement", id: "x-1" }, { source: "displacement" })).toBe("/p/acme/competitors");
    expect(href(null, { origin: "manual", rule_code: null })).toBeNull();
  });

  it("STORY-094-AC10: the plan row's source link goes to the source-gap record the task names", async () => {
    data.tasks = [taskFromServed(served({ source: "source", rule_code: null, evidence: { kind: "source_gap", id: "d-3" } }))];
    wrap();
    await screen.findByText("Allow GPTBot");
    expect(screen.getByRole("link", { name: "Source gap" }).getAttribute("href")).toBe("/p/acme/sources?domain=d-3");
  });

  it("STORY-094-AC15: a served measured impact shows delta, confidence and the observational caveat; a delta of 0 is shown as 0; null shows no delta", async () => {
    expect(taskFromServed(served({ measured_impact: null })).measured).toBeNull();
    expect(taskFromServed(served({ measured_impact: { ...IMPACT, delta: 0 } })).measured).toEqual({ delta: 0, confidence: "medium", window_days: 14, caveat: IMPACT.caveat });
    nav.search = "status=done";
    data.tasks = [taskFromServed(served({ status: "done", completed_at: "2026-10-01T00:00:00Z", measured_impact: { ...IMPACT, delta: 0 } }))];
    wrap();
    const row = (await screen.findByText("Allow GPTBot")).closest("li")!;
    expect(row.textContent).toMatch(/0 visibility over 14 d/);
    expect(row.textContent).not.toMatch(/\+0/);
    expect(row.textContent).toMatch(/medium confidence/);
    expect(within(row).getByText("observational").getAttribute("title")).toMatch(/Observational; concurrent changes are not controlled for/);
  });

  it("STORY-094-AC16: a served patch is offered on an open task and opens the copy-ready block with its precondition hash", async () => {
    nav.search = "task=t1";
    data.tasks = [taskFromServed(served({ patch: SERVED_PATCH }))];
    wrap();
    expect(await screen.findByRole("button", { name: /copy patch/i })).toBeTruthy();
    expect(screen.getAllByText(/abc123/).length).toBeGreaterThan(0);
    expect(screen.getByText(/User-agent: GPTBot/)).toBeTruthy();
  });

  it("STORY-094-AC16: no served patch means no Copy patch control", async () => {
    data.tasks = [taskFromServed(served())];
    wrap();
    await screen.findByText("Allow GPTBot");
    expect(screen.queryByRole("button", { name: /copy patch/i })).toBeNull();
  });

  it("STORY-094-AC16: a served playbook slug links to that playbook on the plan row and in the drawer; none, no link", async () => {
    data.tasks = [taskFromServed(served({ kind: "authority", playbook_slug: "reddit-seeding" }))];
    wrap();
    await screen.findByText("Allow GPTBot");
    expect(screen.getByRole("link", { name: "Playbook" }).getAttribute("href")).toBe("/p/acme/sources?playbook=reddit-seeding");
    cleanup();
    nav.search = "task=t1";
    wrap();
    expect((await screen.findByRole("link", { name: /Playbook — reddit-seeding/ })).getAttribute("href")).toBe("/p/acme/sources?playbook=reddit-seeding");
    cleanup();
    nav.search = "";
    data.tasks = [taskFromServed(served())];
    wrap();
    await screen.findByText("Allow GPTBot");
    expect(screen.queryByRole("link", { name: /playbook/i })).toBeNull();
  });
});
