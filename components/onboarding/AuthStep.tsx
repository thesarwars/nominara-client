"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { updateSentimentAlerts } from "@/lib/api/notifications";
import { getMe, listWorkspaces } from "@/lib/api/session";
import { takeHeldSentimentOff } from "@/lib/onboarding/sentiment-choice";
import { useWorkspaceStore } from "@/lib/stores/useWorkspaceStore";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { cx } from "@/components/ui/cx";
import { authPost, DEMO, passkeyCeremony } from "./authClient";
import { Field, FormError, inputCls, OnboardingFrame } from "./Frame";

type Mode = "sign_in" | "sign_up";
const PROVIDERS = [
  { key: "google", label: "Google" },
  { key: "github", label: "GitHub" },
  { key: "microsoft", label: "Microsoft" },
] as const;

/**
 * After any successful sign-in: no workspace yet → step 2, otherwise where they were going. A user who has
 * workspaces but no active one (the token carries none) gets one selected first — the last-used if it is
 * still theirs, else the first — so they never land on an empty Command Center (E2E-B1). When the API
 * already selected one server-side nothing is switched; a failed switch still lands, the switcher remains.
 */
export async function routeAfterAuth(router: ReturnType<typeof useRouter>, next: string | null) {
  const [ws, me] = await Promise.all([listWorkspaces(), getMe()]);
  const userId = me.ok ? me.data.user.user_id : null;
  if (ws.ok && ws.data.length === 0) {
    router.push("/onboarding/persona");
  } else {
    let active = me.ok ? me.data.active_workspace_id : null;
    if (ws.ok && !(me.ok && me.data.active_workspace_id)) {
      const lastUsed = useWorkspaceStore.getState().activeWorkspaceId;
      const pick = ws.data.find((w) => w.workspace_id === lastUsed) ?? ws.data[0];
      if (pick) {
        const res = await fetch(`/api/auth/switch/${pick.workspace_id}`, { method: "POST" }).catch(() => null);
        if (res?.ok) {
          useWorkspaceStore.getState().setActiveWorkspace(pick.workspace_id);
          active = pick.workspace_id;
        }
      }
    }
    // Joined by invitation (a workspace exists without this person having created one): a sentiment-alerts "off" they chose during onboarding is applied
    // to the workspace now active, never to a different one; a foreign or stale one is discarded. A failed write leaves the toggle in Settings > Preferences.
    if (takeHeldSentimentOff(userId) && active) await updateSentimentAlerts(active, false);
    router.push(next && next.startsWith("/") ? next : "/");
  }
  router.refresh();
}

/**
 * Step 1 — Auth (page-inventory §2). Sign in: passkey (assertion, no email) first, an OAuth row, email
 * OTP as the fallback. Sign up: one email field, the emailed code as the primary action (passkeys are
 * added after sign-in), an OAuth row; enterprise SSO by workspace slug on both. A new user reaches step 2 in two
 * interactions via OAuth (provider button → consent).
 */
export function AuthStep() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next");
  const [mode, setMode] = useState<Mode>(params.get("mode") === "sign_up" ? "sign_up" : "sign_in");
  // Passkey-capable browsers show passkey first (page-inventory §2).
  const [passkeyFirst] = useState(() => typeof window === "undefined" || "PublicKeyCredential" in window);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [sso, setSso] = useState("");
  const [showSso, setShowSso] = useState(false);
  const signUp = mode === "sign_up";
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (key: string, fn: () => Promise<{ ok: boolean; error?: { message: string } }>) => {
    setBusy(key);
    setError(null);
    const r = await fn();
    setBusy(null);
    if (!r.ok) setError(r.error?.message ?? "Something went wrong, try again.");
    return r.ok;
  };

  const passkey = () =>
    run("passkey", async () => {
      const r = await passkeyCeremony();
      if (r.ok) await routeAfterAuth(router, next);
      return r;
    });

  const oauth = (provider: string) =>
    run(provider, async () => {
      const r = await authPost<{ authorization_url: string }>(`oauth/${provider}/start${DEMO ? `?intent=${mode}` : ""}`);
      if (r.ok) window.location.assign(r.data.authorization_url);
      return r;
    });

  const requestOtp = () =>
    run("otp", async () => {
      const r = await authPost("otp/request", { email });
      if (r.ok) setOtpSent(true);
      return r;
    });

  const verifyOtp = () =>
    run("verify", async () => {
      const r = await authPost("otp/verify", { email, code });
      if (r.ok) await routeAfterAuth(router, next);
      return r;
    });

  const startSso = () =>
    run("sso", async () => {
      const r = await authPost<{ authorization_url: string }>(`sso/${encodeURIComponent(sso)}/start`);
      if (r.ok) window.location.assign(r.data.authorization_url);
      return r;
    });

  const passkeyBlock = (
    <Button variant="primary" className="w-full" onClick={passkey} disabled={busy !== null}>
      <Icon name="key" size={16} /> Sign in with a passkey
    </Button>
  );

  const otpBlock = (
    <div className="space-y-3">
      {!otpSent ? (
        <>
          <Field label={signUp ? "Work email" : "Email"} htmlFor="otp-email">
            <input id="otp-email" type="email" autoComplete="email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
          </Field>
          <Button variant={signUp ? "primary" : "secondary"} className="w-full" onClick={requestOtp} disabled={!email || busy !== null}>
            <Icon name="mail" size={15} /> Email me a sign-in code
          </Button>
          {signUp && <p className="text-xs/inherit text-muted">You can add a passkey after you sign in.</p>}
        </>
      ) : (
        <>
          <Field label={`Enter the 8-digit code sent to ${email}`} htmlFor="otp-code" hint={DEMO ? "Demo mode: any 8 digits work." : "The code expires in 10 minutes."}>
            <input
              id="otp-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={8}
              className={cx(inputCls, "tnum tracking-code")}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            />
          </Field>
          <div className="flex gap-2">
            <Button className="flex-1" variant="primary" onClick={verifyOtp} disabled={code.length !== 8 || busy !== null}>
              Continue
            </Button>
            <Button onClick={() => (setOtpSent(false), setCode(""))}>Change email</Button>
          </div>
        </>
      )}
    </div>
  );

  return (
    <OnboardingFrame
      step={0}
      title={mode === "sign_in" ? "Sign in to Nominara" : "Create your account"}
      subtitle={mode === "sign_in" ? "Track how AI answer engines talk about your brand." : "Start with a URL. We’ll handle discovery and your first prompts."}
    >
      <div className="rounded-xl border border-line bg-surface p-5">
        <div role="tablist" aria-label="Account" className="mb-5 grid grid-cols-2 rounded-lg bg-surface-2 p-1 text-ui font-medium">
          {(["sign_in", "sign_up"] as const).map((m) => (
            <button key={m} role="tab" aria-selected={mode === m} onClick={() => (setMode(m), setError(null))} className={cx("h-9 rounded-md", mode === m ? "bg-surface text-fg shadow-sm" : "text-fg-2")}>
              {m === "sign_in" ? "Sign in" : "Sign up"}
            </button>
          ))}
        </div>

        {signUp ? otpBlock : passkeyFirst ? passkeyBlock : otpBlock}

        <div className="my-5 flex items-center gap-3 text-xs/inherit text-muted">
          <span className="h-px flex-1 bg-line" /> or continue with <span className="h-px flex-1 bg-line" />
        </div>
        <div className="grid grid-cols-3 gap-2">
          {PROVIDERS.map((p) => (
            <Button key={p.key} size="sm" onClick={() => oauth(p.key)} disabled={busy !== null}>
              {p.label}
            </Button>
          ))}
        </div>

        {!signUp && (
          <>
            <div className="my-5 h-px bg-line" />
            {passkeyFirst ? otpBlock : passkeyBlock}
          </>
        )}

        <div className="mt-5">
          {!showSso ? (
            <button type="button" onClick={() => setShowSso(true)} className="text-ui font-medium text-primary-ink hover:underline">
              Use enterprise SSO
            </button>
          ) : (
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Field label="Workspace slug" htmlFor="sso-slug">
                  <input id="sso-slug" className={inputCls} value={sso} onChange={(e) => setSso(e.target.value)} placeholder="acme" />
                </Field>
              </div>
              <Button onClick={startSso} disabled={!sso || busy !== null}>
                Continue
              </Button>
            </div>
          )}
        </div>
        <div className="mt-4">
          <FormError>{error}</FormError>
        </div>
      </div>
      {DEMO && (
        <p className="mt-4 text-center text-xs/inherit text-muted">
          Demo mode — sign in with a passkey, or with <span className="font-medium text-fg-2">demo@nominara.test</span>, to open the seeded Apex Marketing workspace. Sign up to walk through onboarding.
        </p>
      )}
    </OnboardingFrame>
  );
}

/** OAuth return leg: hands the provider's code and state to the API through the proxy. */
export function OauthCallback() {
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const provider = params.get("provider") ?? "google";
    const qs = new URLSearchParams();
    for (const k of ["state", "code", "error", "error_description"]) {
      const v = params.get(k);
      if (v) qs.set(k, v);
    }
    fetch(`/api/auth/oauth/${provider}/callback?${qs}`)
      .then(async (res) => {
        if (!res.ok) throw new Error((await res.json().catch(() => null))?.error?.message ?? "Sign-in was not completed.");
        await routeAfterAuth(router, null);
      })
      .catch((e: Error) => setError(e.message));
  }, [params, router]);
  return (
    <OnboardingFrame step={0} title="Signing you in…">
      {error ? (
        <div className="space-y-3">
          <FormError>{error}</FormError>
          <Button onClick={() => router.push("/onboarding/auth")}>Back to sign in</Button>
        </div>
      ) : (
        <p className="text-sm text-muted">One moment.</p>
      )}
    </OnboardingFrame>
  );
}
