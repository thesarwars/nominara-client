"use client";

import { useState } from "react";
import { authPost, passkeyCeremony } from "@/components/onboarding/authClient";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Overlay";
import { field } from "./SettingsShell";

/**
 * Re-authentication for a privileged action (`401 step_up_required`, details.methods). A fresh email
 * code or passkey assertion is exchanged through the app's /api/auth proxy, which relays the new
 * session cookies; that session starts on no workspace, so it is put back on this one before the
 * caller retries the action it interrupted.
 */
export function StepUpDialog({ open, methods, ws, email, onVerified, onCancel }: { open: boolean; methods: string[]; ws: string; email: string | undefined; onVerified: () => void; onCancel: () => void }) {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const canEmail = methods.includes("email_otp") && !!email;
  const canPasskey = methods.includes("webauthn");

  const finish = async () => {
    const back = await authPost(`switch/${ws}`);
    if (!back.ok) return setError(back.error.message);
    setSent(false);
    setCode("");
    onVerified();
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  const requestCode = () =>
    run(async () => {
      const r = await authPost("otp/request", { email });
      if (!r.ok) return setError(r.error.message);
      setSent(true);
    });
  const verify = () =>
    run(async () => {
      const r = await authPost("otp/verify", { email, code: code.trim() });
      if (!r.ok) return setError(r.error.message);
      await finish();
    });
  const usePasskey = () =>
    run(async () => {
      const r = await passkeyCeremony("assertion");
      if (!r.ok) return setError(r.error.message);
      await finish();
    });

  return (
    <Modal open={open} onOpenChange={(o) => !o && onCancel()} title="Confirm it’s you" description="This action needs a fresh sign-in check. Nothing has been changed yet.">
      <div className="space-y-3 text-[13px]">
        {canEmail && !sent && (
          <Button variant="primary" onClick={requestCode} disabled={busy}>
            Email me a code
          </Button>
        )}
        {canEmail && sent && (
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void verify();
            }}
          >
            <label className="block flex-1">
              <span className="mb-1 block text-fg-2">Code from the email (8 digits)</span>
              <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" aria-label="Code from the email" className={field} />
            </label>
            <Button type="submit" variant="primary" disabled={busy || code.trim().length < 8}>
              Verify
            </Button>
          </form>
        )}
        {canPasskey && (
          <Button onClick={usePasskey} disabled={busy}>
            Use a passkey
          </Button>
        )}
        {!canEmail && !canPasskey && <p className="text-fg-2">No re-authentication method is available for this account. Sign out and back in, then try again.</p>}
        {error && (
          <p role="alert" className="text-critical">
            {error}
          </p>
        )}
        <div className="flex justify-end">
          <Button onClick={onCancel}>Cancel</Button>
        </div>
      </div>
    </Modal>
  );
}
