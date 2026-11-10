"use client";

import type { GenerationState } from "@/lib/prompts/use-prompt-generation";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/States";

/**
 * What a prompt-generation pass looks like while it is not yet a list (decision 95a): writing (a status, with a skeleton the size of the
 * list it becomes), slow (the job is still going; check again), failed or refused (said in words, with a retry). Generation is free, and says so.
 */
export function GenerationStatus({ state, subject, rows = 4, onRetry, onCheckAgain, children }: { state: GenerationState; subject: string; rows?: number; onRetry: () => void; onCheckAgain: () => void; children?: React.ReactNode }) {
  if (state.phase === "starting" || state.phase === "generating")
    return (
      <div className="space-y-3">
        <p role="status" className="inline-flex items-center gap-2 text-ui text-fg-2">
          <Icon name="spark" size={14} /> Writing {subject}… this usually takes a few seconds. Generating is free.
        </p>
        <div aria-hidden className="space-y-1.5">
          {Array.from({ length: rows }, (_, i) => (
            <Skeleton key={i} className="h-9 w-full" />
          ))}
        </div>
      </div>
    );
  if (state.phase === "slow")
    return (
      <div className="space-y-3">
        <p role="status" className="text-ui text-fg-2">
          This is taking longer than usual. Your prompts are still being written and nothing has been charged.
        </p>
        <Button onClick={onCheckAgain}>
          <Icon name="refresh" size={14} /> Check again
        </Button>
      </div>
    );
  if (state.phase === "failed" || state.phase === "error")
    return (
      <div className="space-y-3">
        <p role="alert" className="text-ui text-critical">
          {state.message}
        </p>
        <div className="flex flex-wrap gap-2">
          {state.phase === "error" && state.polling ? (
            <Button onClick={onCheckAgain}>
              <Icon name="refresh" size={14} /> Check again
            </Button>
          ) : (
            <Button onClick={onRetry}>
              <Icon name="refresh" size={14} /> Try again
            </Button>
          )}
          {children}
        </div>
      </div>
    );
  return null;
}
