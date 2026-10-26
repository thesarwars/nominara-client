import type { ProjectSummaryRow, WorkspaceSummary } from "@/lib/api/contract";

/**
 * A GET /v1/workspaces/{id}/summary payload around the given rows — a FIXTURE for component tests. The real counts are
 * the server's scoped figures (tests/story-089-command-center.test.tsx pins that they are never recounted client-side).
 */
export function summaryOf(projects: ProjectSummaryRow[], over: Partial<WorkspaceSummary> = {}): WorkspaceSummary {
  return {
    workspace_id: "22222222-2222-4222-8222-222222222222",
    plan_key: "growth",
    window_days: 30,
    projects,
    engines: [],
    health: { projects_used: projects.length, projects_limit: null, prompts_used: projects.reduce((a, p) => a + p.prompts_active, 0), prompts_limit: null, credits: null },
    ...over,
  };
}
