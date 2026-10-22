"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { DowngradeKeep } from "@/lib/api/contract";
import { ApiError, unwrap } from "@/lib/api/errors";
import { getDowngradeKeep, setDowngradeKeep } from "@/lib/api/settings";
import { fmtChangeDate } from "@/lib/billing/plan-change";
import { KEEP_COPY as COPY } from "@/lib/copy/metrics";
import { PLAN_NAME, type Tier } from "@/lib/plans/snapshot";
import { qk } from "@/lib/query/keys";
import { useToasts } from "@/components/feedback/toast";
import { useShell } from "@/components/shell/useShell";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Overlay";

/**
 * STORY-077 D2 — the customer chooses which projects and prompts keep tracking when a scheduled downgrade takes effect
 * (GET/PUT /billing/subscription/change/keep). It opens on the recorded choice, or on the server's default (the most
 * recently active, up to the target's limits), and never lets a choice over those limits be ticked: a project past
 * `limits.projects_keepable` (the limit less the slots archived and person-paused projects hold), a prompt past `prompts_per_project` in its project or past `prompts_total` in all, or a prompt whose
 * project is not kept (it would pause with its project). What is saved is exactly what is ticked, in the listed order.
 */
export function DowngradeKeepChoice({ open, onOpenChange, timeZone }: { open: boolean; onOpenChange: (open: boolean) => void; timeZone: string }) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={COPY.title} wide fallbackFocus={() => document.querySelector<HTMLElement>("[data-section-heading]")}>
      {/* Mounted per opening, so a reopened dialog starts again from what the server holds. */}
      {open && <Body timeZone={timeZone} close={() => onOpenChange(false)} />}
    </Modal>
  );
}

type Picked = { projects: ReadonlySet<string>; prompts: ReadonlySet<string> };

const reasonOf = (e: unknown): string | undefined => {
  const details = e instanceof ApiError ? (e.problem.details as { reason?: unknown } | undefined) : undefined;
  return typeof details?.reason === "string" ? details.reason : undefined;
};

function startingPoint(view: DowngradeKeep): Picked {
  const from = view.choice ?? view.default;
  return { projects: new Set(from.project_ids), prompts: new Set(from.prompt_ids) };
}

function Body({ timeZone, close }: { timeZone: string; close: () => void }) {
  const { ws } = useShell();
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const view = useQuery({ queryKey: qk.downgradeKeep(ws ?? ""), queryFn: async () => unwrap(await getDowngradeKeep()), retry: false, refetchOnWindowFocus: false, gcTime: 0 });
  const [picked, setPicked] = useState<{ for: DowngradeKeep; value: Picked } | null>(null);
  if (view.data && picked?.for !== view.data) setPicked({ for: view.data, value: startingPoint(view.data) });

  const save = useMutation({
    mutationFn: async (body: { project_ids: string[]; prompt_ids: string[] }) => unwrap(await setDowngradeKeep(body)),
    onSuccess: (next) => {
      qc.setQueryData(qk.downgradeKeep(ws ?? ""), next);
      push({ title: COPY.saved });
      close();
    },
    // The downgrade was cancelled or took effect meanwhile: refresh the subscription so the banner reflects it.
    onError: (e) => {
      if (reasonOf(e) === "plan_change_not_pending" && ws) void qc.invalidateQueries({ queryKey: qk.subscription(ws) });
    },
  });

  if (view.isPending) {
    return (
      <p role="status" className="py-2 text-[13px] text-fg-2">
        {COPY.loading}
      </p>
    );
  }
  if (view.isError || !view.data || !picked) {
    const notPending = reasonOf(view.error) === "plan_change_not_pending";
    return (
      <div className="space-y-3 text-[13px] text-fg-2">
        <p role="status">{notPending ? COPY.notPending : COPY.loadFailed}</p>
        <div className="flex justify-end gap-2">
          {!notPending && <Button onClick={() => void view.refetch()}>{COPY.retry}</Button>}
          <Button onClick={close}>{COPY.cancel}</Button>
        </div>
      </div>
    );
  }

  const data = view.data;
  const { projects: keptProjects, prompts: keptPrompts } = picked.value;
  const { limits } = data;
  const set = (value: Picked) => setPicked({ for: data, value });
  const promptCount = keptPrompts.size;
  const inProject = (projectId: string) => data.projects.find((p) => p.id === projectId)?.prompts.filter((q) => keptPrompts.has(q.id)).length ?? 0;

  const toggleProject = (projectId: string) => {
    const projects = new Set(keptProjects);
    const prompts = new Set(keptPrompts);
    if (projects.has(projectId)) {
      projects.delete(projectId);
      // Its prompts would pause with it: they leave the choice too.
      for (const q of data.projects.find((p) => p.id === projectId)?.prompts ?? []) prompts.delete(q.id);
    } else projects.add(projectId);
    set({ projects, prompts });
  };
  const togglePrompt = (promptId: string) => {
    const prompts = new Set(keptPrompts);
    if (prompts.has(promptId)) prompts.delete(promptId);
    else prompts.add(promptId);
    set({ projects: keptProjects, prompts });
  };

  const body = () => ({
    project_ids: data.projects.filter((p) => keptProjects.has(p.id)).map((p) => p.id),
    prompt_ids: data.projects.filter((p) => keptProjects.has(p.id)).flatMap((p) => p.prompts.filter((q) => keptPrompts.has(q.id)).map((q) => q.id)),
  });
  const saveError = save.isError ? (save.error instanceof ApiError && save.error.problem.code === "validation_failed" ? COPY.doesNotFit : reasonOf(save.error) === "plan_change_not_pending" ? COPY.notPending : COPY.failed) : null;
  const plan = PLAN_NAME[data.target_plan_key as Tier] ?? data.target_plan_key;
  // `projects_keepable`: the target's project limit less the slots archived and person-paused projects hold.
  const projectsFull = limits.projects_keepable !== null && keptProjects.size >= limits.projects_keepable;
  const heldSlots = limits.projects !== null && limits.projects_keepable !== null ? limits.projects - limits.projects_keepable : 0;
  const totalFull = limits.prompts_total !== null && promptCount >= limits.prompts_total;
  // Review round 2: a saved choice can be over limits that fell after it was saved. Name each broken limit; no Save.
  const overLimit: string[] = [];
  if (limits.projects_keepable !== null && keptProjects.size > limits.projects_keepable) overLimit.push(COPY.overProjects(keptProjects.size, limits.projects_keepable));
  if (limits.prompts_per_project !== null) {
    for (const p of data.projects) {
      const n = keptProjects.has(p.id) ? inProject(p.id) : 0;
      if (n > limits.prompts_per_project) overLimit.push(COPY.overPerProject(p.name, n, limits.prompts_per_project));
    }
  }
  if (limits.prompts_total !== null && promptCount > limits.prompts_total) overLimit.push(COPY.overTotal(promptCount, limits.prompts_total));

  return (
    <div className="space-y-3 text-[13px] text-fg-2">
      <p>{COPY.intro(plan, fmtChangeDate(data.effective_at, timeZone))}</p>
      <p className="text-muted">{data.choice ? COPY.choiceNote(fmtChangeDate(data.choice.chosen_at, timeZone)) : COPY.defaultNote}</p>
      <p className="font-medium text-fg" aria-live="polite">
        {COPY.projectsCount(keptProjects.size, limits.projects_keepable)} · {COPY.promptsCount(promptCount, limits.prompts_total)}
        {limits.prompts_per_project !== null && <span className="font-normal text-fg-2"> {COPY.perProject(limits.prompts_per_project)}</span>}
      </p>
      {heldSlots > 0 && limits.projects !== null && <p className="text-muted">{COPY.heldSlots(heldSlots, limits.projects)}</p>}
      {data.projects.length === 0 ? (
        <p className="rounded-md border border-border p-2">{COPY.noProjects}</p>
      ) : (
        <ul className="max-h-[50vh] space-y-2 overflow-y-auto rounded-md border border-border p-2">
          {data.projects.map((p) => {
            const kept = keptProjects.has(p.id);
            const projectFull = limits.prompts_per_project !== null && inProject(p.id) >= limits.prompts_per_project;
            return (
              <li key={p.id} className="rounded-md bg-surface-2 px-2 py-1.5">
                <div className="flex flex-wrap items-center gap-x-2">
                  <label className="flex items-center gap-2 font-medium text-fg">
                    <input type="checkbox" checked={kept} disabled={!kept && projectsFull} onChange={() => toggleProject(p.id)} />
                    {p.name}
                  </label>
                  <span className="text-[12px] text-muted">
                    {p.paused_by_downgrade ? `${COPY.pausedByPlan} · ` : ""}
                    {p.last_active_at ? COPY.lastActive(fmtChangeDate(p.last_active_at, timeZone) ?? "") : COPY.neverActive}
                  </span>
                </div>
                {p.prompts.length === 0 ? (
                  <p className="ml-6 text-[12px] text-muted">{COPY.noPrompts}</p>
                ) : (
                  <ul className="ml-6 mt-1 space-y-0.5">
                    {p.prompts.map((q) => {
                      const on = keptPrompts.has(q.id);
                      return (
                        <li key={q.id} className="flex flex-wrap items-center gap-x-2">
                          <label className="flex min-w-0 items-center gap-2">
                            <input type="checkbox" checked={on} disabled={!on && (!kept || projectFull || totalFull)} onChange={() => togglePrompt(q.id)} />
                            <span className="min-w-0 break-words">{q.text}</span>
                          </label>
                          <span className="text-[12px] text-muted">{q.paused_by_downgrade ? COPY.pausedByPlan : q.last_active_at ? COPY.lastActive(fmtChangeDate(q.last_active_at, timeZone) ?? "") : COPY.neverActive}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {overLimit.length > 0 && (
        <div role="alert" className="rounded-md bg-surface-2 px-3 py-2 text-fg">
          <p>{COPY.overLimit}</p>
          <ul className="ml-4 list-disc">
            {overLimit.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      {saveError && (
        <p role="alert" className="rounded-md bg-surface-2 px-3 py-2 text-fg">
          {saveError}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        <Button onClick={close} disabled={save.isPending}>
          {COPY.cancel}
        </Button>
        <Button onClick={() => set({ projects: new Set(data.default.project_ids), prompts: new Set(data.default.prompt_ids) })} disabled={save.isPending}>
          {COPY.reset}
        </Button>
        <Button variant="primary" onClick={() => save.mutate(body())} disabled={save.isPending || overLimit.length > 0}>
          {COPY.save}
        </Button>
      </div>
    </div>
  );
}
