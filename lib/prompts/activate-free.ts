import type { ActivatePromptsResult, ApiResult, PromptActivationPreview, PromptList } from "@/lib/api/contract";

/** The three calls the free activation needs, injected so the rule is testable without a server. */
export interface FreeActivationDeps {
  list(projectId: string): Promise<ApiResult<Pick<PromptList, "prompts">>>;
  preview(ids: string[]): Promise<ApiResult<PromptActivationPreview>>;
  activate(ids: string[]): Promise<ApiResult<ActivatePromptsResult>>;
}

const GENERATED = new Set(["generated", "discovery"]);

/**
 * Onboarding's promise, "the first N start tracking now" (FR-ONB-02c: the first `prompts.free_at_creation` generated
 * prompts are free). Generation itself activates nothing (FR-FAN-01g; the API refuses `auto_activate`), so the step
 * activates the project's archived generated prompts, priority first, up to the allowance — and ONLY what the server
 * quotes as free: a charged activation needs the operator to see its price, so it is left for the Prompts page.
 * Best-effort: any failed call activates nothing more and onboarding carries on. Returns how many were activated.
 */
export async function activateFreeAllowance(projectId: string, allowance: number, deps: FreeActivationDeps): Promise<number> {
  if (allowance <= 0) return 0;
  try {
    return await activate(projectId, allowance, deps);
  } catch {
    return 0;
  }
}

async function activate(projectId: string, allowance: number, deps: FreeActivationDeps): Promise<number> {
  const listed = await deps.list(projectId);
  if (!listed.ok) return 0;
  let ids = listed.data.prompts
    .map((prompt, index) => ({ prompt, index }))
    .filter(({ prompt }) => prompt.status === "archived" && GENERATED.has(prompt.generation_source))
    .sort((a, b) => Number(b.prompt.is_priority) - Number(a.prompt.is_priority) || a.index - b.index)
    .slice(0, allowance)
    .map(({ prompt }) => prompt.id);
  if (ids.length === 0) return 0;

  const quote = await deps.preview(ids);
  if (!quote.ok) return 0;
  if (quote.data.credits > 0) {
    // Free first activations come first in the server's rule, so the free part is a prefix; re-quote it to be sure.
    ids = ids.slice(0, quote.data.prompts.free);
    if (ids.length === 0) return 0;
    const again = await deps.preview(ids);
    if (!again.ok || again.data.credits > 0) return 0;
  }

  const done = await deps.activate(ids);
  return done.ok ? ids.length : 0;
}
