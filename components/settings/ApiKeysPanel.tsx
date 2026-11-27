"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError, unwrap } from "@/lib/api/errors";
import { createApiKey, listApiKeys, revokeApiKey } from "@/lib/api/settings";
import { API_KEY_PRESETS, presetOf, type ApiKeyPresetKey } from "@/lib/api-keys/presets";
import { fmtDate } from "@/lib/format";
import { useCan } from "@/lib/permissions/useCan";
import { minPlanFor } from "@/lib/plans/snapshot";
import { EntitlementGate } from "@/components/cost/EntitlementGate";
import { useToasts } from "@/components/feedback/toast";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Overlay";
import { PermissionReason, reasonId } from "@/components/ui/PermissionReason";
import { Select } from "@/components/ui/Select";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/States";
import { field, Section } from "./SettingsShell";
import { StepUpDialog } from "./StepUpDialog";

/**
 * API keys (NEW-D-4, FR-SET-03). Create needs a fresh step-up: a 401 `step_up_required` opens the
 * re-authentication dialog and retries the create once it succeeds. The secret is shown exactly once.
 * Roles that cannot create or revoke see the controls DISABLED with the reason, never hidden (NFR-UI-10).
 */
export function ApiKeysPanel({ ws, tz, keysMax, email }: { ws: string | null; tz: string; keysMax: number | boolean | string | null | undefined; email: string | undefined }) {
  const qc = useQueryClient();
  const push = useToasts((s) => s.push);
  const [name, setName] = useState("");
  const [preset, setPreset] = useState<ApiKeyPresetKey>("read_only");
  const [secret, setSecret] = useState<string | null>(null);
  const [stepUp, setStepUp] = useState<string[] | null>(null);
  const keysKey = ["ws", ws ?? "", "api-keys"] as const;
  const keys = useQuery({ queryKey: keysKey, queryFn: async () => unwrap(await listApiKeys()), enabled: !!ws && keysMax !== 0 });
  // POST and DELETE /v1/api-keys both require apikey:create (step-up for Owner and Admin).
  const apikey = useCan("apikey:create");
  const canArm = apikey.allowed;

  const mint = useMutation({
    mutationFn: async () => unwrap(await createApiKey({ name: name.trim(), permissions: [...API_KEY_PRESETS.find((p) => p.key === preset)!.permissions] })),
    onSuccess: (r) => {
      setStepUp(null);
      setSecret(r.secret);
      setName("");
      qc.invalidateQueries({ queryKey: keysKey });
    },
    onError: (e: Error) => {
      if (e instanceof ApiError && e.problem.code === "step_up_required") {
        const methods = (e.problem.details as { methods?: string[] } | undefined)?.methods;
        return setStepUp(methods?.length ? methods : ["email_otp"]);
      }
      push({ title: "Couldn’t create the key", body: e.message, tone: "critical" });
    },
  });
  const revoke = useMutation({
    mutationFn: async (id: string) => unwrap(await revokeApiKey(id)),
    onSuccess: () => qc.invalidateQueries({ queryKey: keysKey }),
    onError: (e: Error) => {
      if (e instanceof ApiError && e.problem.code === "step_up_required") return push({ title: "Confirm it’s you first", body: "Revoking a key needs a fresh sign-in check. Create or reopen this page after signing in again.", tone: "critical" });
      push({ title: "Couldn’t revoke the key", body: e.message, tone: "critical" });
    },
  });

  if (keysMax === 0) {
    return (
      <Section title="API keys" subtitle="The secret is shown once, when the key is created">
        <EntitlementGate plan={minPlanFor("api.keys_max", (v) => (typeof v === "number" ? v > 0 : v === "uncapped"))}>
          <Icon name="key" size={13} /> Create API key
        </EntitlementGate>
      </Section>
    );
  }

  const active = (keys.data ?? []).filter((k) => k.revoked_at === null).length;
  const atLimit = typeof keysMax === "number" && active >= keysMax;

  return (
    <Section title="API keys" subtitle="The secret is shown once, when the key is created">
      {keys.isPending ? (
        <div className="space-y-2" aria-busy>
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
      ) : keys.isError ? (
        <ErrorState message={keys.error.message} onRetry={() => void keys.refetch()} />
      ) : keys.data.length === 0 ? (
        <EmptyState title="No API keys yet" body="Create one below to call the Nominara API from your own tools. Start read-only." />
      ) : (
        <ul className="mb-3 divide-y divide-line rounded-lg border border-line text-ui">
          {keys.data.map((k) => {
            const p = presetOf(k.permissions);
            return (
              <li key={k.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                <span className="font-medium text-fg">{k.name}</span>
                <code className="font-mono text-xs/inherit text-fg-2">{k.key_prefix}…</code>
                <span title={k.permissions.join(", ")}>
                  <Badge>{p ? p.label.toLowerCase() : `${k.permissions.length} permissions`}</Badge>
                </span>
                <span className="text-xs/inherit text-muted">last used {k.last_used_at ? fmtDate(k.last_used_at, tz) : "never"}</span>
                {k.revoked_at ? (
                  <Badge tone="critical" className="ml-auto">
                    <Icon name="x" size={11} /> Revoked {fmtDate(k.revoked_at, tz)}
                  </Badge>
                ) : (
                  <Button size="sm" variant="ghost" className="ml-auto h-8 text-xs/inherit text-critical" onClick={() => revoke.mutate(k.id)} disabled={!canArm || revoke.isPending} aria-label={`Revoke ${k.name}`} aria-describedby={reasonId(apikey, "apikey-perm-reason")}>
                    Revoke
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          mint.mutate();
        }}
      >
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="What it’s for" aria-label="Key name" className={`${field} max-w-xs`} />
        <Select value={preset} onChange={(e) => setPreset(e.target.value as ApiKeyPresetKey)} aria-label="Access" size="xs">
          {API_KEY_PRESETS.map((p) => (
            <option key={p.key} value={p.key}>
              {p.label}
            </option>
          ))}
        </Select>
        <Button size="sm" type="submit" disabled={!canArm || !name.trim() || mint.isPending || atLimit} aria-describedby={reasonId(apikey, "apikey-perm-reason")}>
          Create key
        </Button>
      </form>
      <PermissionReason id="apikey-perm-reason" can={apikey} className="mt-1 block !text-xs/inherit" />
      {typeof keysMax === "number" && (
        <p className="mt-1 text-2xs text-muted">
          {active} of {keysMax} keys{atLimit ? " — revoke one or add capacity in Plan & Add-ons to create another" : ""}
        </p>
      )}

      {stepUp && ws && <StepUpDialog open methods={stepUp} ws={ws} email={email} onVerified={() => mint.mutate()} onCancel={() => setStepUp(null)} />}
      <Modal open={!!secret} onOpenChange={(o) => !o && setSecret(null)} title="Your new API key" description="Copy it now — it will never be shown again.">
        <div className="space-y-3 text-ui">
          <code className="block rounded-md border border-line bg-surface-2 p-2 font-mono text-xs/inherit break-all text-fg">{secret}</code>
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
    </Section>
  );
}
