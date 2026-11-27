"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError, unwrap } from "@/lib/api/errors";
import { disconnectGsc, getProjectGscConnection, startGscOauth, syncGsc } from "@/lib/api/gsc";
import { GSC_COPY } from "@/lib/copy/metrics";
import { fmtDate } from "@/lib/format";
import { useCan } from "@/lib/permissions/useCan";
import { qk } from "@/lib/query/keys";
import { useToasts } from "@/components/feedback/toast";
import { StepUpDialog } from "@/components/settings/StepUpDialog";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Overlay";
import { PermissionReason, reasonId } from "@/components/ui/PermissionReason";
import { ErrorState, Skeleton } from "@/components/ui/States";

type RowProject = { id: string; name: string; root_domain: string };

/** What the API accepts: `sc-domain:example.com` or an https:// URL prefix (property type is decided server-side). */
const propertyError = (v: string): string | null => (/^sc-domain:[^\s/]+$/i.test(v) || /^https:\/\/[^\s]+$/i.test(v) ? null : "Enter a Search Console property: sc-domain:example.com or an https:// URL prefix.");

/** Only Google's consent page is ever followed from the API's reply. */
const isGoogleConsent = (u: string): boolean => {
  try {
    const url = new URL(u);
    return url.protocol === "https:" && url.hostname === "accounts.google.com";
  } catch {
    return false;
  }
};

const box = "flex flex-wrap items-start justify-between gap-x-4 gap-y-3 rounded-lg border border-line px-4 py-3 text-ui";

/** Disconnect and manual sync address the connection by the id `GET /projects/{id}/gsc` serves. A step-up requirement re-authenticates and retries once. */
export function GscActions({ connectionId, projectId, ws, email }: { connectionId: string; projectId: string; ws: string; email?: string }) {
  const qc = useQueryClient();
  const can = useCan("workspace:update", { projectId });
  const [confirmOff, setConfirmOff] = useState(false);
  const [queued, setQueued] = useState(false);
  const [stepUp, setStepUp] = useState<{ methods: string[]; retry: "disconnect" | "sync" } | null>(null);
  const push = useToasts((s) => s.push);
  const refresh = () => qc.invalidateQueries({ queryKey: ["ws", ws, "project", projectId, "gsc"] });
  const needsStepUp = (e: Error, retry: "disconnect" | "sync"): boolean => {
    if (!(e instanceof ApiError) || e.problem.code !== "step_up_required") return false;
    const methods = (e.problem.details as { methods?: string[] } | undefined)?.methods;
    setStepUp({ methods: methods?.length ? methods : ["email_otp"], retry });
    return true;
  };
  const disconnect = useMutation({
    mutationFn: async () => unwrap(await disconnectGsc(connectionId)),
    // The attribution read carries `gsc_connected`; a disconnect changes it.
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["ws", ws, "project", projectId, "attribution"] });
      return refresh();
    },
    onError: (e: Error) => needsStepUp(e, "disconnect") || push({ title: "Couldn't disconnect", body: e.message, tone: "critical" }),
  });
  const sync = useMutation({
    mutationFn: async () => unwrap(await syncGsc(connectionId)),
    onSuccess: () => setQueued(true),
    onError: (e: Error) => needsStepUp(e, "sync") || push({ title: "Couldn't queue the sync", body: e.message, tone: "critical" }),
  });
  const describedBy = reasonId(can, `gsc-perm-${projectId}`);
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => sync.mutate()} disabled={!can.allowed || sync.isPending} aria-describedby={describedBy}>
          <Icon name="refresh" size={13} /> Sync now · {GSC_COPY.free}
        </Button>
        <Button size="sm" variant="secondary" className="text-critical!" onClick={() => setConfirmOff(true)} disabled={!can.allowed || disconnect.isPending} aria-describedby={describedBy}>
          Disconnect
        </Button>
      </div>
      <PermissionReason id={`gsc-perm-${projectId}`} can={can} />
      {queued && (
        <p role="status" className="text-2xs text-muted">
          Sync queued. New figures appear after Google&apos;s next report is read.
        </p>
      )}
      <Modal open={confirmOff} onOpenChange={setConfirmOff} title="Disconnect Search Console?" description="Synced history is kept.">
        <div className="flex justify-end gap-2 text-ui">
          <Button onClick={() => setConfirmOff(false)}>Cancel</Button>
          <Button
            variant="danger"
            onClick={() => {
              setConfirmOff(false);
              disconnect.mutate();
            }}
          >
            Disconnect
          </Button>
        </div>
      </Modal>
      {stepUp && (
        <StepUpDialog
          open
          methods={stepUp.methods}
          ws={ws}
          email={email}
          onVerified={() => {
            const again = stepUp.retry;
            setStepUp(null);
            if (again === "disconnect") disconnect.mutate();
            else sync.mutate();
          }}
          onCancel={() => setStepUp(null)}
        />
      )}
    </div>
  );
}

/** One project's Search Console state (FR-SET-06): status and connection id from GET /projects/{id}/gsc, connect through Google's consent page. */
export function GscProjectRow({ project, ws, tz, email }: { project: RowProject; ws: string; tz: string; email?: string }) {
  const can = useCan("workspace:update", { projectId: project.id });
  const push = useToasts((s) => s.push);
  const status = useQuery({ queryKey: qk.gscConnection(ws, project.id), queryFn: async () => unwrap(await getProjectGscConnection(project.id)) });
  const [property, setProperty] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<string | null>(null);
  const [stepUp, setStepUp] = useState<string[] | null>(null);
  const value = property ?? `sc-domain:${project.root_domain}`;

  const connect = useMutation({
    mutationFn: async (p: string) => unwrap(await startGscOauth(project.id, p)),
    onSuccess: (r) => {
      setStepUp(null);
      if (isGoogleConsent(r.authorization_url)) window.location.assign(r.authorization_url);
      else push({ title: "Couldn't start Google sign-in", body: "The sign-in address was not Google's, so it was not opened.", tone: "critical" });
    },
    onError: (e: Error) => {
      if (e instanceof ApiError && e.problem.code === "step_up_required") {
        const methods = (e.problem.details as { methods?: string[] } | undefined)?.methods;
        return setStepUp(methods?.length ? methods : ["email_otp"]);
      }
      push({ title: "Couldn't connect", body: e.message, tone: "critical" });
    },
  });
  const submit = () => {
    const err = propertyError(value.trim());
    setInvalid(err);
    if (!err) connect.mutate(value.trim());
  };

  const s = status.data?.connection ?? null;
  const reconnect = !!s && (s.health_status === "unauthorized" || s.health_status === "revoked");
  const form = (label: string) => (
    <form
      className="w-full max-w-md space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <label className="block text-xs/inherit text-muted">
        Search Console property
        <input value={value} onChange={(e) => setProperty(e.target.value)} aria-invalid={!!invalid} className="mt-1 block h-10 w-full rounded-lg border border-line-input bg-surface px-2 font-mono text-ui text-fg" />
      </label>
      {invalid && <p className="text-xs/inherit text-critical">{invalid}</p>}
      <p className="text-xs/inherit text-muted">{GSC_COPY.readOnly}</p>
      <Button size="sm" variant="primary" type="submit" disabled={!can.allowed || connect.isPending} aria-describedby={reasonId(can, `gsc-conn-reason-${project.id}`)}>
        <Icon name="link" size={13} /> {label} · {GSC_COPY.free}
      </Button>
      <PermissionReason id={`gsc-conn-reason-${project.id}`} can={can} className="block" />
    </form>
  );

  return (
    <li className="space-y-2" aria-label={`Search Console for ${project.name}`}>
      <p className="text-ui font-medium text-fg">{project.name}</p>
      {status.isLoading ? (
        <Skeleton className="h-15.5" />
      ) : status.isError ? (
        <ErrorState message="Search Console status didn’t load." onRetry={() => void status.refetch()} />
      ) : s ? (
        <div className={box}>
          <div className="min-w-0 space-y-1">
            <p className="inline-flex items-center gap-1.5 text-ui text-fg">
              <Icon name={s.health_status === "healthy" ? "check" : "info"} size={13} />
              {GSC_COPY.health[s.health_status]}
            </p>
            <p className="text-xs/inherit text-muted">{s.last_sync_date ? `Data through ${fmtDate(s.last_sync_date, tz)}` : "No synced data yet"}</p>
            <p className="max-w-md text-xs/inherit text-muted">{s.frontier_note}</p>
            {reconnect && form("Reconnect")}
          </div>
          <GscActions connectionId={s.id} projectId={project.id} ws={ws} email={email} />
        </div>
      ) : (
        <div className={box}>
          <div className="min-w-0 space-y-1">
            <p className="font-medium text-fg">Not connected</p>
            {form("Connect")}
          </div>
        </div>
      )}
      {stepUp && <StepUpDialog open methods={stepUp} ws={ws} email={email} onVerified={() => connect.mutate(value.trim())} onCancel={() => setStepUp(null)} />}
    </li>
  );
}
