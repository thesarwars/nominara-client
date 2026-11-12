import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** STORY-055 (owner decision 30) on the Action Plan: the in_review status, the post-URL form, the review states and the error copy. */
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
type Reply = { ok: true; data: unknown; wallet: null } | { ok: false; status: number; error: { code: string; message: string; details?: Record<string, unknown>; request_id: string }; wallet: null };
const data = vi.hoisted(() => ({ tasks: [] as unknown[], calls: [] as { id: string; url?: string }[], reply: null as unknown }));
vi.mock("@/lib/api/tasks", async (orig) => ({
  ...(await orig<object>()),
  listTasks: async () => ({ ok: true, data: data.tasks, wallet: null }),
  listGoals: async () => ({ ok: true, data: [], wallet: null }),
  completeTask: async (id: string, url?: string) => {
    data.calls.push({ id, url });
    return data.reply as Reply;
  },
  getTaskEvents: async () => ({ ok: true, data: [], wallet: null }),
}));
vi.mock("@/lib/api/workspaces", async (orig) => ({ ...(await orig<object>()), listMembers: async () => ({ ok: true, data: [], wallet: null }) }));
vi.mock("@/lib/api/projects", async (orig) => ({ ...(await orig<object>()), getTopics: async () => ({ ok: true, data: [], wallet: null }) }));

import { PlanSection } from "@/components/plan/PlanSection";
import { StatusChip } from "@/components/plan/bits";
import { ReportPreview } from "@/components/reports/ReportPreview";
import { taskFromServed } from "@/lib/api/task-model";
import type { ServedTask } from "@/lib/api/contract";

const served = (over: Partial<ServedTask> = {}): ServedTask => ({
  id: "t1", short_ref: "T-1", project_id: "p1", goal_id: null, title: "Get cited on reddit.com", description: "", kind: "authority", origin: "auto", status: "todo", severity: "high", source: "source", rule_code: null,
  priority: 1, impact_score: 50, effort: "s", assignee_id: null, due_at: null, dismissed_reason: null, resurface_at: null, completed_at: null, affected_url: null, seeding: false, review: null, evidence: null, measured_impact: null, patch: null, playbook_slug: null, created_at: "2026-09-01T00:00:00Z", updated_at: "2026-09-01T00:00:00Z", ...over,
});
const pendingReview = { state: "pending", url: "https://reddit.com/r/x/1", submitted_at: "2026-10-30T00:00:00Z", reason: null } as const;
const failedReview = { state: "unverified", url: "https://reddit.com/r/x/1", submitted_at: "2026-10-30T00:00:00Z", reason: "no_mention" } as const;
const problem = (status: number, code: string, message: string, details?: Record<string, unknown>): Reply => ({ ok: false, status, error: { code, message, details, request_id: "r" }, wallet: null });
const wrap = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PlanSection /></QueryClientProvider>);

beforeEach(() => {
  nav.search = "";
  nav.replace.mockClear();
  data.tasks = [];
  data.calls = [];
  data.reply = null;
});
afterEach(cleanup);

describe("STORY-055 status", () => {
  it("STORY-055-S1: StatusChip renders in_review as 'In review' with an icon and a word (it used to throw)", () => {
    const { container } = render(<StatusChip status="in_review" />);
    expect(screen.getByText("In review")).toBeTruthy();
    expect(container.querySelector("svg")).not.toBeNull();
  });
  it("STORY-055-S2: an in_review task stays in the Open list and the open count", async () => {
    data.tasks = [taskFromServed(served({ status: "in_review", review: pendingReview })), taskFromServed(served({ id: "t2", title: "Other", kind: "technical" }))];
    wrap();
    await screen.findByText("Get cited on reddit.com");
    expect(screen.getByText("Other")).toBeTruthy();
    expect(screen.getByText(/2 open/)).toBeTruthy();
  });
  it("STORY-055-S3: the status filter offers In review and ?status=in_review lists only those", async () => {
    nav.search = "status=in_review";
    data.tasks = [taskFromServed(served({ status: "in_review", review: pendingReview })), taskFromServed(served({ id: "t2", title: "Other", kind: "technical" }))];
    wrap();
    await screen.findByText("Get cited on reddit.com");
    expect(screen.queryByText("Other")).toBeNull();
    const sel = screen.getByLabelText("Status") as HTMLSelectElement;
    expect([...sel.options].map((o) => o.value)).toContain("in_review");
    expect(sel.value).toBe("in_review");
  });
  it("STORY-055-S4: the report's task list keeps an in_review task", () => {
    render(
      <ReportPreview projectName="Acme" timeframe="30d" sections={["tasks"]} hideCompetitors={false} theme={null} footer={null} sc={undefined} gm={undefined} sources={undefined} audit={undefined} competitors={[]} tz="UTC"
        tasks={[taskFromServed(served({ status: "in_review", review: pendingReview }))]} />,
    );
    expect(screen.getByText("Get cited on reddit.com")).toBeTruthy();
    expect(screen.getByText("in review")).toBeTruthy();
  });
});

describe("STORY-055 the review on the row and in the drawer", () => {
  it("STORY-055-R1: pending shows 'Verifying your post…' on the row and in the drawer, and offers no completion button", async () => {
    nav.search = "task=t1";
    data.tasks = [taskFromServed(served({ status: "in_review", review: pendingReview }))];
    wrap();
    await screen.findAllByText("Verifying your post…");
    expect(screen.getAllByText("Verifying your post…").length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByRole("button", { name: "Mark done" })).toBeNull();
    expect(screen.getAllByText(/reddit\.com\/r\/x\/1/).length).toBeGreaterThan(0);
  });
  it("STORY-055-R2: a failed check says why in plain language and offers 'Submit another URL'", async () => {
    nav.search = "task=t1";
    data.tasks = [taskFromServed(served({ status: "in_review", review: failedReview }))];
    wrap();
    const drawer = await screen.findByRole("dialog");
    expect(within(drawer).getByText(/doesn.t mention your brand/i)).toBeTruthy();
    expect(within(drawer).getByRole("button", { name: "Submit another URL" })).toBeTruthy();
    expect(screen.getAllByText(/doesn.t mention your brand/i).length).toBeGreaterThanOrEqual(2);
  });
  it("STORY-055-R3: 'Submit another URL' opens the form; a new valid URL is sent", async () => {
    nav.search = "task=t1";
    data.tasks = [taskFromServed(served({ status: "in_review", review: failedReview }))];
    data.reply = { ok: true, data: { task: taskFromServed(served({ status: "in_review", review: { ...pendingReview, url: "https://reddit.com/r/x/2" } })), verification: null }, wallet: null };
    wrap();
    const drawer = await screen.findByRole("dialog");
    fireEvent.click(within(drawer).getByRole("button", { name: "Submit another URL" }));
    fireEvent.change(within(drawer).getByLabelText(/link to your post/i), { target: { value: "https://reddit.com/r/x/2" } });
    fireEvent.click(within(drawer).getByRole("button", { name: "Submit for verification" }));
    await waitFor(() => expect(data.calls).toEqual([{ id: "t1", url: "https://reddit.com/r/x/2" }]));
  });
});

describe("STORY-055 completing a seeding task", () => {
  it("STORY-055-F1: a non-seeding task completes exactly as before: one call, no url, no form", async () => {
    nav.search = "status=all";
    data.tasks = [taskFromServed(served({ status: "in_progress", kind: "technical" }))];
    data.reply = { ok: true, data: { task: taskFromServed(served({ status: "done", kind: "technical", completed_at: "2026-10-20T00:00:00Z" })), verification: { at_48h: "2026-10-22T00:00:00Z", at_14d: "2026-11-03T00:00:00Z" } }, wallet: null };
    wrap();
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    await waitFor(() => expect(data.calls).toEqual([{ id: "t1", url: undefined }]));
    expect(screen.queryByLabelText(/link to your post/i)).toBeNull();
  });
  it("STORY-055-F2: a seeding task (served seeding: true) opens the post-URL form on Mark done, with no completion call and no probing 400", async () => {
    data.tasks = [taskFromServed(served({ status: "in_progress", seeding: true }))];
    wrap();
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith(expect.stringContaining("task=t1"), expect.anything()));
    expect(data.calls).toEqual([]);
  });
  it("STORY-055-F2b: a task whose kind is authority but seeding is false keeps the plain mark-done path (no local heuristic)", async () => {
    nav.search = "status=all";
    data.tasks = [taskFromServed(served({ status: "in_progress", kind: "authority", seeding: false }))];
    data.reply = { ok: true, data: { task: taskFromServed(served({ status: "done", completed_at: "2026-10-20T00:00:00Z" })), verification: null }, wallet: null };
    wrap();
    fireEvent.click(await screen.findByRole("button", { name: "Mark done" }));
    await waitFor(() => expect(data.calls).toEqual([{ id: "t1", url: undefined }]));
    expect(screen.queryByLabelText(/link to your post/i)).toBeNull();
  });
  it("STORY-055-F3: the form pre-validates: a bad address is refused with a message and nothing is sent", async () => {
    nav.search = "task=t1";
    data.tasks = [taskFromServed(served({ status: "in_progress", seeding: true }))];
    wrap();
    const drawer = await screen.findByRole("dialog");
    fireEvent.click(within(drawer).getByRole("button", { name: "Mark done" }));
    const input = await within(drawer).findByLabelText(/link to your post/i);
    fireEvent.change(input, { target: { value: "reddit.com/r/x" } });
    fireEvent.click(within(drawer).getByRole("button", { name: "Submit for verification" }));
    expect((await within(drawer).findByRole("alert")).textContent).toMatch(/https:\/\//);
    expect(data.calls).toEqual([]);
  });
  it("STORY-055-F4: a valid URL is sent as { url } and the drawer then shows the pending state", async () => {
    nav.search = "task=t1";
    data.tasks = [taskFromServed(served({ status: "in_progress", seeding: true }))];
    wrap();
    const drawer = await screen.findByRole("dialog");
    fireEvent.click(within(drawer).getByRole("button", { name: "Mark done" }));
    fireEvent.change(await within(drawer).findByLabelText(/link to your post/i), { target: { value: "https://reddit.com/r/x/1" } });
    const inReview = taskFromServed(served({ status: "in_review", review: pendingReview }));
    data.reply = { ok: true, data: { task: inReview, verification: null }, wallet: null };
    data.tasks = [inReview];
    fireEvent.click(within(drawer).getByRole("button", { name: "Submit for verification" }));
    await waitFor(() => expect(data.calls.at(-1)).toEqual({ id: "t1", url: "https://reddit.com/r/x/1" }));
    await waitFor(() => expect(within(screen.getByRole("dialog")).getByText("Verifying your post…")).toBeTruthy());
  });
  it.each([
    ["422 unsafe_target", problem(422, "unsafe_target", "x"), /public web page/i],
    ["409 still being checked", problem(409, "conflict", "the submitted URL is still being verified", { current_state: "in_review" }), /still being checked.*queued again/i],
    ["409 no_source_domain", problem(409, "conflict", "x", { reason: "no_source_domain", current_state: "todo" }), /no source site/i],
    ["400 validation", problem(400, "validation_failed", "url: must not contain a user name or password", { issues: [{ path: ["url"], message: "must not contain credentials" }] }), /web address/i],
  ])("STORY-055-F5: %s shows its own plain-language message inside the form", async (_n, reply, copy) => {
    nav.search = "task=t1";
    data.tasks = [taskFromServed(served({ status: "in_progress", seeding: true }))];
    wrap();
    const drawer = await screen.findByRole("dialog");
    fireEvent.click(within(drawer).getByRole("button", { name: "Mark done" }));
    fireEvent.change(await within(drawer).findByLabelText(/link to your post/i), { target: { value: "https://reddit.com/r/x/1" } });
    data.reply = reply;
    fireEvent.click(within(drawer).getByRole("button", { name: "Submit for verification" }));
    expect((await within(drawer).findByRole("alert")).textContent).toMatch(copy);
  });
});
