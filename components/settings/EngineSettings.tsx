"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { unwrap } from "@/lib/api/errors";
import { getEngineStatus } from "@/lib/api/engines";
import type { ProjectEngineOverride, ProjectEngines } from "@/lib/api/contract";
import { getProjectEngines, updateProjectEngines } from "@/lib/api/projects";
import { ENGINE_COPY } from "@/lib/copy/metrics";
import { engineLabel } from "@/lib/engines";
import { useCan } from "@/lib/permissions/useCan";
import { qk } from "@/lib/query/keys";
import { useToasts } from "@/components/feedback/toast";
import { useShell } from "@/components/shell/useShell";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { PermissionReason, reasonId } from "@/components/ui/PermissionReason";
import { Select } from "@/components/ui/Select";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { field, Section } from "./SettingsShell";

type Draft = { status: "" | "on" | "off"; weight: string; samples: string };
const BLANK: Draft = { status: "", weight: "", samples: "" };

/** The overrides the operator changed, or the first thing wrong with them. Untouched engines are never sent. */
export function overridesFrom(drafts: Record<string, Draft>): { ok: true; engines: ProjectEngineOverride[] } | { ok: false; message: string } {
  const engines: ProjectEngineOverride[] = [];
  for (const [engine_key, d] of Object.entries(drafts)) {
    const entry: ProjectEngineOverride = { engine_key };
    if (d.status) entry.enabled = d.status === "on";
    if (d.weight.trim() !== "") {
      const w = Number(d.weight);
      if (!(w > 0 && w <= 5))
        return {
          ok: false,
          message: `${engineLabel(engine_key)}: ${ENGINE_COPY.weightRange}`,
        };
      entry.weight = w;
    }
    if (d.samples.trim() !== "") {
      const n = Number(d.samples);
      if (!(Number.isInteger(n) && n >= 1 && n <= 5))
        return {
          ok: false,
          message: `${engineLabel(engine_key)}: ${ENGINE_COPY.samplesRange}`,
        };
      entry.sample_count = n;
    }
    if (Object.keys(entry).length > 1) engines.push(entry);
  }
  return { ok: true, engines };
}

function ProjectEngineRow({ project, ws, engineKeys }: { project: { id: string; name: string }; ws: string; engineKeys: string[] }) {
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const can = useCan("project:update", { projectId: project.id });
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [invalid, setInvalid] = useState<string | null>(null);
  // The save's answer stands in only until a read newer than the save lands: after that the read is the truth, and `saved` must not shadow it.
  const [savedAnswer, setSaved] = useState<{ engines: ProjectEngines; readAt: number } | null>(null);
  const [open, setOpen] = useState(false);
  const read = useQuery({
    queryKey: qk.projectEngines(ws, project.id),
    queryFn: async () => unwrap(await getProjectEngines(project.id)),
    enabled: open,
  });
  const set = (k: string, patch: Partial<Draft>) => {
    setInvalid(null);
    setDrafts((d) => ({ ...d, [k]: { ...(d[k] ?? BLANK), ...patch } }));
  };
  const parsed = overridesFrom(drafts);
  const changed = Object.values(drafts).some((d) => d.status || d.weight.trim() || d.samples.trim());
  const save = useMutation({
    mutationFn: async (engines: ProjectEngineOverride[]) => unwrap(await updateProjectEngines(project.id, engines)),
    onSuccess: (r) => {
      setSaved({ engines: r, readAt: qc.getQueryState(qk.projectEngines(ws, project.id))?.dataUpdatedAt ?? 0 });
      setDrafts({});
      void qc.invalidateQueries({
        queryKey: qk.projectEngines(ws, project.id),
      });
      // Weights move the blended score and a disabled engine stops being captured: what reads these refetches.
      void qc.invalidateQueries({ queryKey: qk.scorecards(ws, project.id) });
      push({ title: `Engines saved for ${project.name}` });
    },
    onError: (e: Error) => setInvalid(e.message),
  });
  const reason = `eng-perm-${project.id}`;
  const panel = `eng-panel-${project.id}`;
  const overridden = new Set((read.data?.overrides ?? []).map((o) => o.engine_key));
  const saved = savedAnswer && read.dataUpdatedAt === savedAnswer.readAt ? savedAnswer.engines : null;
  const effective = saved?.engines ?? read.data?.engines ?? null;
  return (
    <li className="space-y-2" aria-label={`Engines for ${project.name}`}>
      <div className="flex items-center gap-2">
        <p className="text-ui font-medium text-fg">{project.name}</p>
        <Button size="sm" variant="secondary" aria-expanded={open} aria-controls={panel} aria-label={`${open ? "Hide" : "Show"} engines for ${project.name}`} onClick={() => setOpen((v) => !v)}>
          <Icon name={open ? "chevronDown" : "chevronRight"} size={13} /> {open ? "Hide" : "Show"}
        </Button>
      </div>
      <div id={panel} className="space-y-2">
        {open && (
          <>
            {read.isError && <ErrorState message="The saved engine settings didn’t load." onRetry={() => void read.refetch()} />}
            {read.isLoading && <Skeleton className="h-24 w-full" />}
            <ul className="divide-y divide-line rounded-lg border border-line text-ui">
              {engineKeys.map((k) => {
                const d = drafts[k] ?? BLANK;
                const label = engineLabel(k);
                return (
                  <li key={k} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
                    <span className="min-w-28 font-medium text-fg">{label}</span>
                    <Select aria-label={`${label} status`} value={d.status} onChange={(e) => set(k, { status: e.target.value as Draft["status"] })} disabled={!can.allowed}>
                      <option value="">Leave as is</option>
                      <option value="on">On</option>
                      <option value="off">Off</option>
                    </Select>
                    <input aria-label={`${label} weight`} inputMode="decimal" placeholder="Weight" value={d.weight} onChange={(e) => set(k, { weight: e.target.value })} disabled={!can.allowed} className={`${field} w-24`} />
                    <input aria-label={`${label} samples`} inputMode="numeric" placeholder="Samples" value={d.samples} onChange={(e) => set(k, { samples: e.target.value })} disabled={!can.allowed} className={`${field} w-24`} />
                  </li>
                );
              })}
            </ul>
            <p className="text-xs/inherit text-muted">{ENGINE_COPY.notShown}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="primary"
                disabled={!can.allowed || !changed || save.isPending}
                aria-describedby={reasonId(can, reason)}
                onClick={() => {
                  if (!parsed.ok) return setInvalid(parsed.message);
                  save.mutate(parsed.engines);
                }}
              >
                Save engines for {project.name}
              </Button>
              <PermissionReason id={reason} can={can} />
            </div>
            {invalid && (
              <p role="alert" className="text-xs/inherit text-critical">
                {invalid}
              </p>
            )}
            {effective && (
              <ul aria-label={`Effective engines for ${project.name}`} className="space-y-0.5 text-xs/inherit text-muted">
                {effective.map((e) => (
                  <li key={e.engine_key}>
                    {e.display_name}: {e.enabled ? "on" : "off"}, weight {e.weight}, {e.sample_count} sample
                    {e.sample_count === 1 ? "" : "s"}
                    {!saved && ` · ${overridden.has(e.engine_key) ? ENGINE_COPY.savedOverride : ENGINE_COPY.isDefault}`}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </li>
  );
}

/** Per-project engine overrides (PUT /v1/projects/{id}/engines): on or off, blend weight, samples per run. */
export function EngineSettings() {
  const { ws, projects } = useShell();
  const catalog = useQuery({
    queryKey: qk.engineStatus(ws ?? ""),
    queryFn: async () => unwrap(await getEngineStatus()),
  });
  const list = projects.data ?? [];
  return (
    <Section title="Engines per project" subtitle="Which engines a project measures, how much each counts in the blended score, and how many samples a run takes">
      {projects.isLoading || catalog.isLoading ? (
        <Skeleton className="h-32 w-full" />
      ) : catalog.isError ? (
        <ErrorState message="The engine list didn’t load." onRetry={() => void catalog.refetch()} />
      ) : list.length === 0 ? (
        <p className="text-ui text-muted">No projects yet. Engines are set per project once one exists.</p>
      ) : (
        <ul className="space-y-5">
          {list.map((p) => (
            <ProjectEngineRow key={p.id} project={p} ws={ws ?? ""} engineKeys={(catalog.data?.engines ?? []).map((e) => e.engine_key)} />
          ))}
        </ul>
      )}
    </Section>
  );
}
