"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { ApiKeyPermission } from "@/lib/api/contract";
import { unwrap } from "@/lib/api/errors";
import { changeRole, createApiKey, listApiKeys, listInvitations, removeMember, revokeApiKey, revokeInvitation, transferOwnership } from "@/lib/api/settings";
import { inviteMember, listMembers } from "@/lib/api/workspaces";
import { fmtDate } from "@/lib/format";
import { minPlanFor } from "@/lib/plans/snapshot";
import { qk } from "@/lib/query/keys";
import { ent, entNumber } from "@/lib/session";
import { EntitlementGate } from "@/components/cost/EntitlementGate";
import { useToasts } from "@/components/feedback/toast";
import { useShell } from "@/components/shell/useShell";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";
import { Modal } from "@/components/ui/Overlay";
import { RowMenu } from "@/components/ui/RowMenu";
import { Select } from "@/components/ui/Select";
import { field, Section } from "./SettingsShell";

type Role = "admin" | "manager" | "analyst" | "viewer";
/** The permissions a new key gets. The create form has no picker yet, so a key is read-only and the form says so. */
const NEW_KEY_PERMISSIONS: ApiKeyPermission[] = ["workspace:read", "project:read", "tracking:read", "aux:read", "task:read"];

const ROLE_HELP: Record<Role, string> = { admin: "everything except billing ownership", manager: "projects they're scoped to", analyst: "read and comment", viewer: "read-only, client-facing" };

/** Team & Access (FR-SET-02/03): roles apply within 30 s; ownership transfer needs both sides to accept. */
export function TeamSettings() {
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const { ws, ents, me, projects } = useShell();
  const tz = me.data?.timezone ?? "UTC";
  const members = useQuery({ queryKey: qk.members(ws ?? ""), queryFn: async () => unwrap(await listMembers(ws!)), enabled: !!ws });
  const invites = useQuery({ queryKey: ["ws", ws ?? "", "invitations"], queryFn: async () => unwrap(await listInvitations(ws!)), enabled: !!ws });
  const keys = useQuery({ queryKey: ["ws", ws ?? "", "api-keys"], queryFn: async () => unwrap(await listApiKeys()), enabled: !!ws });
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("analyst");
  const [scope, setScope] = useState<string[]>([]);
  const [keyLabel, setKeyLabel] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const [transferTo, setTransferTo] = useState("");
  const [transferOpen, setTransferOpen] = useState(false);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: qk.members(ws ?? "") });
    qc.invalidateQueries({ queryKey: ["ws", ws ?? "", "invitations"] });
  };
  const err = (title: string) => (e: Error) => push({ title, body: e.message, tone: "critical" });
  const setMemberRole = useMutation({ mutationFn: async (v: { id: string; role: Role }) => unwrap(await changeRole(v.id, v.role)), onSuccess: () => {
      refresh();
      push({ title: "Role changed", body: "It applies within 30 seconds." });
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
  const mint = useMutation({
    mutationFn: async () => unwrap(await createApiKey(keyLabel.trim(), NEW_KEY_PERMISSIONS)),
    onSuccess: (r) => {
      setSecret(r.secret);
      setKeyLabel("");
      qc.invalidateQueries({ queryKey: ["ws", ws ?? "", "api-keys"] });
    },
    onError: err("Couldn't create the key"),
  });
  const revokeKey = useMutation({ mutationFn: async (id: string) => unwrap(await revokeApiKey(id)), onSuccess: () => qc.invalidateQueries({ queryKey: ["ws", ws ?? "", "api-keys"] }) });
  const transfer = useMutation({
    mutationFn: async () => unwrap(await transferOwnership(ws!, transferTo)),
    onSuccess: () => {
      setTransferOpen(false);
      push({ title: "Transfer requested", body: "It completes when the new owner accepts." });
    },
    onError: err("Couldn't start the transfer"),
  });

  const seats = entNumber(ents.data, "seats.max");
  const used = (members.data?.length ?? 0) + (invites.data?.length ?? 0);
  const keysMax = ent(ents.data, "api.keys_max");
  const liveKeys = (keys.data ?? []).filter((k) => !k.revoked_at).length;
  const sso = ent(ents.data, "sso.oidc") === true;
  const meId = me.data?.user.user_id;
  const owner = members.data?.find((m) => m.role === "owner");
  const iAmOwner = owner?.user_id === meId;
  const admins = (members.data ?? []).filter((m) => m.role === "admin");

  return (
    <>
      <Section title="Members" subtitle={seats === null ? `${used} seats used` : `${used} of ${seats} seats used, including pending invitations`}>
        <table className="w-full text-[13px]">
          <thead className="border-b border-line text-left text-[11px] text-muted">
            <tr>
              <th className="py-1.5 font-medium">Member</th>
              <th className="py-1.5 font-medium">Role</th>
              <th className="py-1.5 font-medium">Joined</th>
              <th className="py-1.5 font-medium">Last active</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {(members.data ?? []).map((m) => (
              <tr key={m.id}>
                <td className="py-2">
                  <p className="font-medium text-fg">
                    {m.name}
                    {m.user_id === meId && <span className="font-normal text-muted"> (you)</span>}
                  </p>
                  <p className="text-[12px] text-muted">{m.email}</p>
                </td>
                <td className="py-2">
                  {m.role === "owner" ? (
                    <Badge tone="primary">owner</Badge>
                  ) : (
                    <Select value={m.role} onChange={(e) => setMemberRole.mutate({ id: m.id, role: e.target.value as Role })} aria-label={`Role for ${m.name}`} size="xs">
                      {(Object.keys(ROLE_HELP) as Role[]).map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </Select>
                  )}
                </td>
                <td className="py-2 text-fg-2">{fmtDate(m.joined_at, tz)}</td>
                <td className="py-2 text-fg-2">{fmtDate(m.last_active_at, tz)}</td>
                <td className="py-1.5 text-right">{m.role !== "owner" && m.user_id !== meId && <RowMenu label={`Actions for ${m.name}`} actions={[{ label: "Remove from workspace", tone: "critical", onSelect: () => remove.mutate(m.id) }]} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title="Invite" subtitle="Invitations never use the invitee's own plan">
        <form
          className="grid gap-3 sm:grid-cols-[1fr_280px_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            invite.mutate();
          }}
        >
          <label className="block text-[13px]">
            <span className="mb-1 block text-fg-2">Email</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required className={field} />
          </label>
          <label className="block text-[13px]">
            <span className="mb-1 block text-fg-2">Role</span>
            <Select value={role} onChange={(e) => setRole(e.target.value as Role)} className="w-full">
              {(Object.keys(ROLE_HELP) as Role[]).map((r) => (
                <option key={r} value={r}>
                  {r} — {ROLE_HELP[r]}
                </option>
              ))}
            </Select>
          </label>
          <Button type="submit" variant="primary" size="sm" disabled={invite.isPending || !email.trim() || (seats !== null && used >= seats)}>
            Send invitation
          </Button>
          {role === "manager" && (
            <fieldset className="sm:col-span-3">
              <legend className="mb-1 text-[12px] text-fg-2">Projects this manager can see (none = all)</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {(projects.data ?? []).map((p) => (
                  <label key={p.id} className="flex items-center gap-1.5 text-[13px]">
                    <input type="checkbox" checked={scope.includes(p.id)} onChange={() => setScope((x) => (x.includes(p.id) ? x.filter((y) => y !== p.id) : [...x, p.id]))} className="size-4 accent-[var(--n-primary)]" />
                    {p.name}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {seats !== null && used >= seats && <p className="text-[12px] text-warn sm:col-span-3">All seats are in use — add a seat in Plan & Add-ons.</p>}
        </form>
        {(invites.data ?? []).length > 0 && (
          <ul className="mt-4 divide-y divide-line rounded-md border border-line text-[13px]">
            {invites.data!.map((i) => (
              <li key={i.id} className="flex items-center gap-3 px-3 py-2">
                <span className="text-fg">{i.email}</span>
                <span className="text-muted">{i.role}</span>
                <span className="text-[12px] text-muted">expires {fmtDate(i.expires_at, tz)}</span>
                <Button size="sm" variant="ghost" className="ml-auto h-7 text-[12px]" onClick={() => revoke.mutate(i.id)}>
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="API keys" subtitle="The secret is shown once, when the key is created">
        {keysMax === 0 ? (
          <EntitlementGate plan={minPlanFor("api.keys_max", (v) => typeof v === "number" ? v > 0 : v === "uncapped")}>
            <Icon name="key" size={13} /> Create API key
          </EntitlementGate>
        ) : (
          <>
            <ul className="mb-3 divide-y divide-line rounded-md border border-line text-[13px]">
              {(keys.data ?? []).map((k) => (
                <li key={k.id} className="flex items-center gap-3 px-3 py-2">
                  <span className={cx("font-medium", k.revoked_at ? "text-muted line-through" : "text-fg")}>{k.name}</span>
                  <code className="font-mono text-[12px] text-fg-2">{k.key_prefix}…</code>
                  <span className="text-[12px] text-muted">last used {k.last_used_at ? fmtDate(k.last_used_at, tz) : "never"}</span>
                  {k.revoked_at ? (
                    <span className="ml-auto inline-flex items-center gap-1 text-[12px] font-medium text-muted">
                      <Icon name="ban" size={12} /> Revoked {fmtDate(k.revoked_at, tz)}
                    </span>
                  ) : (
                    <Button size="sm" variant="ghost" className="ml-auto h-7 text-[12px] text-critical" onClick={() => revokeKey.mutate(k.id)}>
                      Revoke
                    </Button>
                  )}
                </li>
              ))}
              {(keys.data ?? []).length === 0 && <li className="px-3 py-2 text-muted">No keys.</li>}
            </ul>
            <p className="mb-2 text-[12px] text-muted">New keys are read-only: workspace, projects, tracking, AUX and tasks. They cannot spend credits or change anything.</p>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                mint.mutate();
              }}
            >
              <input value={keyLabel} onChange={(e) => setKeyLabel(e.target.value)} placeholder="What it's for" aria-label="Key name" className={field} />
              <Button size="sm" type="submit" disabled={!keyLabel.trim() || mint.isPending || (typeof keysMax === "number" && liveKeys >= keysMax)}>
                Create key
              </Button>
            </form>
            {typeof keysMax === "number" && <p className="mt-1 text-[11px] text-muted">{liveKeys} of {keysMax} keys</p>}
          </>
        )}
      </Section>

      <Section title="Single sign-on and provisioning" subtitle="OIDC SSO and SCIM">
        {sso ? (
          <p className="text-[13px] text-fg-2">Configure your identity provider with your account team.</p>
        ) : (
          <EntitlementGate plan={minPlanFor("sso.oidc", (v) => v === true)}>
            <Icon name="shield" size={13} /> Configure SSO
          </EntitlementGate>
        )}
      </Section>

      <Section title="Transfer ownership" subtitle="The owner holds billing and can delete the workspace">
        <Button size="sm" onClick={() => setTransferOpen(true)} disabled={!iAmOwner || admins.length === 0} title={!iAmOwner ? "Only the owner can transfer" : admins.length === 0 ? "Make someone an admin first" : undefined}>
          Transfer ownership…
        </Button>
      </Section>

      <Modal open={!!secret} onOpenChange={(o) => !o && setSecret(null)} title="Your new API key" description="Copy it now — it won't be shown again.">
        <div className="space-y-3 text-[13px]">
          <code className="block rounded-md border border-line bg-surface-2 p-2 font-mono text-[12px] break-all text-fg">{secret}</code>
          <div className="flex justify-end gap-2">
            <Button onClick={() => navigator.clipboard?.writeText(secret ?? "").then(() => push({ title: "Key copied" }))}>
              <Icon name="copy" size={13} /> Copy
            </Button>
            <Button variant="primary" onClick={() => setSecret(null)}>
              Done
            </Button>
          </div>
        </div>
      </Modal>
      <Modal open={transferOpen} onOpenChange={setTransferOpen} title="Transfer ownership" description="Both of you must accept before anything changes.">
        <form
          className="space-y-3 text-[13px]"
          onSubmit={(e) => {
            e.preventDefault();
            transfer.mutate();
          }}
        >
          <label className="block">
            <span className="mb-1 block text-fg-2">New owner (an admin)</span>
            <Select value={transferTo} onChange={(e) => setTransferTo(e.target.value)} className="w-full">
              <option value="">Choose…</option>
              {admins.map((a) => (
                <option key={a.user_id} value={a.user_id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </label>
          <ul className="space-y-1 rounded-md bg-surface-2 px-3 py-2 text-[12px] text-fg-2">
            <li>• Billing, the plan and the credit wallet move to the new owner.</li>
            <li>• You stay in the workspace as an admin.</li>
            <li>• The new owner must not already own a workspace — each person owns at most one.</li>
            <li>• Share links and scheduled reports keep working.</li>
          </ul>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setTransferOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={!transferTo || transfer.isPending}>
              Request transfer
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
