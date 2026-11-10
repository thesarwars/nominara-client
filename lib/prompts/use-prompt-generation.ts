"use client";

import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiResult, GeneratePromptsAccepted, PromptGeneration, PromptGenerationFailureCode, PromptGenerationResult } from "@/lib/api/contract";
import { unwrap } from "@/lib/api/errors";
import { getPromptGeneration } from "@/lib/api/prompts";
import { qk } from "@/lib/query/keys";

/**
 * Prompt generation is a background job (STORY-045, owner decision 95a): the request answers 202 with a `generation_batch_id` and the pass
 * is read back until it settles. A short polling cadence, and a ceiling: past it the screen says the job is slow and lets the operator
 * check again, rather than polling for ever. 1.5 s and 2 min are a builder's choice, not a documented figure.
 */
export const GENERATION_POLL_MS = 1_500;
export const GENERATION_CEILING_MS = 120_000;

/** A failed pass in words. Generation charges nothing, failed or not (FR-FAN-01g), so every line says so. */
export const GENERATION_FAILURE_COPY: Record<PromptGenerationFailureCode, string> = {
  dispatch_failed: "We couldn’t start writing your prompts. Nothing was charged.",
  project_not_found: "This project no longer exists, so no prompts were written. Nothing was charged.",
  generation_failed: "Writing your prompts didn’t finish. Nothing was charged.",
};

export type GenerationState =
  | { phase: "idle" }
  | { phase: "starting" }
  | { phase: "generating" }
  | { phase: "succeeded"; result: PromptGenerationResult }
  | { phase: "failed"; code: PromptGenerationFailureCode; message: string }
  | { phase: "slow" }
  /** `polling`: the pass was accepted but reading it failed, so it may still finish (check again); otherwise the request itself was refused. `retryable` is true only for a server or network failure (5xx, which includes an unreachable service): a permission, validation or credit refusal would be refused again. */
  | { phase: "error"; message: string; polling: boolean; retryable: boolean };

type Start = () => Promise<ApiResult<GeneratePromptsAccepted>>;

const settled = (g: PromptGeneration | undefined) => g?.status === "succeeded" || g?.status === "failed";

/**
 * Starts a generation and follows it. `start` is the caller's own request (the onboarding step and the prompts screen send different
 * bodies); the hook owns what follows: poll until `succeeded` or `failed`, stop on settle, on unmount and at the ceiling.
 * `retry` asks for a NEW pass with the same request: a failed pass is never resumed.
 */
export function usePromptGeneration(ws: string | null, opts: { pollMs?: number; ceilingMs?: number } = {}) {
  const pollMs = opts.pollMs ?? GENERATION_POLL_MS;
  const ceilingMs = opts.ceilingMs ?? GENERATION_CEILING_MS;
  const [target, setTarget] = useState<{ projectId: string; id: string } | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<{ message: string; retryable: boolean } | null>(null);
  const [slow, setSlow] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const startedAt = useRef(0);
  const last = useRef<{ projectId: string; start: Start } | null>(null);
  const mounted = useRef(true);
  /** Which request may still write. `start` and `reset` each move it on, so an older 202 that lands late is discarded (as ProjectStep's `fpSeq` does). */
  const seq = useRef(0);
  const inFlight = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const query = useQuery({
    queryKey: qk.promptGeneration(ws ?? "", target?.projectId ?? "", target?.id ?? ""),
    queryFn: async () => unwrap(await getPromptGeneration(target!.projectId, target!.id)),
    enabled: target !== null,
    staleTime: 0,
    gcTime: 0,
    refetchInterval: (q) => (settled(q.state.data) || q.state.status === "error" || Date.now() - startedAt.current >= ceilingMs ? false : pollMs),
  });

  // The ceiling: a timer, because a stopped poll produces no render of its own.
  useEffect(() => {
    if (!target) return;
    const t = setTimeout(() => setSlow(true), ceilingMs);
    return () => clearTimeout(t);
  }, [target, ceilingMs, epoch]);

  const start = useCallback(async (projectId: string, request: Start) => {
    if (inFlight.current) return;
    const mine = ++seq.current;
    inFlight.current = true;
    last.current = { projectId, start: request };
    setTarget(null);
    setSlow(false);
    setStartError(null);
    setStarting(true);
    const r = await request();
    if (!mounted.current || mine !== seq.current) return;
    inFlight.current = false;
    setStarting(false);
    if (!r.ok) return setStartError({ message: r.error.message, retryable: r.status >= 500 });
    startedAt.current = Date.now();
    setEpoch((e) => e + 1);
    setTarget({ projectId, id: r.data.generation_batch_id });
  }, []);

  /** Forgets the pass (a dialog closing): nothing is polled for a screen that is no longer asking. */
  const reset = useCallback(() => {
    seq.current++;
    inFlight.current = false;
    setTarget(null);
    setStarting(false);
    setStartError(null);
    setSlow(false);
  }, []);

  const retry = useCallback(() => (last.current ? start(last.current.projectId, last.current.start) : Promise.resolve()), [start]);
  const checkAgain = useCallback(() => {
    startedAt.current = Date.now();
    setSlow(false);
    setEpoch((e) => e + 1);
    void query.refetch();
  }, [query]);

  const g = query.data;
  let state: GenerationState;
  if (starting) state = { phase: "starting" };
  else if (startError) state = { phase: "error", message: startError.message, polling: false, retryable: startError.retryable };
  else if (!target) state = { phase: "idle" };
  else if (g?.status === "succeeded" && g.result) state = { phase: "succeeded", result: g.result };
  else if (g?.status === "failed") {
    const code = g.failure_code ?? "generation_failed";
    state = { phase: "failed", code, message: GENERATION_FAILURE_COPY[code] };
  } else if (query.isError) state = { phase: "error", message: query.error instanceof Error ? query.error.message : "We couldn’t check on your prompts.", polling: true, retryable: false };
  else if (slow) state = { phase: "slow" };
  else state = { phase: "generating" };

  return { state, start, retry, checkAgain, reset };
}
