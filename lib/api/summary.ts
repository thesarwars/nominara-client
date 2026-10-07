import { ENGINE_KEYS } from "@/lib/engines";
import type { ProjectListItem, WorkspaceSummary } from "./contract";

/**
 * Composes the Command Center view model from the project list alone (NEW-A-11). Usage is counted
 * from the rows; the engine options are the engines that have a measured score on some project, in
 * the product's engine order. Nothing is defaulted: a figure the list does not carry stays absent.
 */
export function composeSummary(projects: ProjectListItem[]): WorkspaceSummary {
  const seen = new Set(projects.flatMap((p) => p.engine_scores?.map((e) => e.engine_key) ?? []));
  const order = (k: string) => {
    const i = (ENGINE_KEYS as readonly string[]).indexOf(k);
    return i === -1 ? ENGINE_KEYS.length : i;
  };
  return {
    projects,
    engines: [...seen].sort((a, b) => order(a) - order(b) || a.localeCompare(b)).map((engine_key) => ({ engine_key })),
    health: { projects_used: projects.length, prompts_used: projects.reduce((a, p) => a + p.prompts_active, 0) },
  };
}
