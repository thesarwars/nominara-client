"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useSyncExternalStore } from "react";
import { ApiError, unwrap } from "@/lib/api/errors";
import { listMySessions, listOauthLinks, listPasskeys, renamePasskey, revokeMySession, revokeOtherSessions, revokePasskey, unlinkOauth } from "@/lib/api/settings";
import { fmtDate, fmtDateTime, fmtUtc } from "@/lib/format";
import type { MySession } from "@/lib/api/contract";
import { ErrorState, Skeleton } from "@/components/ui/States";
import { useToasts } from "@/components/feedback/toast";
import { useShell } from "@/components/shell/useShell";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { passkeyAddOptions, passkeyAddVerify, passkeyCreateCredential, passkeyCreateSupported } from "@/components/onboarding/authClient";
import { Modal } from "@/components/ui/Overlay";
import { field, Section } from "./SettingsShell";
import { StepUpDialog } from "./StepUpDialog";
import { useWorkspaceTimezone } from "@/lib/session";

const noopSubscribe = () => () => {};

const DEVICE: Record<string, string> = { desktop: "Desktop", mobile: "Mobile", tablet: "Tablet" };
/** "Chrome on macOS", or "Unknown device" when the user agent was absent or not recognised. Never an IP: the API sends none. */
const sessionTitle = (x: MySession) => (x.browser && x.os ? `${x.browser} on ${x.os}` : (x.browser ?? x.os ?? "Unknown device"));

const PROVIDER: Record<string, string> = { google: "Google", github: "GitHub", microsoft: "Microsoft" };

/** Your own sign-in methods (contract: /me/passkeys, /me/oauth). Key material is never shown. */
export function SecuritySettings() {
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const { me, ws } = useShell();
  const tz = useWorkspaceTimezone();
  const passkeys = useQuery({ queryKey: ["me", "passkeys"], queryFn: async () => unwrap(await listPasskeys()) });
  const oauth = useQuery({ queryKey: ["me", "oauth"], queryFn: async () => unwrap(await listOauthLinks()) });
  const err = (e: Error) => push({ title: "Couldn't remove it", body: e.message, tone: "critical" });
  const supported = useSyncExternalStore(noopSubscribe, passkeyCreateSupported, () => null); // null on the server: no hydration mismatch
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState<{ text: string; quiet: boolean } | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; label: string } | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; label: string; error: string | null } | null>(null);
  const [stepUp, setStepUp] = useState<{ methods: string[]; then: () => void } | null>(null);
  const stepUpMethods = (e: { details?: Record<string, unknown> }) => {
    const m = (e.details as { methods?: string[] } | undefined)?.methods;
    return m?.length ? m : ["email_otp"];
  };

  /** Options (step-up, retried once) -> browser prompt -> verify -> refresh. Cancelling is quiet; failures are plain words. */
  const addPasskey = async (retried = false) => {
    setAdding(true);
    setNote(null);
    try {
      const o = await passkeyAddOptions();
      if (!o.ok) {
        if (o.error.code === "step_up_required" && !retried) return setStepUp({ methods: stepUpMethods(o.error), then: () => void addPasskey(true) });
        return setNote({ text: o.error.code === "step_up_required" ? "We couldn’t confirm it’s you. Try again." : o.error.message, quiet: false });
      }
      const c = await passkeyCreateCredential(o.data.options);
      if (!c.ok) return setNote({ text: c.error.message, quiet: c.error.code === "passkey_cancelled" });
      const v = await passkeyAddVerify(o.data.ceremony_id, c.response);
      if (!v.ok) return setNote({ text: v.error.message, quiet: false });
      await qc.invalidateQueries({ queryKey: ["me", "passkeys"] });
      push({ title: "Passkey added" });
    } finally {
      setAdding(false);
    }
  };

  const revoke = useMutation({
    mutationFn: async (v: { id: string; retried?: boolean }) => unwrap(await revokePasskey(v.id)),
    onSuccess: () => {
      push({ title: "Passkey removed" });
      return qc.invalidateQueries({ queryKey: ["me", "passkeys"] });
    },
    onError: (e: Error, v) => {
      if (e instanceof ApiError && e.problem.code === "step_up_required" && !v.retried) return setStepUp({ methods: stepUpMethods(e.problem), then: () => revoke.mutate({ id: v.id, retried: true }) });
      if (e instanceof ApiError && e.status === 409) return push({ title: "Couldn't remove it", body: "This is your only passkey, so it can’t be removed. Add another passkey first.", tone: "critical" });
      err(e);
    },
  });
  const rename = useMutation({
    mutationFn: async (v: { id: string; label: string }) => unwrap(await renamePasskey(v.id, v.label)),
    onSuccess: () => {
      setRenaming(null);
      push({ title: "Passkey renamed" });
      return qc.invalidateQueries({ queryKey: ["me", "passkeys"] });
    },
    onError: (e: Error) => setRenaming((r) => (r ? { ...r, error: e instanceof ApiError && e.status === 403 ? "That passkey isn’t on your account any more. Refresh and try again." : "We couldn’t rename it. Try again." } : r)),
  });
  const unlink = useMutation({ mutationFn: async (p: "google" | "github" | "microsoft") => unwrap(await unlinkOauth(p)), onSuccess: () => qc.invalidateQueries({ queryKey: ["me", "oauth"] }), onError: err });
  const sessions = useQuery({ queryKey: ["me", "sessions"], queryFn: async () => unwrap(await listMySessions()) });
  const [confirmOne, setConfirmOne] = useState<MySession | null>(null);
  /** STORY-096 AC7: one session. Fresh step-up (the dialog, then the same call once). Ending the CURRENT session is a logout: on to sign-in. */
  const revokeOne = useMutation({
    mutationFn: async (v: { session: MySession; retried?: boolean }) => unwrap(await revokeMySession(v.session.id)),
    onSuccess: (_r, v) => {
      // The session is gone server-side but this browser still holds its cookies: clear them through the app's logout (it answers 200 for a dead session), then sign in.
      if (v.session.current) return void fetch("/api/auth/logout", { method: "POST" }).finally(() => window.location.assign("/sign-in"));
      push({ title: "Session signed out" });
      return qc.invalidateQueries({ queryKey: ["me", "sessions"] });
    },
    onError: (e: Error, v) => {
      if (e instanceof ApiError && e.problem.code === "step_up_required") {
        if (!v.retried) return setStepUp({ methods: stepUpMethods(e.problem), then: () => revokeOne.mutate({ session: v.session, retried: true }) });
        return setSessionsNote({ text: "We couldn’t confirm it’s you. Try again.", tone: "error" });
      }
      if (e instanceof ApiError && e.problem.code === "unauthenticated") return window.location.assign("/sign-in");
      if (e instanceof ApiError && e.status === 404) return qc.invalidateQueries({ queryKey: ["me", "sessions"] }); // already gone: the refreshed list is the answer
      setSessionsNote({ text: "We couldn’t sign out that session. Nothing was changed; try again.", tone: "error" });
    },
  });
  const [confirmOthers, setConfirmOthers] = useState(false);
  const [sessionsNote, setSessionsNote] = useState<{ text: string; tone: "ok" | "error" } | null>(null);
  /** Signs out every other session (STORY-018). Needs a fresh step-up: the dialog, then the same call once. A dead session goes to sign-in, not to step-up. */
  const signOutOthers = useMutation({
    mutationFn: async (_v: { retried?: boolean }) => unwrap(await revokeOtherSessions()),
    onSuccess: (r) => {
      const n = r.revoked_count;
      void qc.invalidateQueries({ queryKey: ["me", "sessions"] });
      setSessionsNote({ text: n > 0 ? `Signed out ${n} other ${n === 1 ? "session" : "sessions"}. This browser stays signed in.` : "No other sessions were signed in.", tone: "ok" });
    },
    onError: (e: Error, v) => {
      if (e instanceof ApiError && e.problem.code === "step_up_required") {
        if (!v.retried) return setStepUp({ methods: stepUpMethods(e.problem), then: () => signOutOthers.mutate({ retried: true }) });
        return setSessionsNote({ text: "We couldn’t confirm it’s you. Try again.", tone: "error" });
      }
      if (e instanceof ApiError && e.problem.code === "unauthenticated") return window.location.assign("/sign-in");
      setSessionsNote({ text: "We couldn’t sign out your other sessions. Nothing was changed; try again.", tone: "error" });
    },
  });
  const list = passkeys.data ?? [];
  return (
    <>
      <Section title="Passkeys" subtitle={`Signed in as ${me.data?.user.email ?? ""}`}>
        <ul className="divide-y divide-line rounded-lg border border-line text-ui">
          {list.map((k) => (
            <li key={k.id} className="flex items-center gap-3 px-4 py-2.5">
              <Icon name="key" size={14} className="text-muted" />
              <span className="font-medium text-fg">{k.device_label ?? "Passkey"}</span>
              <span className="text-xs/inherit text-muted">
                added {fmtDate(k.created_at, tz)} · last used {k.last_used_at ? fmtDate(k.last_used_at, tz) : "never"}
              </span>
              <span className="ml-auto flex items-center gap-2">
                {list.length <= 1 && <span className="text-xs/inherit text-muted">Add another passkey before removing this one</span>}
                <Button size="sm" variant="ghost" className="h-8 text-xs/inherit" aria-label={`Rename ${k.device_label ?? "passkey"}`} onClick={() => setRenaming({ id: k.id, label: k.device_label ?? "", error: null })}>
                  Rename
                </Button>
                <Button size="sm" variant="ghost" className="h-8 text-xs/inherit text-critical" disabled={list.length <= 1} aria-label={`Remove ${k.device_label ?? "passkey"}`} onClick={() => setConfirm({ id: k.id, label: k.device_label ?? "this passkey" })}>
                Remove
              </Button>
              </span>
            </li>
          ))}
          {list.length === 0 && <li className="px-4 py-2.5 text-muted">No passkeys yet — you sign in with an emailed code.</li>}
        </ul>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button size="sm" variant="primary" onClick={() => void addPasskey()} disabled={adding || supported === false} aria-describedby={supported === false ? "passkey-unsupported" : undefined}>
            <Icon name="plus" size={12} /> Add a passkey
          </Button>
          {supported === false && (
            <span id="passkey-unsupported" className="text-xs/inherit text-muted">
              This browser can’t create passkeys. Use an up-to-date browser on https or localhost.
            </span>
          )}
          {note && (
            <span role={note.quiet ? "status" : "alert"} className={`text-xs/inherit ${note.quiet ? "text-muted" : "text-critical"}`}>
              {note.text}
            </span>
          )}
        </div>
        <Modal open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)} title="Remove this passkey?" description={confirm ? `${confirm.label} will no longer sign you in.` : undefined}>
          <div className="space-y-3 text-ui">
            <p className="text-fg-2">
              You can still sign in with your other passkeys or an emailed code.
            </p>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setConfirm(null)}>Cancel</Button>
              <Button
                variant="primary"
                onClick={() => {
                  const id = confirm!.id;
                  setConfirm(null);
                  revoke.mutate({ id });
                }}
              >
                Remove passkey
              </Button>
            </div>
          </div>
        </Modal>
        <Modal open={!!renaming} onOpenChange={(o) => !o && setRenaming(null)} title="Rename this passkey" description="Pick a name you will recognise, like “Work laptop” or “YubiKey”.">
          <form
            className="space-y-3 text-ui"
            onSubmit={(e) => {
              e.preventDefault();
              const label = renaming?.label.trim() ?? "";
              if (renaming && label) rename.mutate({ id: renaming.id, label });
            }}
          >
            <label className="block space-y-1">
              <span className="text-fg-2">Passkey name</span>
              <input value={renaming?.label ?? ""} onChange={(e) => setRenaming((r) => (r ? { ...r, label: e.target.value, error: null } : r))} maxLength={100} autoFocus autoComplete="off" className={field} />
            </label>
            {renaming?.error && (
              <p role="alert" className="text-xs/inherit text-critical">
                {renaming.error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" onClick={() => setRenaming(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={rename.isPending || !renaming?.label.trim()}>
                Save name
              </Button>
            </div>
          </form>
        </Modal>
        <StepUpDialog
          open={!!stepUp}
          methods={stepUp?.methods ?? []}
          ws={ws ?? ""}
          email={me.data?.user.email}
          onVerified={() => {
            const next = stepUp?.then;
            setStepUp(null);
            next?.();
          }}
          onCancel={() => setStepUp(null)}
        />
      </Section>
      <Section title="Linked accounts">
        <ul className="divide-y divide-line rounded-lg border border-line text-ui">
          {(oauth.data ?? []).map((o) => (
            <li key={o.provider} className="flex items-center gap-3 px-4 py-2.5">
              <span className="font-medium text-fg">{PROVIDER[o.provider]}</span>
              <span className="text-xs/inherit text-muted">linked {fmtDate(o.created_at, tz)}</span>
              <Button size="sm" variant="ghost" className="ml-auto h-8 text-xs/inherit" onClick={() => unlink.mutate(o.provider)}>
                Unlink
              </Button>
            </li>
          ))}
          {(oauth.data ?? []).length === 0 && <li className="px-4 py-2.5 text-muted">No linked accounts.</li>}
        </ul>
      </Section>
      <Section title="Sessions" subtitle="Where you are signed in">
        {sessions.isPending ? (
          <div aria-hidden className="space-y-2">
            {[0, 1].map((i) => (
              <Skeleton key={i} className="h-11 w-full" />
            ))}
          </div>
        ) : sessions.isError ? (
          <ErrorState message="We couldn’t load your sessions." onRetry={() => void sessions.refetch()} />
        ) : sessions.data.length === 0 ? (
          <p className="text-ui text-muted">No signed-in sessions were found.</p>
        ) : (
          <ul aria-label="Your sessions" className="divide-y divide-line rounded-lg border border-line text-ui">
            {sessions.data.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                <span className="font-medium text-fg">{sessionTitle(x)}</span>
                {x.device_type && <span className="text-xs/inherit text-muted">{DEVICE[x.device_type]}</span>}
                {x.current && <span className="rounded-sm border border-line px-1.5 text-xs/inherit text-fg-2">This session</span>}
                <span className="text-xs/inherit text-muted">
                  <span title={fmtUtc(x.created_at)}>signed in {fmtDateTime(x.created_at, tz)}</span> · <span title={fmtUtc(x.last_active_at)}>last active {fmtDateTime(x.last_active_at, tz)}</span>
                </span>
                <Button size="sm" variant="ghost" className="ml-auto h-8 text-xs/inherit text-critical" disabled={revokeOne.isPending} aria-label={`Sign out ${sessionTitle(x)}${x.current ? " (this session)" : ""}`} onClick={() => { setSessionsNote(null); setConfirmOne(x); }}>
                  Sign out
                </Button>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-ui text-fg-2">Sign out every other browser and device signed in as you. This session stays signed in.</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button
            size="sm"
            onClick={() => {
              setSessionsNote(null);
              setConfirmOthers(true);
            }}
            disabled={signOutOthers.isPending}
          >
            Sign out other sessions
          </Button>
          {sessionsNote && (
            <span role={sessionsNote.tone === "error" ? "alert" : "status"} className={`text-xs/inherit ${sessionsNote.tone === "error" ? "text-critical" : "text-fg-2"}`}>
              {sessionsNote.text}
            </span>
          )}
        </div>
        <Modal
          open={!!confirmOne}
          onOpenChange={(o) => !o && setConfirmOne(null)}
          title={confirmOne?.current ? "Sign out this browser?" : "Sign out this session?"}
          description={confirmOne ? sessionTitle(confirmOne) : undefined}
        >
          <div className="space-y-3 text-ui">
            <p className="text-fg-2">{confirmOne?.current ? "This is the session you are using. Signing it out signs you out here, and you will go to the sign-in page. We may ask you to confirm it’s you first." : "That browser or device will be signed out. We may ask you to confirm it’s you first."}</p>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setConfirmOne(null)}>Cancel</Button>
              <Button
                variant="primary"
                onClick={() => {
                  const session = confirmOne!;
                  setConfirmOne(null);
                  revokeOne.mutate({ session });
                }}
              >
                {confirmOne?.current ? "Sign out and go to sign-in" : "Sign out session"}
              </Button>
            </div>
          </div>
        </Modal>
        <Modal open={confirmOthers} onOpenChange={setConfirmOthers} title="Sign out other sessions?" description="Every other browser and device signed in as you will be signed out.">
          <div className="space-y-3 text-ui">
            <p className="text-fg-2">This browser stays signed in. We may ask you to confirm it’s you first.</p>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setConfirmOthers(false)}>Cancel</Button>
              <Button
                variant="primary"
                onClick={() => {
                  setConfirmOthers(false);
                  signOutOthers.mutate({});
                }}
              >
                Sign out other sessions
              </Button>
            </div>
          </div>
        </Modal>
      </Section>
    </>
  );
}
