"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError, unwrap } from "@/lib/api/errors";
import { disconnectGsc, getGscCorrelation, startGscOauth, syncGsc } from "@/lib/api/gsc";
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

const box = "flex flex-wrap items-start justify-between gap-x-4 gap-y-3 rounded-md border border-line px-3 py-3 text-ui";

/**
 * Disconnect and manual sync address a connection by id. No route served for a project returns that id
 * (the connect callback does, to the browser), so the settings row passes null and both controls are
 * disabled with the reason; they work as soon as an id is supplied.
 */
export function GscActions({ connectionId, projectId, ws }: { connectionId: string | null; projectId: string; ws: string }) {
  const qc = useQueryClient();
  const can = useCan("workspace:update", { projectId });
  const [confirmOff, setConfirmOff] = useState(false);
  const [queued, setQueued] = useState(false);
  const push = useToasts((s) => s.push);
  const refresh = () => qc.invalidateQueries({ queryKey: ["ws", ws, "project", projectId, "gsc"] });
  const disconnect = useMutation({ mutationFn: async () => unwrap(await disconnectGsc(connectionId ?? "")), onSuccess: refresh, onError: (e: Error) => push({ title: "Couldn't disconnect", body: e.message, tone: "critical" }) });
  const sync = useMutation({
    mutationFn: async () => unwrap(await syncGsc(connectionId ?? "")),
    onSuccess: () => setQueued(true),
    onError: (e: Error) => push({ title: "Couldn't queue the sync", body: e.message, tone: "critical" }),
  });
  const why = `gsc-why-${projectId}`;
  const blocked = connectionId === null;
  const describedBy = blocked ? why : reasonId(can, `gsc-perm-${projectId}`);
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => sync.mutate()} disabled={blocked || !can.allowed || sync.isPending} aria-describedby={describedBy}>
          <Icon name="refresh" size={13} /> Sync now · {GSC_COPY.free}
        </Button>
        <Button size="sm" variant="secondary" className="text-critical!" onClick={() => setConfirmOff(true)} disabled={blocked || !can.allowed || disconnect.isPending} aria-describedby={describedBy}>
          Disconnect
        </Button>
      </div>
      {blocked && (
        <span id={why} className="max-w-xs text-right text-2xs text-muted">
          {GSC_COPY.noConnectionId}
        </span>
      )}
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
    </div>
  );
}

/** One project's Search Console state (FR-SET-06): status from the correlation read, connect through Google's consent page. */
export function GscProjectRow({ project, ws, tz, email }: { project: RowProject; ws: string; tz: string; email?: string }) {
  const can = useCan("workspace:update", { projectId: project.id });
  const push = useToasts((s) => s.push);
  const status = useQuery({ queryKey: qk.gscCorrelation(ws, project.id, "30d"), queryFn: async () => unwrap(await getGscCorrelation(project.id, "30d")) });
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

  const s = status.data;
  const reconnect = !!s && s.connected && (s.health_status === "unauthorized" || s.health_status === "revoked");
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
        <input value={value} onChange={(e) => setProperty(e.target.value)} aria-invalid={!!invalid} className="mt-1 block h-8 w-full rounded-md border border-line bg-surface px-2 font-mono text-ui text-fg" />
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
      ) : s && s.connected ? (
        <div className={box}>
          <div className="min-w-0 space-y-1">
            <p className="inline-flex items-center gap-1.5 text-ui text-fg">
              <Icon name={s.health_status === "healthy" ? "check" : "info"} size={13} />
              {GSC_COPY.health[s.health_status ?? "unknown"]}
            </p>
            <p className="text-xs/inherit text-muted">{s.frontier ? `Data through ${fmtDate(s.frontier, tz)}` : "No synced data yet"}</p>
            <p className="max-w-md text-xs/inherit text-muted">{s.frontier_note}</p>
            {reconnect && form("Reconnect")}
          </div>
          <GscActions connectionId={null} projectId={project.id} ws={ws} />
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
