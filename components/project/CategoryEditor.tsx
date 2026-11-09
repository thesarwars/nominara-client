"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError, unwrap } from "@/lib/api/errors";
import { refusalMessage } from "@/lib/api/validation";
import { confirmDiscovery } from "@/lib/api/projects";
import { CATEGORY_COPY } from "@/lib/copy/metrics";
import { qk } from "@/lib/query/keys";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { PermissionReason, reasonId } from "@/components/ui/PermissionReason";
import { useCan } from "@/lib/permissions/useCan";
import { categoryLabel, CategoryPicker, useBusinessCategories } from "./CategoryPicker";

/**
 * Where a project's category is confirmed or changed (STORY-189, decisions 91 and 93). A change is the served override decision
 * (POST /v1/projects/{id}/discovery/confirm), free, and the screen says when it shows in the benchmarks: at the next nightly update, and at most
 * once in 7 days. A 422 names the field it refused. A low-confidence category is marked as needing confirmation, in text and with a glyph.
 */
export function CategoryEditor({ ws, projectId, current, lowConfidence = false, showCurrent = true, onSaved }: { ws: string; projectId: string; current: string | null; lowConfidence?: boolean; /** False where the surrounding screen already names the category and its confidence. */ showCurrent?: boolean; onSaved?: () => void }) {
  const qc = useQueryClient();
  const can = useCan("project:update", { projectId });
  const categories = useBusinessCategories();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const save = useMutation({
    // Confirming the held low-confidence value is the `accept` decision; choosing a different one is an override.
    mutationFn: async (slug: string) => unwrap(await confirmDiscovery(projectId, { category: slug === current ? { decision: "accept" } : { decision: "override", value: slug } })),
    onSuccess: () => {
      setOpen(false);
      setPicked(null);
      void qc.invalidateQueries({ queryKey: qk.discovery(ws, projectId) });
      void qc.invalidateQueries({ queryKey: qk.benchmark(ws, projectId) });
      void qc.invalidateQueries({ queryKey: qk.projects(ws) });
      onSaved?.();
    },
  });
  const reasonKey = `category-perm-${projectId}`;
  const confirming = lowConfidence && !!current && picked === current;
  const name = categoryLabel(categories.data, current);

  return (
    <div className="space-y-2 text-ui">
      <div className="flex flex-wrap items-center gap-2">
        {showCurrent && (name ? <span className="font-medium text-fg">{name}</span> : <span className="text-fg-2">{CATEGORY_COPY.none}</span>)}
        {lowConfidence && (
          <span title={CATEGORY_COPY.needsConfirmationWhy} className="inline-flex items-center gap-1 rounded bg-warn-bg px-1.5 py-0.5 text-2xs font-medium text-warn">
            <Icon name="alert" size={11} /> {CATEGORY_COPY.needsConfirmation}
          </span>
        )}
        {!open && (
          <>
            <Button size="sm" disabled={!can.allowed} aria-describedby={reasonId(can, reasonKey)} onClick={() => { setPicked(current); setOpen(true); }}>
              {name ? "Change category" : "Choose a category"}
            </Button>
            <PermissionReason id={reasonKey} can={can} />
          </>
        )}
      </div>
      {open && (
        <div className="space-y-2 rounded-md border border-line bg-surface p-3">
          <CategoryPicker value={picked} onChange={setPicked} disabled={save.isPending} />
          <p className="text-xs/inherit text-fg-2">{CATEGORY_COPY.changeTiming}</p>
          {save.isError && (
            <p role="alert" className="text-ui text-critical">
              {save.error instanceof ApiError ? refusalMessage(save.error.problem) : "Couldn’t save that category."}
            </p>
          )}
          <div className="flex gap-2">
            <Button size="sm" variant="primary" disabled={!can.allowed || !picked || (picked === current && !lowConfidence) || save.isPending} onClick={() => picked && save.mutate(picked)}>
              {confirming ? "Confirm category — free" : "Save category — free"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)} disabled={save.isPending}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
