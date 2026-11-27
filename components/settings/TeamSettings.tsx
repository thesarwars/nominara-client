"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError, unwrap } from "@/lib/api/errors";
import { changeRole, listInvitations, removeMember, revokeInvitation, transferOwnership } from "@/lib/api/settings";
import { inviteMember, listMembers } from "@/lib/api/workspaces";
import { usePrefill, useSeeded } from "@/lib/command/prefill";
import { fmtDate } from "@/lib/format";
import { TEAM_COPY } from "@/lib/copy/metrics";
import { minPlanFor } from "@/lib/plans/snapshot";
import { useCan } from "@/lib/permissions/useCan";
import { qk } from "@/lib/query/keys";
import { ent, entNumber, useWorkspaceTimezone } from "@/lib/session";
import { EntitlementGate } from "@/components/cost/EntitlementGate";
import { useToasts } from "@/components/feedback/toast";
import { useShell } from "@/components/shell/useShell";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { PermissionReason, reasonId } from "@/components/ui/PermissionReason";
import { StepUpDialog } from "./StepUpDialog";
import { Modal } from "@/components/ui/Overlay";
import { RowMenu } from "@/components/ui/RowMenu";
import { Select } from "@/components/ui/Select";
import { ApiKeysPanel } from "./ApiKeysPanel";
import { field, Section } from "./SettingsShell";

type Role = "admin" | "manager" | "analyst" | "viewer";
/** The permissions a new key gets. The create form has no picker yet, so a key is read-only and the form says so. */

const ROLE_HELP: Record<Role, string> = { admin: "everything except billing ownership", manager: "projects they're scoped to", analyst: "read and comment", viewer: "read-only, client-facing" };

/** Why the API refused to start a transfer (409 `details.reason`), in words. Unknown reasons fall back to the server's message. */
const TRANSFER_REFUSALS: Record<string, string> = {
  transfer_already_pending: "A transfer is already waiting for a reply. It has to be accepted, declined or expire first.",
  recipient_not_admin: "The new owner has to be an active admin of this workspace.",
  recipient_email_unverified: "That admin hasn’t verified their email address yet.",
  recipient_no_strong_authenticator: "That admin needs a passkey first. An email code alone isn’t enough.",
  workspace_pending_deletion: "This workspace is scheduled for deletion, so it can’t change owner.",
  past_due_invoice: "An invoice is past due. Settle it before transferring ownership.",
};

/** Team & Access (FR-SET-02/03): roles apply within 30 s; ownership transfer needs both sides to accept. */
export function TeamSettings() {
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const { ws, ents, me, projects } = useShell();
  const tz = useWorkspaceTimezone();
  const members = useQuery({ queryKey: qk.members(ws ?? ""), queryFn: async () => unwrap(await listMembers(ws!)), enabled: !!ws });
  const invites = useQuery({ queryKey: ["ws", ws ?? "", "invitations"], queryFn: async () => unwrap(await listInvitations(ws!)), enabled: !!ws });
  // Routes: PATCH /v1/members/{id} member:update_role, DELETE member:remove, POST/DELETE invitations member:invite,
  // POST transfer-ownership workspace:transfer_ownership (step-up). "Owner can't be granted or removed" is server-side.
  const canRole = useCan("member:update_role");
  const canRemove = useCan("member:remove");
  const canInvite = useCan("member:invite");
  const canTransfer = useCan("workspace:transfer_ownership");
  const askedRole = usePrefill("role");
  const [email, setEmail] = useSeeded(usePrefill("email"));
  // Only a role this screen offers is taken from the prefill; anything else leaves the default.
  const [roleText, setRoleText] = useSeeded(askedRole && Object.hasOwn(ROLE_HELP, askedRole) ? askedRole : null);
  const role: Role = Object.hasOwn(ROLE_HELP, roleText) ? (roleText as Role) : "analyst";
  const setRole = (r: Role) => setRoleText(r);
  const [scope, setScope] = useState<string[]>([]);
  const [transferTo, setTransferTo] = useState("");
  const [transferOpen, setTransferOpen] = useState(false);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: qk.members(ws ?? "") });
    qc.invalidateQueries({ queryKey: ["ws", ws ?? "", "invitations"] });
  };
  const err = (title: string) => (e: Error) => push({ title, body: e.message, tone: "critical" });
  const setMemberRole = useMutation({ mutationFn: async (v: { id: string; role: Role }) => unwrap(await changeRole(v.id, v.role)), onSuccess: () => {
      refresh();
      push({ title: "Role changed", body: TEAM_COPY.roleChangeApplied });
    }, onError: err("Couldn't change the role") });
  const remove = useMutation({ mutationFn: async (id: string) => unwrap(await removeMember(id)), onSuccess: refresh, onError: err("Couldn't remove the member") });
  const invite = useMutation({
    mutationFn: async () => unwrap(await inviteMember(ws!, { email: email.trim(), role, ...(role === "manager" && scope.length ? { project_scope: scope } : {}) })),
    onSuccess: () => {
      refresh();
      setEmail("");
      setScope([]);
      push({ title: "Invitation sent" });
    },
    onError: err("Couldn't invite"),
  });
  const revoke = useMutation({ mutationFn: async (id: string) => unwrap(await revokeInvitation(ws!, id)), onSuccess: refresh });
  const [stepUp, setStepUp] = useState<{ methods: string[]; then: () => void } | null>(null);
  const [transferError, setTransferError] = useState<string | null>(null);
  const transfer = useMutation({
    mutationFn: async (_v: { retried?: boolean }) => unwrap(await transferOwnership(ws!, transferTo)),
    onSuccess: (t) => {
      setTransferOpen(false);
      setTransferError(null);
      push({ title: "Transfer requested", body: `Nothing changes until they accept. The request expires ${fmtDate(t.expires_at, tz)}.` });
    },
    onError: (e: Error, v) => {
      const problem = e instanceof ApiError ? e.problem : null;
      if (problem?.code === "step_up_required" && !v.retried) {
        const methods = (problem.details as { methods?: string[] } | undefined)?.methods;
        return setStepUp({ methods: methods?.length ? methods : ["email_otp"], then: () => transfer.mutate({ retried: true }) });
      }
      if (problem?.code === "step_up_required") return setTransferError("We couldn’t confirm it’s you. Try again.");
      const reason = problem?.details?.reason;
      setTransferError(typeof reason === "string" && TRANSFER_REFUSALS[reason] ? TRANSFER_REFUSALS[reason]! : e.message);
    },
  });

  const seats = entNumber(ents.data, "seats.max");
  const used = (members.data?.length ?? 0) + (invites.data?.length ?? 0);
  const keysMax = ent(ents.data, "api.keys_max");
  const sso = ent(ents.data, "sso.oidc") === true;
  const meId = me.data?.user.user_id;
  const admins = (members.data ?? []).filter((m) => m.role === "admin");

  return (
    <>
      <Section flush title="Members" subtitle={seats === null ? `${used} seats used` : `${used} of ${seats} seats used, including pending invitations`}>
        <div className="overflow-x-auto">
        <table className="w-full min-w-176 text-ui">
          <thead className="bg-canvas text-left font-mono text-2xs tracking-widest text-muted uppercase">
            <tr>
              <th scope="col" className="px-5 py-2.5 font-medium">Member</th>
              <th scope="col" className="px-2 py-2.5 font-medium">Role</th>
              <th scope="col" className="px-2 py-2.5 font-medium">Joined</th>
              <th scope="col" className="px-2 py-2.5 font-medium">Last active</th>
              <th scope="col" className="w-12 px-5 py-2.5"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {(members.data ?? []).map((m) => (
              <tr key={m.id}>
                <td className="px-5 py-2.5">
                  <p className="font-medium text-fg">
                    {m.name}
                    {m.user_id === meId && <span className="font-normal text-muted"> (you)</span>}
                  </p>
                  <p className="text-xs/inherit text-muted">{m.email}</p>
                </td>
                <td className="px-2 py-2.5">
                  {m.role === "owner" ? (
                    <Badge tone="primary">owner</Badge>
                  ) : (
                    <Select value={m.role} onChange={(e) => setMemberRole.mutate({ id: m.id, role: e.target.value as Role })} aria-label={`Role for ${m.name}`} size="sm" disabled={!canRole.allowed} aria-describedby={reasonId(canRole, "role-perm-reason")}>
                      {(Object.keys(ROLE_HELP) as Role[]).map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </Select>
                  )}
                </td>
                <td className="tnum px-2 py-2.5 font-mono text-xs/inherit text-fg-2">{fmtDate(m.joined_at, tz)}</td>
                <td className="tnum px-2 py-2.5 font-mono text-xs/inherit text-fg-2">{fmtDate(m.last_active_at, tz)}</td>
                <td className="px-5 py-1.5 text-right">{m.role !== "owner" && m.user_id !== meId && <RowMenu label={`Actions for ${m.name}`} actions={[{ label: "Remove from workspace", tone: "critical", disabled: !canRemove.allowed, reason: canRemove.reason, onSelect: () => remove.mutate(m.id) }]} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        <p className="border-t border-line px-5 py-3 text-xs/inherit text-muted">{TEAM_COPY.roleChangeWindow}</p>
        <PermissionReason id="role-perm-reason" can={canRole} className="block px-5 pb-3" />
      </Section>

      <Section title="Invite" subtitle="Invitations never use the invitee's own plan">
        <form
          className="grid gap-3 sm:grid-cols-[1fr_280px_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            invite.mutate();
          }}
        >
          <label className="block text-ui">
            <span className="mb-1.5 block text-xs/inherit font-medium text-fg-2">Email</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required className={field} />
          </label>
          <label className="block text-ui">
            <span className="mb-1.5 block text-xs/inherit font-medium text-fg-2">Role</span>
            <Select value={role} onChange={(e) => setRole(e.target.value as Role)} className="w-full">
              {(Object.keys(ROLE_HELP) as Role[]).map((r) => (
                <option key={r} value={r}>
                  {r} — {ROLE_HELP[r]}
                </option>
              ))}
            </Select>
          </label>
          <span className="flex flex-col items-start gap-0.5">
            <Button type="submit" variant="primary" size="sm" disabled={!canInvite.allowed || invite.isPending || !email.trim() || (seats !== null && used >= seats)} aria-describedby={reasonId(canInvite, "invite-perm-reason")}>
              Send invitation
            </Button>
            <PermissionReason id="invite-perm-reason" can={canInvite} />
          </span>
          {role === "manager" && (
            <fieldset className="sm:col-span-3">
              <legend className="mb-1 text-xs/inherit text-fg-2">Projects this manager can see (none = all)</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {(projects.data ?? []).map((p) => (
                  <label key={p.id} className="flex items-center gap-1.5 text-ui">
                    <input type="checkbox" checked={scope.includes(p.id)} onChange={() => setScope((x) => (x.includes(p.id) ? x.filter((y) => y !== p.id) : [...x, p.id]))} className="size-4 accent-[var(--n-primary)]" />
                    {p.name}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {seats !== null && used >= seats && <p className="text-xs/inherit text-warn sm:col-span-3">All seats are in use — add a seat in Plan & Add-ons.</p>}
        </form>
        {(invites.data ?? []).length > 0 && (
          <ul className="mt-4 divide-y divide-line rounded-lg border border-line text-ui">
            {invites.data!.map((i) => (
              <li key={i.id} className="flex items-center gap-3 px-4 py-2.5">
                <span className="text-fg">{i.email}</span>
                <span className="text-muted">{i.role}</span>
                <span className="text-xs/inherit text-muted">expires {fmtDate(i.expires_at, tz)}</span>
                <Button size="sm" variant="ghost" className="ml-auto h-8 text-xs/inherit" onClick={() => revoke.mutate(i.id)} disabled={!canInvite.allowed} aria-describedby={reasonId(canInvite, "invite-perm-reason")}>
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <ApiKeysPanel ws={ws} tz={tz} keysMax={keysMax} email={me.data?.user.email} />

      <Section title="Single sign-on and provisioning" subtitle="OIDC SSO and SCIM">
        {sso ? (
          <p className="text-ui text-fg-2">Configure your identity provider with your account team.</p>
        ) : (
          <EntitlementGate plan={minPlanFor("sso.oidc", (v) => v === true)}>
            <Icon name="shield" size={13} /> Configure SSO
          </EntitlementGate>
        )}
      </Section>

      <Section title="Transfer ownership" subtitle="The owner holds billing and can delete the workspace">
        <Button size="sm" onClick={() => setTransferOpen(true)} disabled={!canTransfer.allowed || admins.length === 0} aria-describedby={reasonId(canTransfer, "transfer-perm-reason")} title={canTransfer.allowed && admins.length === 0 ? "Make someone an admin first" : undefined}>
          Transfer ownership…
        </Button>
        <PermissionReason id="transfer-perm-reason" can={canTransfer} className="ml-2" />
      </Section>

      <Modal open={transferOpen} onOpenChange={setTransferOpen} title="Transfer ownership" description="Nothing changes until they accept. The request expires after 7 days.">
        <form
          className="space-y-3 text-ui"
          onSubmit={(e) => {
            e.preventDefault();
            setTransferError(null);
            transfer.mutate({});
          }}
        >
          <label className="block">
            <span className="mb-1.5 block text-xs/inherit font-medium text-fg-2">New owner (an admin)</span>
            <Select value={transferTo} onChange={(e) => setTransferTo(e.target.value)} className="w-full">
              <option value="">Choose…</option>
              {admins.map((a) => (
                <option key={a.user_id} value={a.user_id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </label>
          <ul className="space-y-1 rounded-md bg-surface-2 px-3 py-2 text-xs/inherit text-fg-2">
            <li>• Billing, the plan and the credit wallet move to the new owner.</li>
            <li>• You stay in the workspace as an admin.</li>
            <li>• The new owner must not already own a workspace — each person owns at most one.</li>
            <li>• Share links and scheduled reports keep working.</li>
          </ul>
          {transferError && (
            <p role="alert" className="text-critical">
              {transferError}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button onClick={() => setTransferOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={!transferTo || transfer.isPending}>
              Request transfer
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
    </>
  );
}
