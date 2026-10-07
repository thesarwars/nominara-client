"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { unwrap } from "@/lib/api/errors";
import { listOauthLinks, listPasskeys, revokePasskey, unlinkOauth } from "@/lib/api/settings";
import { fmtDate } from "@/lib/format";
import { useToasts } from "@/components/feedback/toast";
import { useShell } from "@/components/shell/useShell";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Section } from "./SettingsShell";

const PROVIDER: Record<string, string> = { google: "Google", github: "GitHub", microsoft: "Microsoft" };

/** Your own sign-in methods (contract: /me/passkeys, /me/oauth). Key material is never shown. */
export function SecuritySettings() {
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const { me } = useShell();
  const tz = me.data?.timezone ?? "UTC";
  const passkeys = useQuery({ queryKey: ["me", "passkeys"], queryFn: async () => unwrap(await listPasskeys()) });
  const oauth = useQuery({ queryKey: ["me", "oauth"], queryFn: async () => unwrap(await listOauthLinks()) });
  const err = (e: Error) => push({ title: "Couldn't remove it", body: e.message, tone: "critical" });
  const revoke = useMutation({ mutationFn: async (id: string) => unwrap(await revokePasskey(id)), onSuccess: () => qc.invalidateQueries({ queryKey: ["me", "passkeys"] }), onError: err });
  const unlink = useMutation({ mutationFn: async (p: "google" | "github" | "microsoft") => unwrap(await unlinkOauth(p)), onSuccess: () => qc.invalidateQueries({ queryKey: ["me", "oauth"] }), onError: err });
  return (
    <>
      <Section title="Passkeys" subtitle={`Signed in as ${me.data?.user.email ?? ""}`}>
        <ul className="divide-y divide-line rounded-md border border-line text-[13px]">
          {(passkeys.data ?? []).map((k) => (
            <li key={k.id} className="flex items-center gap-3 px-3 py-2">
              <Icon name="key" size={14} className="text-muted" />
              <span className="font-medium text-fg">{k.device_label ?? "Passkey"}</span>
              <span className="text-[12px] text-muted">
                added {fmtDate(k.created_at, tz)} · last used {k.last_used_at ? fmtDate(k.last_used_at, tz) : "never"}
              </span>
              <Button size="sm" variant="ghost" className="ml-auto h-7 text-[12px] text-critical" onClick={() => revoke.mutate(k.id)}>
                Remove
              </Button>
            </li>
          ))}
          {(passkeys.data ?? []).length === 0 && <li className="px-3 py-2 text-muted">No passkeys yet — you sign in with an emailed code.</li>}
        </ul>
        <p className="mt-2 text-[12px] text-muted">Add a passkey from the sign-in screen on any device you use.</p>
      </Section>
      <Section title="Linked accounts">
        <ul className="divide-y divide-line rounded-md border border-line text-[13px]">
          {(oauth.data ?? []).map((o) => (
            <li key={o.provider} className="flex items-center gap-3 px-3 py-2">
              <span className="font-medium text-fg">{PROVIDER[o.provider]}</span>
              <span className="text-[12px] text-muted">linked {fmtDate(o.created_at, tz)}</span>
              <Button size="sm" variant="ghost" className="ml-auto h-7 text-[12px]" onClick={() => unlink.mutate(o.provider)}>
                Unlink
              </Button>
            </li>
          ))}
          {(oauth.data ?? []).length === 0 && <li className="px-3 py-2 text-muted">No linked accounts.</li>}
        </ul>
      </Section>
    </>
  );
}
