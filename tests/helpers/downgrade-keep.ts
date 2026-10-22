/** Fixtures for the STORY-077 D2 keep-choice tests. Shapes follow contracts/billing/downgrade-keep.schema.ts. */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const P = { a: id(1), b: id(2), c: id(3) };
export const Q = { a1: id(11), a2: id(12), a3: id(13), b1: id(21), c1: id(31) };

const prompt = (pid: string, text: string, last: string | null, status: "active" | "paused" = "active", paused_by_downgrade = false) => ({ id: pid, text, status, paused_by_downgrade, last_active_at: last });

/** Growth -> Starter: 1 project, 2 prompts per project, 2 in all. A was captured most recently, so the default keeps it. */
export const KEEP_VIEW = {
  target_plan_key: "starter",
  effective_at: "2026-11-01T00:00:00.000Z",
  limits: { projects: 1, projects_keepable: 1 as number | null, prompts_total: 2, prompts_per_project: 2 },
  projects: [
    {
      id: P.a,
      name: "Alpha",
      status: "active",
      paused_by_downgrade: false,
      last_active_at: "2026-10-20T08:00:00.000Z",
      prompts: [prompt(Q.a1, "best crm for startups", "2026-10-20T08:00:00.000Z"), prompt(Q.a2, "crm pricing", null), prompt(Q.a3, "crm alternatives", null)],
    },
    { id: P.b, name: "Bravo", status: "active", paused_by_downgrade: false, last_active_at: "2026-10-01T08:00:00.000Z", prompts: [prompt(Q.b1, "help desk tools", null)] },
    { id: P.c, name: "Charlie", status: "paused", paused_by_downgrade: true, last_active_at: null, prompts: [prompt(Q.c1, "ticketing", null, "paused", true)] },
  ],
  default: { project_ids: [P.a], prompt_ids: [Q.a1, Q.a2] },
  choice: null as null | { project_ids: string[]; prompt_ids: string[]; chosen_at: string },
};
