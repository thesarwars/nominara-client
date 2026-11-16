"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ConvertPrefill } from "@/lib/api/pending";
import { ApiError, unwrap } from "@/lib/api/errors";
import { listProjects } from "@/lib/api/projects";
import { convertRun } from "@/lib/api/tools";
import { getWorkspaceSummary } from "@/lib/api/workspaces";
import { fmtInt } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { entNumber } from "@/lib/session";
import { emitFunnel } from "@/lib/tools/funnel";
import { useShell } from "@/components/shell/useShell";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Overlay";

const input = "h-8 w-full rounded-md border border-line bg-surface px-2.5 text-ui text-fg focus:border-primary focus:outline-none";

/**
 * One conversion contract for every tool (FR-TL-09): pre-filled, states the project slot and the
 * prompt slots it uses, and that tracking afterwards costs 0 credits. At the cap the add-on or
 * upgrade choice renders here, in place (FR-SCAN-01g).
 */
export function ConvertModal({ open, onOpenChange, runId, toolKey, prefill }: { open: boolean; onOpenChange: (o: boolean) => void; runId: string; toolKey: string; prefill: ConvertPrefill }) {
  const router = useRouter();
  const qc = useQueryClient();
  const { ws, ents } = useShell();
  const [name, setName] = useState(prefill.project_name);
  const [url, setUrl] = useState(prefill.root_url ?? "");
  /**
   * One Idempotency-Key per user action (STORY-078): minted on the first submit and reused when the SAME submit is retried
   * (a dropped response, a double click); editing a field is a different action, so it mints a fresh one.
   */
  const actionKey = useRef<string | null>(null);
  // One funnel event per opening of the one modal, whichever tool opened it (FR-TL-09).
  // The ref makes it per opening: StrictMode's second effect run and a toolKey change while open do not emit again.
  const announced = useRef(false);
  useEffect(() => {
    if (!open) announced.current = false;
    else if (!announced.current) {
      announced.current = true;
      emitFunnel({ name: "tool_convert_opened", tool_key: toolKey });
    }
  }, [open, toolKey]);
  const summary = useQuery({ queryKey: qk.summary(ws ?? ""), queryFn: async () => unwrap(await getWorkspaceSummary(ws!)), enabled: open && !!ws });
  const projectsMax = entNumber(ents.data, "projects.max");
  const promptsMax = entNumber(ents.data, "prompts.max_total");
  const freePrompts = entNumber(ents.data, "prompts.free_at_creation") ?? 0;
  const projectsLeft = projectsMax === null || !summary.data ? null : projectsMax - summary.data.health.projects_used;
  const promptsLeft = promptsMax === null || !summary.data ? null : promptsMax - summary.data.health.prompts_used;
  const convert = useMutation({
    mutationFn: async () => unwrap(await convertRun(runId, { name: name.trim(), root_url: url.trim() }, (actionKey.current ??= `convert-${runId}-${crypto.randomUUID()}`))),
    onSuccess: async (r) => {
      const list = await listProjects();
      const slug = list.ok ? list.data.find((p) => p.id === r.project_id)?.slug : undefined;
      qc.invalidateQueries({ queryKey: qk.projects(ws ?? "") });
      qc.invalidateQueries({ queryKey: qk.summary(ws ?? "") });
      router.push(`/p/${slug ?? r.project_id}/overview?onboarding=first-results`);
    },
  });
  const atCap = convert.error instanceof ApiError && convert.error.problem.code === "entitlement_exceeded";

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Track this properly" description="Scheduled answers, trend history, AUX audit, displacement diagnosis, GEO Insights and tasks — on your included schedule.">
      <form
        className="space-y-3 text-ui"
        onSubmit={(e) => {
          e.preventDefault();
          convert.mutate();
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-fg-2">Project name</span>
            <input value={name} onChange={(e) => { actionKey.current = null; setName(e.target.value); }} required className={input} />
          </label>
          <label className="block">
            <span className="mb-1 block text-fg-2">Website</span>
            <input value={url} onChange={(e) => { actionKey.current = null; setUrl(e.target.value); }} required type="url" placeholder="https://" className={input} />
          </label>
        </div>
        <label className="block">
          <span className="mb-1 block text-fg-2">Competitors</span>
          <input value={prefill.competitors.join(", ")} readOnly aria-describedby="convert-competitors-note" className={input} />
          <span id="convert-competitors-note" className="mt-1 block text-xs/inherit text-muted">
            Carried over from this run as it was saved.
          </span>
        </label>
        {prefill.engines && prefill.engines.length > 0 && (
          <label className="block">
            <span className="mb-1 block text-fg-2">Engines in this run</span>
            <input value={prefill.engines.join(", ")} readOnly aria-describedby="convert-engines-note" className={input} />
            <span id="convert-engines-note" className="mt-1 block text-xs/inherit text-muted">
              For reference only. The project tracks the engines on your plan.
            </span>
          </label>
        )}
        {prefill.prompts.length > 0 && (
          <div>
            <p className="mb-1 text-fg-2">First prompts (carried over, not charged again)</p>
            <ul className="list-disc pl-5 text-fg">
              {prefill.prompts.slice(0, 5).map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </div>
        )}
        <p className="rounded-md bg-info-bg px-3 py-2 text-info">
          Uses 1 {projectsLeft !== null ? `of your ${fmtInt(projectsLeft)} remaining project slots` : "project slot"} and {fmtInt(Math.max(freePrompts, prefill.prompts.length))}{" "}
          {promptsLeft !== null ? `of your ${fmtInt(promptsLeft)} remaining prompt slots` : "prompt slots"}. Tracking it afterwards costs 0 credits.
        </p>
        {atCap ? (
          <div role="alert" className="space-y-2 rounded-md border border-line p-3">
            <p className="font-medium text-fg">{(convert.error as ApiError).message}</p>
            <div className="flex flex-wrap gap-2">
              <Link href="/settings/plan#addons" className="inline-flex h-8 items-center gap-1 rounded-md border border-line px-3 font-medium text-fg-2 hover:bg-surface-2">
                Add a project — includes its own prompt slots <Icon name="arrowRight" size={12} />
              </Link>
              <Link href="/settings/plan" className="inline-flex h-8 items-center gap-1 rounded-md border border-line px-3 font-medium text-fg-2 hover:bg-surface-2">
                Upgrade <Icon name="arrowRight" size={12} />
              </Link>
            </div>
          </div>
        ) : convert.isError ? (
          <p role="alert" className="text-critical">
            {convert.error.message}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={convert.isPending || !name.trim() || !url.trim()}>
            Create project
          </Button>
        </div>
      </form>
    </Modal>
  );
}
