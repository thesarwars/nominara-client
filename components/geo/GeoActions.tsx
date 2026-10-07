"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import type { GeoAction, GeoAnalysisSummary } from "@/lib/api/contract";
import { unwrap } from "@/lib/api/errors";
import { createTask } from "@/lib/api/tasks";
import { engineLabel } from "@/lib/engines";
import { qk } from "@/lib/query/keys";
import { useToasts } from "@/components/feedback/toast";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";

/**
 * Where every analysis ends: a task or an explicit "no action needed" (FR-GEO-01). Tasks carry
 * their engine targeting (FR-GEO-A4d); playbooks and AUX findings are links, never automation.
 */
export function GeoActions({ summary, actions, projectId, ws, base }: { summary: GeoAnalysisSummary; actions: GeoAction[]; projectId: string; ws: string; base: string }) {
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const create = useMutation({
    mutationFn: async (a: GeoAction) => unwrap(await createTask(projectId, { title: a.task_title!, source: { type: "geo", label: `${summary.code} · ${summary.title}`, href: `${base}/geo?analysis=${summary.slug}` } })),
    onSuccess: (t) => {
      qc.invalidateQueries({ queryKey: qk.geoAnalysis(ws, projectId, summary.slug) });
      qc.invalidateQueries({ queryKey: qk.tasks(ws, projectId) });
      push({ title: "Task created", body: t.title, href: `${base}/plan?task=${t.task_id}` });
    },
    onError: (e: Error) => push({ title: "Couldn't create the task", body: e.message, tone: "critical" }),
  });

  if (summary.verdict === "no_action")
    return (
      <p className="flex items-center gap-2 rounded-md bg-ok-bg px-3 py-2 text-[13px] text-ok">
        <Icon name="check" size={14} /> No action needed — this analysis found nothing to fix.
      </p>
    );
  if (!actions.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {actions.map((a) =>
        a.task_id ? (
          <Link key={a.label} href={`${base}/plan?task=${a.task_id}`} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line px-3 text-[13px] font-medium text-fg-2 hover:bg-surface-2">
            <Icon name="check" size={13} className="text-ok" /> {a.label} · task <Icon name="arrowRight" size={12} />
          </Link>
        ) : a.href ? (
          <Link key={a.label} href={`${base}/${a.href}`} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line px-3 text-[13px] font-medium text-fg-2 hover:bg-surface-2">
            {a.label} <Icon name="arrowRight" size={12} />
          </Link>
        ) : a.task_title ? (
          <Button key={a.label} size="sm" variant="primary" disabled={create.isPending} onClick={() => create.mutate(a)} title={a.task_title}>
            <Icon name="plus" size={13} /> {a.label}
            {a.engines.length > 0 && <span className="font-normal opacity-80">· {a.engines.map((e) => engineLabel(e)).join(", ")}</span>}
          </Button>
        ) : null,
      )}
    </div>
  );
}
