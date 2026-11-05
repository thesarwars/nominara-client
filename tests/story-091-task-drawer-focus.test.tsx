import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api/tasks", async (orig) => ({ ...(await orig<object>()), getTaskEvents: vi.fn().mockResolvedValue({ ok: true, status: 200, data: [], wallet: null }) }));

import { TaskDrawer } from "@/components/plan/TaskDrawer";
import type { Task } from "@/lib/api/pending";

const TASK: Task = {
  task_id: "t1", project_id: "p1", short_ref: "T-1", title: "Fix the thing", status: "todo", severity: null, kind: "content", impact_score: 5, effort: null, rule_code: null,
  source: { type: "manual", label: "Added by hand", href: null }, affects_engines: [], assignee: null, goal_id: null, due_date: null, created_at: "2026-10-27T10:00:00Z",
  completed_at: null, measured: null, dismissed: null, patch: null, playbook_domain: null, seeding: false, review: null,
};

afterEach(cleanup);

describe("STORY-091 shared Drawer: task detail", () => {
  it("STORY-091 s19: closing the task detail drawer with Escape returns focus to the button that opened it", async () => {
    function Harness() {
      const [t, setT] = useState<Task | null>(null);
      return (
        <>
          <button type="button" onClick={() => setT(TASK)}>open task</button>
          <TaskDrawer task={t} goals={[]} members={[]} ws="w1" projectId="p1" base="/p/acme" tz="UTC" askUrl={false} onAskUrl={() => {}} onClose={() => setT(null)} />
        </>
      );
    }
    render(<QueryClientProvider client={new QueryClient()}><Harness /></QueryClientProvider>);
    const user = userEvent.setup();
    await user.tab();
    const opener = screen.getByRole("button", { name: "open task" });
    expect(document.activeElement).toBe(opener);
    await user.keyboard("{Enter}");
    const dlg = await screen.findByRole("dialog");
    expect(dlg.contains(document.activeElement)).toBe(true);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});
