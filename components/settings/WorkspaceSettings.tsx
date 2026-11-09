"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError, unwrap } from "@/lib/api/errors";
import { deleteWorkspace, updateWorkspace } from "@/lib/api/settings";
import { RETENTION_COPY, WORKSPACE_DELETE_COPY } from "@/lib/copy/metrics";
import { fmtDate } from "@/lib/format";
import { qk } from "@/lib/query/keys";
import { ent, useWorkspaceDetail } from "@/lib/session";
import { useToasts } from "@/components/feedback/toast";
import { useCan } from "@/lib/permissions/useCan";
import { useShell } from "@/components/shell/useShell";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Overlay";
import { StepUpDialog } from "./StepUpDialog";
import { PermissionReason, reasonId } from "@/components/ui/PermissionReason";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/States";
import { field, Section } from "./SettingsShell";

const ZONES = ["America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "Europe/London", "Europe/Berlin", "Asia/Dhaka", "Asia/Singapore", "Australia/Sydney", "UTC"];
const DEFAULT_WEIGHTS = [
  ["Presence", "40%"],
  ["Share of voice", "25%"],
  ["Owned-citation share", "20%"],
  ["Sentiment quality", "15%"],
];

class StaleWorkspace extends Error {
  constructor() {
    super("The workspace changed since it was loaded.");
  }
}

/** Workspace (FR-SET-01): region and deletion are one-way; deletion needs a typed confirmation. */
export function WorkspaceSettings() {
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const { ws, ents, me } = useShell();
  // STORY-019 AC1: the matrix decides (workspace:delete), with its reason and its step-up expectation.
  const canDelete = useCan("workspace:delete");
  const key = qk.workspace(ws ?? "");
  // The ETag travels with the row: the PATCH must echo it as If-Match, or the API refuses the save.
  const w = useWorkspaceDetail(ws);
  const [name, setName] = useState<string | null>(null);
  const [tz, setTz] = useState<string | null>(null);
  const [del, setDel] = useState(false);
  const [typed, setTyped] = useState("");
  const [stepUp, setStepUp] = useState<string[] | null>(null);
  const save = useMutation({
    mutationFn: async () => {
      const r = await updateWorkspace(ws!, { name: name ?? undefined, timezone: tz ?? undefined }, w.data?.etag);
      if (!r.ok && r.error.code === "conflict") throw new StaleWorkspace();
      return { detail: unwrap(r), etag: r.ok ? r.etag : undefined };
    },
    onSuccess: (d) => {
      qc.setQueryData(key, d);
      qc.invalidateQueries({ queryKey: qk.me() });
      setName(null);
      setTz(null);
      push({ title: "Workspace saved" });
    },
    onError: (e: Error) => {
      if (e instanceof StaleWorkspace) {
        // Someone else saved first: load their version and keep this user's edits in the form to re-apply.
        void qc.invalidateQueries({ queryKey: key });
        push({ title: "Workspace changed elsewhere", body: "The latest version is loaded. Check your changes and save again.", tone: "critical" });
        return;
      }
      push({ title: "Couldn't save", body: e.message, tone: "critical" });
    },
  });
  const remove = useMutation({
    mutationFn: async () => unwrap(await deleteWorkspace(ws!, typed)),
    onSuccess: () => {
      // Scheduling deletion changes the row (status, deletion_scheduled_at) and its ETag: read it again.
      void qc.invalidateQueries({ queryKey: key });
      setStepUp(null);
      setDel(false);
    },
    onError: (e: Error) => {
      if (e instanceof ApiError && e.problem.code === "step_up_required") {
        const methods = (e.problem.details as { methods?: string[] } | undefined)?.methods;
        // The step-up dialog is a modal of its own: close this one first (the typed slug is kept) and come back if it is cancelled.
        setDel(false);
        return setStepUp(methods?.length ? methods : ["email_otp"]);
      }
      push({ title: "Couldn't delete", body: e.message, tone: "critical" });
    },
  });
  if (!w.data) return <Skeleton className="h-64 w-full" />;
  const d = w.data.detail;
  const dirty = (name !== null && name !== d.name) || (tz !== null && tz !== d.timezone);
  const raw = ent(ents.data, "retention.raw_captures_days");
  const rollups = ent(ents.data, "retention.rollups_days");
  return (
    <>
      {d.deletion_scheduled_at && (
        <p role="alert" className="rounded-md bg-critical-bg px-3 py-2 text-ui text-critical">
          This workspace will be deleted on {fmtDate(d.deletion_scheduled_at, d.timezone)}. Contact support before then to keep it.
        </p>
      )}
      <Section title="General">
        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <label className="block text-ui">
            <span className="mb-1 block text-fg-2">Name</span>
            <input value={name ?? d.name} onChange={(e) => setName(e.target.value)} maxLength={80} className={field} />
          </label>
          <label className="block text-ui">
            <span className="mb-1 block text-fg-2">Slug</span>
            <input value={d.slug} disabled className={field} />
          </label>
          <label className="block text-ui">
            <span className="mb-1 block text-fg-2">Timezone — dates and daily rollups use it</span>
            <Select value={tz ?? d.timezone} onChange={(e) => setTz(e.target.value)} className="w-full">
              {[...new Set([d.timezone, ...ZONES])].map((z) => (
                <option key={z}>{z}</option>
              ))}
            </Select>
          </label>
          <label className="block text-ui">
            <span className="mb-1 block text-fg-2">Data region — fixed at creation</span>
            <input value={d.region === "eu-central-1" ? "EU (Frankfurt)" : "US (N. Virginia)"} disabled className={field} />
          </label>
          <div className="sm:col-span-2">
            <Button type="submit" variant="primary" size="sm" disabled={!dirty || save.isPending}>
              Save changes
            </Button>
          </div>
        </form>
      </Section>
      <Section title="Retention" subtitle="Set by your plan">
        <p className="text-ui text-fg-2">
          Raw answers are kept {typeof raw === "number" ? `${raw} days` : String(raw ?? "—")}; daily rollups {typeof rollups === "number" ? `${rollups} days` : String(rollups ?? "—").replace(/_/g, " ")}. {RETENTION_COPY.behaviour}
        </p>
      </Section>
      <Section title="Scoring weights" subtitle="Visibility Score composition">
        <ul className="grid gap-2 text-ui sm:grid-cols-4">
          {DEFAULT_WEIGHTS.map(([k, v]) => (
            <li key={k} className="rounded-md border border-line px-3 py-2">
              <span className="block text-xs/inherit text-muted">{k}</span>
              <span className="tnum font-semibold text-fg">{v}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs/inherit text-muted">Custom weights are an Enterprise setting; when set, they are shown here and stamped into every export.</p>
      </Section>
      <Section title="Delete workspace" subtitle="Removes every project, answer and report after a 30-day grace period">
        <p className="mb-2 text-ui text-fg-2">{WORKSPACE_DELETE_COPY.billing}</p>
        <Button size="sm" variant="danger" onClick={() => setDel(true)} disabled={!!d.deletion_scheduled_at || !canDelete.allowed} aria-describedby={reasonId(canDelete, "delete-perm-reason")}>
          Delete workspace…
        </Button>
        <PermissionReason id="delete-perm-reason" can={canDelete} className="ml-2" />
      </Section>
      <Modal open={del} onOpenChange={setDel} title="Delete this workspace?" description="This cannot be undone after the grace period.">
        <form
          className="space-y-3 text-ui"
          onSubmit={(e) => {
            e.preventDefault();
            remove.mutate();
          }}
        >
          <p className="rounded-md bg-surface-2 px-3 py-2 text-fg-2">
            {WORKSPACE_DELETE_COPY.billing} {WORKSPACE_DELETE_COPY.grace}
          </p>
          <label htmlFor="del-slug" className="block text-fg-2">
            Type <span className="font-mono text-fg">{d.slug}</span> to confirm.{canDelete.stepUp && " You may be asked to sign in again."}
          </label>
          <input id="del-slug" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className={field} />
          <div className="flex justify-end gap-2">
            <Button onClick={() => setDel(false)}>Cancel</Button>
            <Button type="submit" variant="danger" disabled={typed !== d.slug || remove.isPending}>
              Delete workspace
            </Button>
          </div>
        </form>
      </Modal>
      {stepUp && <StepUpDialog open methods={stepUp} ws={ws ?? ""} email={me.data?.user?.email} onVerified={() => remove.mutate()} onCancel={() => {
        setStepUp(null);
        setDel(true);
      }} />}
    </>
  );
}
